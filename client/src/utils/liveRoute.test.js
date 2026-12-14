import test from 'node:test';
import assert from 'node:assert/strict';
import { buildOsrmRouteUrl, distanceMeters, fetchOsrmRoute, formatRouteDistance, formatRouteEta, getRouteStateAfterRequest, parseOsrmRoute, ROUTE_REFRESH_DISTANCE_METERS, ROUTE_REFRESH_INTERVAL_MS, safeEndpointDescription, shouldRefreshRoute } from './liveRoute.js';

const validPayload = {
  code: 'Ok',
  routes: [{ distance: 2450, duration: 660, geometry: { coordinates: [[77.55, 28.34], [77.56, 28.35]] } }]
};

test('builds an OSRM road-routing URL from real [latitude, longitude] points', () => {
  const url = buildOsrmRouteUrl([28.34, 77.55], [28.35, 77.56], 'https://router.example/route/v1/driving');
  assert.equal(url, 'https://router.example/route/v1/driving/77.55,28.34;77.56,28.35?overview=full&geometries=geojson&steps=false');
  assert.equal(buildOsrmRouteUrl([91, 0], [28, 77]), null);
  assert.equal(buildOsrmRouteUrl([28.34000129, 77.5500099], [28.35000129, 77.5600099], 'https://router.example/route/v1/driving'), 'https://router.example/route/v1/driving/77.55001,28.34;77.56001,28.35?overview=full&geometries=geojson&steps=false');
});

test('uses OSRM route geometry, road distance and route duration', () => {
  assert.deepEqual(parseOsrmRoute(validPayload), {
    coordinates: [[28.34, 77.55], [28.35, 77.56]], distanceMeters: 2450, durationSeconds: 660
  });
  assert.equal(formatRouteDistance(950), '950 m');
  assert.equal(formatRouteDistance(2450), '2.5 km');
  assert.equal(formatRouteEta(660), 'About 11 min');
});

test('does not invent route metrics when routing fails or response data is invalid', () => {
  assert.equal(parseOsrmRoute({ code: 'NoRoute', routes: [] }), null);
  assert.equal(parseOsrmRoute({ ...validPayload, routes: [{ ...validPayload.routes[0], distance: NaN }] }), null);
  assert.equal(parseOsrmRoute({ ...validPayload, routes: [{ ...validPayload.routes[0], geometry: { coordinates: [[181, 20], [77, 28]] } }] }), null);
  assert.equal(formatRouteDistance(null), '—');
  assert.equal(formatRouteEta(undefined), '—');
});

test('OSRM HTTP failures and missing routes resolve as unavailable', async () => {
  const from = [28.34, 77.55];
  const destination = [28.35, 77.56];
  assert.equal(await fetchOsrmRoute(from, destination, { fetchImpl: async () => ({ ok: false, status: 503 }) }), null);
  assert.equal(await fetchOsrmRoute(from, destination, { fetchImpl: async () => ({ ok: true, json: async () => ({ code: 'NoRoute', routes: [] }) }) }), null);
  assert.equal(getRouteStateAfterRequest(null), 'unavailable');
  assert.equal(getRouteStateAfterRequest(parseOsrmRoute(validPayload)), 'ready');
});

test('OSRM timeout resolves promptly instead of leaving the UI loading', async () => {
  const startedAt = performance.now();
  const result = await fetchOsrmRoute([28.34, 77.55], [28.35, 77.56], {
    timeoutMs: 10,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    })
  });
  const settledInMs = performance.now() - startedAt;
  console.log(`Mock OSRM timeout settled in ${settledInMs.toFixed(1)}ms`);
  assert.equal(result, null);
  assert.equal(getRouteStateAfterRequest(result), 'unavailable');
  assert.ok(settledInMs < 500, `timeout test should settle promptly, took ${settledInMs.toFixed(1)}ms`);
});

