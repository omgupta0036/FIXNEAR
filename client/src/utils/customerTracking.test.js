import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getCustomerTrackingMessage, getPermittedLatestLocation, getTrackingPositionForEvent, isFreshTrackingTimestamp, isPermittedTrackingBooking, isValidGeoJsonCoordinates, subscribeToCustomerTracking } from './customerTracking.js';

test('accepts only valid numeric GeoJSON [longitude, latitude] coordinates', () => {
  assert.equal(isValidGeoJsonCoordinates([77.55, 28.34]), true);
  assert.equal(isValidGeoJsonCoordinates(['77.55', '28.34']), false);
  assert.equal(isValidGeoJsonCoordinates([181, 28]), false);
  assert.equal(isValidGeoJsonCoordinates([77, 91]), false);
  assert.equal(isValidGeoJsonCoordinates(null), false);
});

test('latest location is permitted only with consent and active booking state', () => {
  assert.equal(isPermittedTrackingBooking({ status: 'accepted', trackingStatus: 'active', providerConsent: true }), true);
  assert.equal(isPermittedTrackingBooking({ status: 'in_progress', trackingStatus: 'active', providerConsent: true }), true);
  assert.equal(isPermittedTrackingBooking({ status: 'accepted', trackingStatus: 'active', providerConsent: false }), false);
  assert.equal(isPermittedTrackingBooking({ status: 'completed', trackingStatus: 'active', providerConsent: true }), false);
});

test('customer map continues to accept fresh updates after arrival and during work, stopping only for terminal bookings', () => {
  const source = readFileSync(new URL('../components/LiveTrackingMap.jsx', import.meta.url), 'utf8');
  assert.match(source, /if \(terminalStatuses\.includes\(bookingStatusRef\.current\)\) return;/);
  assert.doesNotMatch(source, /if \(arrivalConfirmedRef\.current \|\| bookingStatusRef\.current === 'in_progress'\) return;/);
});

test('reconnect snapshot accepts only a fresh permitted point and safely handles missing coordinates', () => {
  const now = Date.now();
  const booking = { status: 'accepted', trackingStatus: 'active', providerConsent: true, latestProviderLocation: { coordinates: [77.55, 28.34], updatedAt: new Date(now - 1000).toISOString() } };
  assert.deepEqual(getPermittedLatestLocation(booking, now), { position: [28.34, 77.55], updatedAt: booking.latestProviderLocation.updatedAt });
  assert.equal(getPermittedLatestLocation({ ...booking, latestProviderLocation: null }, now), null);
  assert.equal(getPermittedLatestLocation({ ...booking, providerConsent: false }, now), null);
  assert.equal(getPermittedLatestLocation({ ...booking, latestProviderLocation: { coordinates: [77.55, 28.34], updatedAt: new Date(now - 121000).toISOString() } }, now), null);
  assert.equal(getPermittedLatestLocation({ ...booking, latestProviderLocation: { coordinates: [77.55, 28.34], updatedAt: new Date(now + 1000).toISOString() } }, now), null);
});

test('successive authorized location events produce updated Leaflet marker positions', () => {
  assert.deepEqual(getTrackingPositionForEvent({ bookingId: 'booking-1', coordinates: [77.55, 28.34] }, 'booking-1'), [28.34, 77.55]);
  assert.deepEqual(getTrackingPositionForEvent({ bookingId: 'booking-1', coordinates: [77.56, 28.35] }, 'booking-1'), [28.35, 77.56]);
  assert.equal(getTrackingPositionForEvent({ bookingId: 'other', coordinates: [77.56, 28.35] }, 'booking-1'), null);
  assert.equal(getTrackingPositionForEvent({ bookingId: 'booking-1', coordinates: null }, 'booking-1'), null);
});

test('rejects stale, future-dated and invalid realtime GPS timestamps', () => {
  const now = Date.now();
  assert.equal(isFreshTrackingTimestamp(new Date(now - 1000).toISOString(), now), true);
  assert.equal(isFreshTrackingTimestamp(new Date(now - 121000).toISOString(), now), false);
  assert.equal(isFreshTrackingTimestamp(new Date(now + 1000).toISOString(), now), false);
  assert.equal(isFreshTrackingTimestamp('not-a-date', now), false);
});

test('reports sharing, stale location, stopped sharing and terminal status accurately', () => {
  const active = { status: 'provider_on_the_way', trackingStatus: 'active', providerConsent: true };
  assert.match(getCustomerTrackingMessage(active, { connected: true, hasLocation: true }), /sharing their location/);
  assert.match(getCustomerTrackingMessage(active, { connected: true, hasLocation: false }), /temporarily unavailable/);
  assert.match(getCustomerTrackingMessage({ ...active, trackingStatus: 'stopped', providerConsent: false }, { connected: true, hasLocation: false }), /stopped sharing/);
  assert.match(getCustomerTrackingMessage({ ...active, status: 'completed' }, { connected: true, hasLocation: false }), /completed/);
  assert.match(getCustomerTrackingMessage({ ...active, status: 'cancelled' }, { connected: true, hasLocation: false }), /cancelled/);
  assert.match(getCustomerTrackingMessage({ ...active, trackingStatus: 'awaiting_consent', providerConsent: false }, { connected: true, hasLocation: false }), /Waiting for the provider’s location/);
});

test('realtime subscription filters booking events, refreshes on reconnect and removes listeners', () => {
  const handlers = new Map();
  const socket = {
    connected: true,
    on(event, handler) { handlers.set(event, [...(handlers.get(event) || []), handler]); },
    off(event, handler) { handlers.set(event, (handlers.get(event) || []).filter((item) => item !== handler)); }
  };
  const locations = [];
  let statusCount = 0;
  let reconnectCount = 0;
  let joins = 0;
  let leaves = 0;
  const unsubscribe = subscribeToCustomerTracking({
    socket, bookingId: 'booking-1', onLocation: (event) => locations.push(event), onStatus: () => statusCount++,
    onReconnect: () => reconnectCount++, join: () => joins++, leave: () => leaves++
  });
  assert.equal(joins, 1);
  assert.equal(reconnectCount, 1);
  assert.equal(handlers.get('tracking:location:update').length, 1);
  handlers.get('tracking:location:update')[0]({ bookingId: 'another-booking', coordinates: [1, 2] });
  handlers.get('tracking:location:update')[0]({ bookingId: 'booking-1', coordinates: [77.55, 28.34] });
  handlers.get('tracking_status_updated')[0]({ bookingId: 'another-booking' });
  handlers.get('tracking_status_updated')[0]({ bookingId: 'booking-1', trackingStatus: 'stopped' });
  assert.equal(locations.length, 1);
  assert.equal(statusCount, 1);
  handlers.get('connect')[0]();
  assert.equal(joins, 2);
  assert.equal(reconnectCount, 2);
  unsubscribe();
  assert.equal(handlers.get('tracking:location:update').length, 0);
  assert.equal(handlers.get('tracking_status_updated').length, 0);
  assert.equal(handlers.get('connect').length, 0);
  assert.equal(leaves, 1);
});
