const DEFAULT_ARRIVAL_RADIUS_METERS = 100;
const MAX_ARRIVAL_ACCURACY_METERS = 50;
const TRACKING_POINT_MAX_AGE_MS = 120000;
const EARTH_RADIUS_METERS = 6371008.8;

const getArrivalRadiusMeters = (env = process.env) => {
  if (env.ARRIVAL_RADIUS_METERS === undefined || env.ARRIVAL_RADIUS_METERS === '') return DEFAULT_ARRIVAL_RADIUS_METERS;
  const radius = Number(env.ARRIVAL_RADIUS_METERS);
  if (!Number.isFinite(radius) || radius < 1 || radius > 5000) {
    throw new Error('ARRIVAL_RADIUS_METERS must be a number between 1 and 5000.');
  }
  return radius;
};

const isValidCoordinates = (coordinates) => Array.isArray(coordinates) && coordinates.length === 2 &&
  typeof coordinates[0] === 'number' && Number.isFinite(coordinates[0]) && coordinates[0] >= -180 && coordinates[0] <= 180 &&
  typeof coordinates[1] === 'number' && Number.isFinite(coordinates[1]) && coordinates[1] >= -90 && coordinates[1] <= 90;

const distanceBetweenCoordinatesMeters = (from, to) => {
  if (!isValidCoordinates(from) || !isValidCoordinates(to)) return null;
  const radians = (degrees) => degrees * Math.PI / 180;
  const lat1 = radians(from[1]);
  const lat2 = radians(to[1]);
  const deltaLat = lat2 - lat1;
  const deltaLon = radians(to[0] - from[0]);
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(deltaLon / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const isFreshTimestamp = (value, now = Date.now(), maxAgeMs = TRACKING_POINT_MAX_AGE_MS) => {
  const timestamp = new Date(value).getTime();
  const ageMs = now - timestamp;
  return Number.isFinite(timestamp) && ageMs >= 0 && ageMs <= maxAgeMs;
};

const getArrivalEligibility = (booking, now = Date.now()) => {
  const point = booking?.latestProviderLocation;
  const customerCoordinates = booking?.customerLocation?.coordinates;
  const providerCoordinates = point?.coordinates;
  const distanceMeters = distanceBetweenCoordinatesMeters(providerCoordinates, customerCoordinates);
  const accuracyMeters = point?.accuracyMeters;
  const fresh = isFreshTimestamp(point?.updatedAt, now);
  const accuracyAcceptable = Number.isFinite(accuracyMeters) && accuracyMeters >= 0 && accuracyMeters <= MAX_ARRIVAL_ACCURACY_METERS;
  const activeAndConsented = booking?.status === 'provider_on_the_way' && booking.trackingStatus === 'active' && booking.providerConsent === true;
  const radiusMeters = getArrivalRadiusMeters();
  return {
    eligible: Boolean(activeAndConsented && fresh && accuracyAcceptable && distanceMeters !== null && distanceMeters <= radiusMeters),
    distanceMeters: fresh && distanceMeters !== null ? Math.round(distanceMeters) : null,
    accuracyMeters: fresh && Number.isFinite(accuracyMeters) ? accuracyMeters : null,
    fresh,
    accuracyAcceptable,
    radiusMeters
  };
};

module.exports = {
  DEFAULT_ARRIVAL_RADIUS_METERS,
  MAX_ARRIVAL_ACCURACY_METERS,
  TRACKING_POINT_MAX_AGE_MS,
  getArrivalRadiusMeters,
  isValidCoordinates,
  distanceBetweenCoordinatesMeters,
  isFreshTimestamp,
  getArrivalEligibility
};