test('initial valid coordinates request immediately; small GPS fixes do not trigger route churn', () => {
  const origin = [28.34, 77.55];
  const firstSmallFix = [28.34005, 77.55];
  const meaningfulMove = [28.34025, 77.55];
  const now = 100000;
  assert.equal(shouldRefreshRoute({ currentProvider: origin, routedFrom: null, now }), true);
  assert.equal(shouldRefreshRoute({ currentProvider: firstSmallFix, routedFrom: origin, now, lastRequestedAt: now - ROUTE_REFRESH_INTERVAL_MS }), false);
  assert.ok(distanceMeters(origin, meaningfulMove) >= 20 && distanceMeters(origin, meaningfulMove) <= 30);
  assert.equal(shouldRefreshRoute({ currentProvider: meaningfulMove, routedFrom: origin, now, lastRequestedAt: now - ROUTE_REFRESH_INTERVAL_MS }), true);
  assert.equal(shouldRefreshRoute({ currentProvider: meaningfulMove, routedFrom: origin, now, lastRequestedAt: now - ROUTE_REFRESH_INTERVAL_MS + 1 }), false);
});

test('identical rounded route endpoints deduplicate to the same OSRM request URL', () => {
  const destination = [28.35, 77.56];
  assert.equal(
    buildOsrmRouteUrl([28.340001, 77.550001], destination),
    buildOsrmRouteUrl([28.340004, 77.550004], destination)
  );
});

test('caller cancellation aborts the OSRM transport and settles without route metrics', async () => {
  const controller = new AbortController();
  const request = fetchOsrmRoute([28.34, 77.55], [28.35, 77.56], {
    signal: controller.signal,
    fetchImpl: (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    })
  });
  controller.abort();
  assert.equal(await request, null);
});

test('successful mocked OSRM response settles and reports measured request latency', async () => {
  const startedAt = performance.now();
  const result = await fetchOsrmRoute([28.34, 77.55], [28.35, 77.56], {
    fetchImpl: async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return { ok: true, json: async () => validPayload };
    }
  });
  const settledInMs = performance.now() - startedAt;
  console.log(`Mock OSRM success settled in ${settledInMs.toFixed(1)}ms`);
  assert.ok(result);
  assert.ok(settledInMs < 500, `mock response should settle promptly, took ${settledInMs.toFixed(1)}ms`);
});

test('network errors reject for the component to resolve into the unavailable state', async () => {
  await assert.rejects(fetchOsrmRoute([28.34, 77.55], [28.35, 77.56], {
    timeoutMs: 100,
    fetchImpl: async () => { throw new Error('network unavailable'); }
  }), /network unavailable/);
});

test('refreshes road route only after meaningful movement and cooldown', () => {
  const origin = [28.34, 77.55];
  const close = [28.3401, 77.5501];
  const far = [28.342, 77.55];
  const now = 100000;
  assert.ok(distanceMeters(origin, far) > ROUTE_REFRESH_DISTANCE_METERS);
  assert.equal(shouldRefreshRoute({ currentProvider: close, routedFrom: origin, now, lastRequestedAt: now - ROUTE_REFRESH_INTERVAL_MS }), false);
  assert.equal(shouldRefreshRoute({ currentProvider: far, routedFrom: origin, now, lastRequestedAt: now - ROUTE_REFRESH_INTERVAL_MS + 1 }), false);
  assert.equal(shouldRefreshRoute({ currentProvider: far, routedFrom: origin, now, lastRequestedAt: now - ROUTE_REFRESH_INTERVAL_MS }), true);
});

test('nearby but distinct stored points are treated as separate locations without changing either point', () => {
  const provider = [28.3491, 77.55349];
  const destination = [28.34923, 77.55349];
  const separation = distanceMeters(provider, destination);
  assert.ok(separation > 13 && separation < 16);
  assert.notDeepEqual(provider, destination);
  assert.equal(buildOsrmRouteUrl(provider, destination).includes(`${provider[1]},${provider[0]};${destination[1]},${destination[0]}`), true);
});

test('identical valid locations are recognized as overlapping without offsetting either coordinate', () => {
  const provider = [28.3491, 77.55349];
  const destination = [28.3491, 77.55349];
  assert.deepEqual(provider, destination);
  assert.equal(distanceMeters(provider, destination), 0);
  assert.equal(buildOsrmRouteUrl(provider, destination).includes(`${provider[1]},${provider[0]};${destination[1]},${destination[0]}`), true);
});

test('development endpoint diagnostics redact both private OSRM coordinate pairs', () => {
  const safe = safeEndpointDescription('https://router.project-osrm.org/route/v1/driving/77.55349,28.3491;77.55,28.35?overview=full');
  assert.equal(safe, 'https://router.project-osrm.org/route/v1/driving/{coordinates}');
  assert.equal(safe.includes('28.3491'), false);
  assert.equal(safe.includes('77.55349'), false);
});
