import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNearbyProviderParams, formatProviderDistance, isValidGeoJsonCoordinates, SERVICE_DISCOVERY_RADII_KM } from './serviceDiscovery.js';

test('discovery validates MongoDB GeoJSON coordinate order and bounds', () => {
  assert.equal(isValidGeoJsonCoordinates([77.5534934, 28.34910515]), true);
  assert.equal(isValidGeoJsonCoordinates([28.34910515, 77.5534934]), true); // Both are numerically valid; caller order is tested via request params.
  assert.equal(isValidGeoJsonCoordinates([181, 28]), false);
  assert.equal(isValidGeoJsonCoordinates([77, 91]), false);
  assert.equal(isValidGeoJsonCoordinates(['77.5', '28.3']), false);
});

test('nearby request sends longitude as lng, latitude as lat, and preserves the 10 km default', () => {
  const params = buildNearbyProviderParams({ coordinates: [77.5534934, 28.34910515], category: 'plumber' });
  assert.deepEqual(params, {
    lng: 77.5534934,
    lat: 28.34910515,
    maxDistance: 10000,
    category: 'plumber',
    sortBy: 'distance',
    page: 1,
    limit: 50
  });
});

test('radius, service price, price sorting and availability map to the existing discovery API', () => {
  assert.deepEqual(SERVICE_DISCOVERY_RADII_KM, [5, 10, 15, 20]);
  const params = buildNearbyProviderParams({ coordinates: [77.5, 28.3], category: 'electrician', radiusKm: 15, sortBy: 'price_high', maxServicePrice: '1200', availableOnly: false });
  assert.equal(params.maxDistance, 15000);
  assert.equal(params.maxServicePrice, 1200);
  assert.equal(params.sortBy, 'price_high');
  assert.equal(params.includeUnavailable, 'true');
  assert.equal(buildNearbyProviderParams({ coordinates: [77.5], category: 'plumber' }), null);
});

test('distance labels require an actual finite MongoDB distance value', () => {
  assert.equal(formatProviderDistance(0.42), '420 m');
  assert.equal(formatProviderDistance(2.34), '2.3 km');
  assert.equal(formatProviderDistance(null), null);
  assert.equal(formatProviderDistance(Number.NaN), null);
});
