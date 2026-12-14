import test from 'node:test';
import assert from 'node:assert/strict';
import { areLatLngPositionsEqual, bearingBetweenLatLng, distanceBetweenLatLng, interpolateLatLng, isPlausibleProviderFix } from './trackingMotion.js';

test('valid consecutive GPS points produce bearing and smooth interpolated positions', () => {
  const from = [28.6, 77.2];
  const to = [28.601, 77.2];
  assert.ok(distanceBetweenLatLng(from, to) > 100);
  assert.ok(Math.abs(bearingBetweenLatLng(from, to)) < 1);
  const halfway = interpolateLatLng(from, to, 0.5);
  assert.ok(halfway[0] > from[0] && halfway[0] < to[0]);
});

test('equivalent GPS targets do not restart marker animation', () => {
  assert.equal(areLatLngPositionsEqual([28.6, 77.2], [28.6, 77.2]), true);
  assert.equal(areLatLngPositionsEqual([28.6, 77.2], [28.6001, 77.2]), false);
  assert.equal(areLatLngPositionsEqual(null, [28.6, 77.2]), false);
});

test('provider fixes reject invalid, stale, future, out-of-order, and impossible jumps', () => {
  const now = Date.now();
  const previous = { coordinates: [77.2, 28.6], updatedAt: new Date(now - 10000).toISOString() };
  assert.equal(isPlausibleProviderFix(null, { coordinates: [181, 28.6], updatedAt: new Date(now).toISOString() }, { now }), false);
  assert.equal(isPlausibleProviderFix(null, { coordinates: [77.2, 28.6], updatedAt: new Date(now + 1).toISOString() }, { now }), false);
  assert.equal(isPlausibleProviderFix(previous, { coordinates: [77.2, 28.6], updatedAt: previous.updatedAt }, { now }), false);
  assert.equal(isPlausibleProviderFix(previous, { coordinates: [78.2, 28.6], updatedAt: new Date(now).toISOString() }, { now }), false);
  assert.equal(isPlausibleProviderFix(null, { coordinates: [77.2, 28.6], updatedAt: new Date(now - 121000).toISOString() }, { now }), false);
});
