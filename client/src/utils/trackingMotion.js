import { isFreshTrackingTimestamp, isValidGeoJsonCoordinates } from './customerTracking.js';

export const MAX_PROVIDER_SPEED_METERS_PER_SECOND = 55;
export const MIN_MARKER_MOVEMENT_METERS = 2;
export const areLatLngPositionsEqual = (a, b, tolerance = 1e-9) => Array.isArray(a) && Array.isArray(b) && a.length === 2 && b.length === 2 &&
  a.every((value, index) => Number.isFinite(value) && Number.isFinite(b[index]) && Math.abs(value - b[index]) <= tolerance);

export const distanceBetweenLatLng = (from, to) => {
  if (!Array.isArray(from) || !Array.isArray(to) || from.length !== 2 || to.length !== 2 || ![...from, ...to].every(Number.isFinite) ||
      Math.abs(from[0]) > 90 || Math.abs(to[0]) > 90 || Math.abs(from[1]) > 180 || Math.abs(to[1]) > 180) return null;
  const radians = (degrees) => degrees * Math.PI / 180;
  const [lat1, lon1] = from.map(radians);
  const [lat2, lon2] = to.map(radians);
  const a = Math.sin((lat2 - lat1) / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin((lon2 - lon1) / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

export const bearingBetweenLatLng = (from, to) => {
  if (distanceBetweenLatLng(from, to) === null) return null;
  const radians = (degrees) => degrees * Math.PI / 180;
  const [lat1, lon1] = from.map(radians);
  const [lat2, lon2] = to.map(radians);
  const y = Math.sin(lon2 - lon1) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1);
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
};

export const isPlausibleProviderFix = (previous, next, { now = Date.now(), maxSpeed = MAX_PROVIDER_SPEED_METERS_PER_SECOND } = {}) => {
  if (!isValidGeoJsonCoordinates(next?.coordinates) || !isFreshTrackingTimestamp(next?.updatedAt, now)) return false;
  if (!previous) return true;
  const previousAt = new Date(previous.updatedAt).getTime();
  const nextAt = new Date(next.updatedAt).getTime();
  if (!Number.isFinite(previousAt) || nextAt <= previousAt) return false;
  const from = [previous.coordinates[1], previous.coordinates[0]];
  const to = [next.coordinates[1], next.coordinates[0]];
  const distance = distanceBetweenLatLng(from, to);
  return distance !== null && distance <= Math.max(MIN_MARKER_MOVEMENT_METERS, (nextAt - previousAt) / 1000 * maxSpeed + 20);
};

export const interpolateLatLng = (from, to, progress) => {
  if (distanceBetweenLatLng(from, to) === null || !Number.isFinite(progress)) return null;
  const t = Math.max(0, Math.min(1, progress));
  const eased = t * (2 - t);
  return [from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased];
};
