import test from 'node:test';
import assert from 'node:assert/strict';
import { CURRENT_LOCATION_ADDRESS_FALLBACK, requestDeviceCoordinates, reverseGeocodeCoordinates, searchLocationPlaces } from './currentLocation.js';

test('explicit device location returns numeric GeoJSON coordinates in longitude/latitude order', async () => {
  const coordinates = await requestDeviceCoordinates({ getCurrentPosition: (success) => success({ coords: { latitude: 28.3491, longitude: 77.55349 } }) });
  assert.deepEqual(coordinates, [77.55349, 28.3491]);
  assert.equal(typeof coordinates[0], 'number');
  assert.equal(typeof coordinates[1], 'number');
});

test('permission denial and device timeout have distinct useful errors', async () => {
  await assert.rejects(requestDeviceCoordinates({ getCurrentPosition: (_success, fail) => fail({ code: 1 }) }), { code: 'PERMISSION_DENIED' });
  await assert.rejects(requestDeviceCoordinates({ getCurrentPosition: (_success, fail) => fail({ code: 3 }) }), { code: 'TIMEOUT' });
});

test('reverse geocoding displays a place label without mutating numeric coordinates', async () => {
  const coordinates = [77.50123, 28.40123];
  const label = await reverseGeocodeCoordinates(coordinates, async (path, options) => {
    assert.equal(path, '/location/reverse-geocode');
    assert.deepEqual(options.params, { lat: 28.40123, lon: 77.50123 });
    return { data: { data: { address: 'Greater Noida, Gautam Buddha Nagar, Uttar Pradesh, India' } } };
  });
  assert.equal(label, 'Greater Noida, Gautam Buddha Nagar, Uttar Pradesh, India');
  assert.deepEqual(coordinates, [77.50123, 28.40123]);
  assert.equal(typeof coordinates[0], 'number');
});

test('unchanged coordinates reuse a successful in-memory address result', async () => {
  let calls = 0;
  const request = async () => { calls += 1; return { data: { data: { address: 'Test locality, Test state, India' } } }; };
  const point = [76.12345, 27.12345];
  assert.equal(await reverseGeocodeCoordinates(point, request), 'Test locality, Test state, India');
  assert.equal(await reverseGeocodeCoordinates([...point], request), 'Test locality, Test state, India');
  assert.equal(calls, 1);
});

test('reverse geocoding network, rate-limit and empty responses use the friendly fallback', async () => {
  const point = [75.12345, 26.12345];
  assert.equal(await reverseGeocodeCoordinates(point, async () => { throw new Error('network'); }), null);
  assert.equal(await reverseGeocodeCoordinates([75.12346, 26.12346], async () => { const error = new Error('rate limited'); error.response = { status: 429 }; throw error; }), null);
  assert.equal(await reverseGeocodeCoordinates([75.12347, 26.12347], async () => ({ data: { data: { address: '' } } })), null);
  assert.equal(CURRENT_LOCATION_ADDRESS_FALLBACK, 'Current location detected — address unavailable');
});

test('manual place result retains its actual coordinates and rejects malformed results', async () => {
  const results = await searchLocationPlaces('Greater Noida', async (_path, options) => {
    assert.equal(options.params.q, 'Greater Noida');
    return { data: { data: { results: [
      { label: 'Greater Noida, Uttar Pradesh, India', coordinates: [77.5, 28.4] },
      { label: 'Invalid coordinates', coordinates: ['77.5', '28.4'] }
    ] } } };
  });
  assert.deepEqual(results, [{ label: 'Greater Noida, Uttar Pradesh, India', coordinates: [77.5, 28.4] }]);
});

test('landing page requests GPS only after an explicit location action', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../pages/LandingPage.jsx', import.meta.url), 'utf8');
  assert.match(source, /const handleDetectLocation = async/);
  assert.doesNotMatch(source, /useEffect\(\(\)\s*=>\s*\{\s*handleDetectLocation\(\);\s*\},\s*\[\]\s*\)/);
});

test('manual place search requires an explicit submit instead of Nominatim autocomplete', async () => {
  const { readFile } = await import('node:fs/promises');
  const source = await readFile(new URL('../components/LocationSearchAutocomplete.jsx', import.meta.url), 'utf8');
  assert.match(source, /<form onSubmit=\{search\}/);
  assert.doesNotMatch(source, /onChange=\{[^}]*searchLocationPlaces/);
});
