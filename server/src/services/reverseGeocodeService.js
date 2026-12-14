const NOMINATIM_BASE_URL = (process.env.NOMINATIM_BASE_URL || 'https://nominatim.openstreetmap.org').replace(/\/$/, '');
const USER_AGENT = 'FixNear/1.0 (location picker reverse geocoding)';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const MIN_REQUEST_INTERVAL_MS = 1000;
const MAX_CACHE_ENTRIES = 500;
const cache = new Map();
const searchCache = new Map();
const inFlight = new Map();
const searchInFlight = new Map();
let lastRequestAt = 0;
let requestQueue = Promise.resolve();

const delay = (duration) => new Promise((resolve) => setTimeout(resolve, duration));
const isCoordinate = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;

const requestNominatim = (url, fetchImpl, now) => {
  const networkTask = requestQueue.catch(() => {}).then(async () => {
    const waitMs = Math.max(0, MIN_REQUEST_INTERVAL_MS - (now() - lastRequestAt));
    if (waitMs) await delay(waitMs);
    lastRequestAt = now();
    const response = await fetchImpl(url, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(8000)
    });
    if (response.status === 429) {
      const error = new Error('Address lookup is temporarily rate limited.');
      error.code = 'UPSTREAM_RATE_LIMIT';
      throw error;
    }
    if (!response.ok) {
      const error = new Error('Address lookup is temporarily unavailable.');
      error.code = 'UPSTREAM_HTTP_ERROR';
      throw error;
    }
    return response.json();
  });
  requestQueue = networkTask.then(() => undefined, () => undefined);
  return networkTask;
};

const formatAddress = (address, displayName) => {
  if (!address || typeof address !== 'object' || Array.isArray(address)) return '';
  const locality = address.city || address.town || address.village || address.municipality || address.hamlet || address.suburb || address.neighbourhood;
  const district = address.state_district || address.county || address.district;
  const parts = [locality, district, address.state, address.country]
    .filter((part, index, all) => typeof part === 'string' && part.trim() && all.indexOf(part) === index)
    .map((part) => part.trim());
  if (parts.length) return parts.join(', ');
  if (typeof displayName === 'string') return displayName.split(',').map((part) => part.trim()).filter(Boolean).slice(0, 4).join(', ');
  return '';
};

const reverseGeocode = async (latitude, longitude, { fetchImpl = global.fetch, now = Date.now } = {}) => {
  const lat = Number(latitude);
  const lon = Number(longitude);
  if (!isCoordinate(lat, lon)) {
    const error = new Error('Invalid coordinates.');
    error.code = 'INVALID_COORDINATES';
    throw error;
  }
  const key = `${lat.toFixed(5)},${lon.toFixed(5)}`;
  const cached = cache.get(key);
  if (cached && cached.expiresAt > now()) return cached.value;
  if (inFlight.has(key)) return inFlight.get(key);

  const task = (async () => {
    const url = new URL(`${NOMINATIM_BASE_URL}/reverse`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('lat', String(lat));
    url.searchParams.set('lon', String(lon));
    const payload = await requestNominatim(url, fetchImpl, now);
    const label = formatAddress(payload?.address, payload?.display_name);
    if (!label) {
      const error = new Error('No readable address was returned.');
      error.code = 'EMPTY_ADDRESS';
      throw error;
    }
    const value = { address: label };
    if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
    cache.set(key, { value, expiresAt: now() + CACHE_TTL_MS });
    return value;
  })();
  inFlight.set(key, task);
  try { return await task; }
  finally { inFlight.delete(key); }
};

const searchPlaces = async (query, { fetchImpl = global.fetch, now = Date.now } = {}) => {
  const normalizedQuery = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : '';
  if (normalizedQuery.length < 3 || normalizedQuery.length > 120) {
    const error = new Error('Search text must contain 3 to 120 characters.');
    error.code = 'INVALID_QUERY';
    throw error;
  }
  const key = normalizedQuery.toLocaleLowerCase();
  const cached = searchCache.get(key);
  if (cached && cached.expiresAt > now()) return cached.value;
  if (searchInFlight.has(key)) return searchInFlight.get(key);
  const task = (async () => {
    const url = new URL(`${NOMINATIM_BASE_URL}/search`);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('addressdetails', '1');
    url.searchParams.set('limit', '5');
    url.searchParams.set('q', normalizedQuery);
    const payload = await requestNominatim(url, fetchImpl, now);
    const results = (Array.isArray(payload) ? payload : []).flatMap((item) => {
      const latitude = Number(item?.lat);
      const longitude = Number(item?.lon);
      if (!isCoordinate(latitude, longitude)) return [];
      const label = formatAddress(item?.address, item?.display_name);
      return label ? [{ label, coordinates: [longitude, latitude] }] : [];
    });
    if (searchCache.size >= MAX_CACHE_ENTRIES) searchCache.delete(searchCache.keys().next().value);
    searchCache.set(key, { value: results, expiresAt: now() + CACHE_TTL_MS });
    return results;
  })();
  searchInFlight.set(key, task);
  try { return await task; }
  finally { searchInFlight.delete(key); }
};

module.exports = { reverseGeocode, searchPlaces, formatAddress, isCoordinate };
