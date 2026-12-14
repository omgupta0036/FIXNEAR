import test from 'node:test';
import assert from 'node:assert/strict';
import { canRenderTrackingRoute, chooseInitialMapCenter, hasValidMapLocation, initializeTrackingMapView, isTrackingMapReady, isValidTrackingPosition } from './trackingMapLifecycle.js';
import { createDeferredRouteAbort } from './trackingRouteLifecycle.js';
import { fetchOsrmRoute } from './liveRoute.js';

const mockMap = () => ({
  _loaded: false,
  zoom: undefined,
  setView(center, zoom) { this.center = center; this.zoom = zoom; this._loaded = true; return this; },
  getZoom() { return this.zoom; }
});

test('initializes immediately with destination while waiting for provider GPS', () => {
  const map = mockMap();
  const mapRef = { current: map };
  const destination = [28.35, 77.55];
  assert.deepEqual(initializeTrackingMapView(map, null, destination), destination);
  assert.equal(isTrackingMapReady(map, mapRef, true), true);
  assert.deepEqual(map.center, destination);
});

test('uses an authorized provider GPS fix when it exists before map readiness', () => {
  const provider = [28.36, 77.56];
  const destination = [28.35, 77.55];
  assert.deepEqual(chooseInitialMapCenter(provider, destination), provider);
  const map = mockMap();
  initializeTrackingMapView(map, provider, destination);
  assert.deepEqual(map.center, provider);
});

test('destination coordinates alone provide a valid initial map view', () => {
  const map = mockMap();
  initializeTrackingMapView(map, null, [28.35, 77.55]);
  assert.equal(map._loaded, true);
  assert.equal(map.zoom, 14);
});

test('does not initialize a map when both provider and destination coordinates are missing', () => {
  const map = mockMap();
  assert.equal(hasValidMapLocation(null, null), false);
  assert.equal(initializeTrackingMapView(map, null, null), null);
  assert.equal(map._loaded, false);
});

test('route data arriving before map readiness waits and renders after initialization', () => {
  const map = mockMap();
  const mapRef = { current: map };
  const route = [[28.36, 77.56], [28.35, 77.55]];
  assert.equal(canRenderTrackingRoute(map, mapRef, false, route), false);
  initializeTrackingMapView(map, null, [28.35, 77.55]);
  assert.equal(canRenderTrackingRoute(map, mapRef, true, route), true);
});

test('fresh GPS updates remain usable after destination-centered map initialization', () => {
  const map = mockMap();
  const mapRef = { current: map };
  initializeTrackingMapView(map, null, [28.35, 77.55]);
  const providerFix = [28.36, 77.56];
  assert.equal(isValidTrackingPosition(providerFix), true);
  assert.equal(isTrackingMapReady(map, mapRef, true), true);
});

test('rejects invalid coordinates and falls back to a valid destination', () => {
  const invalidProvider = [95, 200];
  const validDestination = [28.35, 77.55];
  assert.equal(isValidTrackingPosition(invalidProvider), false);
  assert.deepEqual(chooseInitialMapCenter(invalidProvider, validDestination), validDestination);
  assert.equal(chooseInitialMapCenter(invalidProvider, [NaN, 77]), null);
});

test('refuses route layers when coordinates are invalid or map is not ready', () => {
  const map = mockMap();
  const mapRef = { current: map };
  assert.equal(canRenderTrackingRoute(map, mapRef, false, [[28, 77], [29, 78]]), false);
  initializeTrackingMapView(map, null, [28.35, 77.55]);
  assert.equal(canRenderTrackingRoute(map, mapRef, true, [[91, 77], [28, 78]]), false);
});

const routePayload = { code: 'Ok', routes: [{ distance: 1500, duration: 480, geometry: { coordinates: [[77.55, 28.34], [77.56, 28.35]] } }] };

const fakeTimers = () => {
  const timers = new Map();
  let timerId = 0;
  return {
    timers,
    schedule: (callback) => { const id = ++timerId; timers.set(id, callback); return id; },
    cancel: (id) => timers.delete(id)
  };
};

test('StrictMode cleanup/setup replay does not abort a valid route request', async () => {
  const timers = fakeTimers();
  const controller = new AbortController();
  const lifecycle = createDeferredRouteAbort(() => controller.abort(), timers);
  lifecycle.mount();
  const routeRequest = fetchOsrmRoute([28.34, 77.55], [28.35, 77.56], {
    signal: controller.signal,
    fetchImpl: async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ok: true, json: async () => routePayload };
    }
  });
  lifecycle.unmount();
  lifecycle.mount();
  timers.timers.forEach((callback) => callback());
  const route = await routeRequest;
  assert.ok(route);
  assert.equal(controller.signal.aborted, false);
});

test('a real component unmount still aborts its obsolete route request', async () => {
  const timers = fakeTimers();
  const controller = new AbortController();
  const lifecycle = createDeferredRouteAbort(() => controller.abort(), timers);
  lifecycle.mount();
  const routeRequest = fetchOsrmRoute([28.34, 77.55], [28.35, 77.56], {
    signal: controller.signal,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    })
  });
  lifecycle.unmount();
  timers.timers.forEach((callback) => callback());
  assert.equal(controller.signal.aborted, true);
  assert.equal(await routeRequest, null);
});
