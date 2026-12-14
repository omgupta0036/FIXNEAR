const test = require('node:test');
const assert = require('node:assert/strict');
const { reverseGeocode, searchPlaces, formatAddress, isCoordinate } = require('../src/services/reverseGeocodeService');

test('reverse geocoding sends an identifying app User-Agent and formats a concise locality', async () => {
  let requestedUrl;
  let requestedHeaders;
  const result = await reverseGeocode(28.40111, 77.50111, {
    now: () => 1_000_000,
    fetchImpl: async (url, options) => {
      requestedUrl = new URL(url);
      requestedHeaders = options.headers;
      return { ok: true, status: 200, json: async () => ({ address: { city: 'Greater Noida', county: 'Gautam Buddha Nagar', state: 'Uttar Pradesh', country: 'India' } }) };
    }
  });
  assert.equal(result.address, 'Greater Noida, Gautam Buddha Nagar, Uttar Pradesh, India');
  assert.equal(requestedUrl.hostname, 'nominatim.openstreetmap.org');
  assert.equal(requestedUrl.searchParams.get('lat'), '28.40111');
  assert.equal(requestedUrl.searchParams.get('lon'), '77.50111');
  assert.match(requestedHeaders['User-Agent'], /^FixNear\//);
});

test('address formatter tolerates missing locality and falls back to available address fields', () => {
  assert.equal(formatAddress({ state: 'Uttar Pradesh', country: 'India' }, ''), 'Uttar Pradesh, India');
  assert.equal(formatAddress({}, 'Village, District, State, Country, Extra'), 'Village, District, State, Country');
  assert.equal(formatAddress(null, ''), '');
});

test('Nominatim network failure, 429 response and malformed empty address are surfaced safely', async () => {
  await assert.rejects(reverseGeocode(28.40211, 77.50211, { now: () => 1_000_000, fetchImpl: async () => { throw new TypeError('network unavailable'); } }), /network unavailable/);
  await assert.rejects(reverseGeocode(28.40311, 77.50311, { now: () => 1_000_000, fetchImpl: async () => ({ ok: false, status: 429 }) }), { code: 'UPSTREAM_RATE_LIMIT' });
  await assert.rejects(reverseGeocode(28.40411, 77.50411, { now: () => 1_000_000, fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ address: {} }) }) }), { code: 'EMPTY_ADDRESS' });
});

test('invalid coordinates and search results are validated without inventing locations', async () => {
  assert.equal(isCoordinate(91, 77), false);
  await assert.rejects(reverseGeocode(91, 77, { fetchImpl: async () => { throw new Error('must not request'); } }), { code: 'INVALID_COORDINATES' });
  const places = await searchPlaces('Greater Noida', {
    now: () => 1_000_000,
    fetchImpl: async (url) => {
      const requestUrl = new URL(url);
      assert.equal(requestUrl.searchParams.get('q'), 'Greater Noida');
      return { ok: true, status: 200, json: async () => [
        { lat: '28.4', lon: '77.5', address: { city: 'Greater Noida', state: 'Uttar Pradesh', country: 'India' } },
        { lat: '91', lon: '77', display_name: 'Invalid result' }
      ] };
    }
  });
  assert.deepEqual(places, [{ label: 'Greater Noida, Uttar Pradesh, India', coordinates: [77.5, 28.4] }]);
});

test('repeated successful reverse lookup is served from cache', async () => {
  let calls = 0;
  const options = { now: () => 2_000_000, fetchImpl: async () => { calls += 1; return { ok: true, status: 200, json: async () => ({ address: { town: 'Cached Town', country: 'India' } }) }; } };
  assert.equal((await reverseGeocode(28.40511, 77.50511, options)).address, 'Cached Town, India');
  assert.equal((await reverseGeocode(28.40511, 77.50511, options)).address, 'Cached Town, India');
  assert.equal(calls, 1);
});

test('distinct Nominatim requests are serialized to no more than one request per second', async () => {
  const started = [];
  const fetchImpl = async () => {
    started.push(performance.now());
    return { ok: true, status: 200, json: async () => [] };
  };
  await Promise.all([
    searchPlaces('Unique queue place alpha', { fetchImpl }),
    searchPlaces('Unique queue place beta', { fetchImpl })
  ]);
  assert.equal(started.length, 2);
  assert.ok(started[1] - started[0] >= 950, `Nominatim calls were only ${Math.round(started[1] - started[0])}ms apart`);
});
