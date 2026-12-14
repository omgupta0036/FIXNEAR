import { isValidGeoJsonCoordinates } from './customerTracking.js';

export const DEFAULT_OSRM_ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving';
export const ROUTE_REFRESH_DISTANCE_METERS = 25;
export const ROUTE_REFRESH_INTERVAL_MS = Math.max(1000, Number(import.meta.env?.VITE_ROUTE_MIN_RECALCULATION_INTERVAL_MS) || 15000);
export const ROUTE_REQUEST_TIMEOUT_MS = 8000;
const OSRM_COORDINATE_DECIMALS = 5;

const routeDiagnostic = (event, details = {}) => {
  if (!import.meta.env?.DEV) return;
  console.info('[FixNear route]', { event, ...details });
};

export const safeEndpointDescription = (url) => {
  try {
    const parsed = new URL(url);
    const routePrefix = '/route/v1/driving/';
    const routeIndex = parsed.pathname.indexOf(routePrefix);
    const path = routeIndex >= 0 ? `${parsed.pathname.slice(0, routeIndex + routePrefix.length)}{coordinates}` : parsed.pathname;
    return `${parsed.origin}${path}`;
  } catch { return 'configured OSRM endpoint'; }
};

export const getRouteStateAfterRequest = (route) => route ? 'ready' : 'unavailable';

export const distanceMeters = (from, to) => {
  if (!Array.isArray(from) || !Array.isArray(to) || from.length !== 2 || to.length !== 2) return null;
  const radians = (degrees) => degrees * Math.PI / 180;
  const [lat1, lng1] = from.map(radians);
  const [lat2, lng2] = to.map(radians);
  const dLat = lat2 - lat1;
  const dLng = lng2 - lng1;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const shouldRefreshRoute = ({ currentProvider, routedFrom, now, lastRequestedAt, minimumDistanceMeters = ROUTE_REFRESH_DISTANCE_METERS, minimumIntervalMs = ROUTE_REFRESH_INTERVAL_MS }) => {
  if (!currentProvider || !routedFrom) return true;
  return distanceMeters(routedFrom, currentProvider) >= minimumDistanceMeters &&
    now - (lastRequestedAt || 0) >= minimumIntervalMs;
};

export const parseOsrmRoute = (payload) => {
  const route = payload?.code === 'Ok' ? payload.routes?.[0] : null;
  const coordinates = route?.geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2 ||
      !coordinates.every(isValidGeoJsonCoordinates) ||
      !Number.isFinite(route.distance) || route.distance < 0 ||
      !Number.isFinite(route.duration) || route.duration < 0) return null;
  return {
    coordinates: coordinates.map(([longitude, latitude]) => [latitude, longitude]),
    distanceMeters: route.distance,
    durationSeconds: route.duration
  };
};

export const formatRouteDistance = (meters) => {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
};

export const formatRouteEta = (seconds) => {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  return `About ${Math.max(1, Math.round(seconds / 60))} min`;
};

export const buildOsrmRouteUrl = (from, destination, baseUrl = import.meta.env?.VITE_OSRM_ROUTE_URL || DEFAULT_OSRM_ROUTE_URL) => {
  if (!Array.isArray(from) || !Array.isArray(destination) || from.length !== 2 || destination.length !== 2 ||
      !from.every(Number.isFinite) || !destination.every(Number.isFinite) ||
      Math.abs(from[0]) > 90 || Math.abs(from[1]) > 180 || Math.abs(destination[0]) > 90 || Math.abs(destination[1]) > 180) return null;
  // GPS can carry many decimal places that OSRM cannot usefully resolve. Keep
  // the live marker at full accuracy; round only the road-routing request.
  const rounded = (value) => Number(value.toFixed(OSRM_COORDINATE_DECIMALS));
  const url = `${baseUrl.replace(/\/$/, '')}/${rounded(from[1])},${rounded(from[0])};${rounded(destination[1])},${rounded(destination[0])}`;
  return `${url}?overview=full&geometries=geojson&steps=false`;
};

export const fetchOsrmRoute = async (from, destination, { fetchImpl = fetch, baseUrl, signal, timeoutMs = ROUTE_REQUEST_TIMEOUT_MS } = {}) => {
  const url = buildOsrmRouteUrl(from, destination, baseUrl);
  if (!url) {
    routeDiagnostic('request_failed', { category: 'invalid_coordinates' });
    return null;
  }
  if (signal?.aborted) {
    routeDiagnostic('request_cancelled', { category: 'caller_aborted' });
    return null;
  }

  const requestController = new AbortController();
  let timedOut = false;
  let timeoutId;
  const startedAt = performance.now();
  const abortRequest = () => {
    routeDiagnostic('request_cancelled', { category: 'caller_aborted', durationMs: Math.round(performance.now() - startedAt) });
    requestController.abort();
  };
  signal?.addEventListener('abort', abortRequest, { once: true });
  routeDiagnostic('request_started', { endpoint: safeEndpointDescription(url), coordinateOrder: 'longitude,latitude', timeoutMs });

  const request = (async () => {
    try {
      const response = await fetchImpl(url, { signal: requestController.signal, headers: { Accept: 'application/json' } });
      if (!response.ok) {
        routeDiagnostic('request_failed', { category: response.status === 429 ? 'rate_limited' : 'http_error', status: response.status, durationMs: Math.round(performance.now() - startedAt) });
        return null;
      }
      const payload = await response.json();
      const route = parseOsrmRoute(payload);
      routeDiagnostic('response_received', {
        status: response.status,
        responseCode: typeof payload?.code === 'string' ? payload.code : 'missing',
        geometryValid: Boolean(route),
        durationMs: Math.round(performance.now() - startedAt),
        ...(route ? { routeDistanceMeters: Math.round(route.distanceMeters), routeDurationSeconds: Math.round(route.durationSeconds) } : {})
      });
      if (!route) routeDiagnostic('request_failed', { category: payload?.code === 'NoRoute' ? 'no_route' : 'invalid_response', responseCode: typeof payload?.code === 'string' ? payload.code : 'missing' });
      return route;
    } catch (error) {
      if (timedOut || signal?.aborted) return null;
      routeDiagnostic('request_failed', { category: error?.name === 'TypeError' ? 'network_or_cors' : 'response_parse_error', durationMs: Math.round(performance.now() - startedAt) });
      throw error;
    }
  })();
  const timeout = new Promise((resolve) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      requestController.abort();
      routeDiagnostic('request_failed', { category: 'timeout', durationMs: Math.round(performance.now() - startedAt) });
      resolve(null);
    }, Math.max(1, timeoutMs));
  });

  try {
    return await Promise.race([request, timeout]);
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', abortRequest);
  }
};
