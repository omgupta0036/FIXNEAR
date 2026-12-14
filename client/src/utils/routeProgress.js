import { distanceBetweenLatLng } from './trackingMotion.js';

// Measure the nearest projection of the GPS point along an OSRM road polyline.
// A point far from that road is considered unreliable for route progress.
export const getRoadRouteProgressResult = (route, providerPosition, maxDeviationMeters = 150) => {
  const failure = (reason) => ({ progress: null, failureCategory: reason });
  const routeCoordinates = route?.coordinates;
  if (!Array.isArray(routeCoordinates) || routeCoordinates.length < 2 || !providerPosition || distanceBetweenLatLng(providerPosition, providerPosition) === null ||
      !routeCoordinates.every((point) => distanceBetweenLatLng(point, point) !== null)) return failure('invalid_coordinates_or_geometry');
  // OSRM may return repeated adjacent vertices after snapping/rounding. They
  // do not invalidate the road route, but zero-length segments make route
  // progress undefined. Ignore only those duplicate points for projection.
  const points = routeCoordinates.filter((point, index) => index === 0 || distanceBetweenLatLng(routeCoordinates[index - 1], point) > 0.1);
  if (points.length < 2) return failure('degenerate_geometry');
  let best = null;
  let distanceBefore = 0;
  let totalGeometryDistance = 0;
  const segmentLengths = points.slice(1).map((point, index) => distanceBetweenLatLng(points[index], point));
  if (segmentLengths.some((length) => !Number.isFinite(length) || length <= 0)) return failure('invalid_segment_geometry');
  totalGeometryDistance = segmentLengths.reduce((sum, length) => sum + length, 0);

  for (let index = 0; index < segmentLengths.length; index += 1) {
    const start = points[index];
    const end = points[index + 1];
    const meanLatitude = (start[0] + end[0]) / 2 * Math.PI / 180;
    const scaleX = Math.cos(meanLatitude);
    const dx = (end[1] - start[1]) * scaleX;
    const dy = end[0] - start[0];
    const px = (providerPosition[1] - start[1]) * scaleX;
    const py = providerPosition[0] - start[0];
    const denominator = dx * dx + dy * dy;
    const t = denominator === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / denominator));
    const projected = [start[0] + (end[0] - start[0]) * t, start[1] + (end[1] - start[1]) * t];
    const deviation = distanceBetweenLatLng(projected, providerPosition);
    if (!best || deviation < best.deviation) best = { index, t, projected, deviation, distanceBefore };
    distanceBefore += segmentLengths[index];
  }
  if (!best) return failure('route_projection_failed');
  if (best.deviation > maxDeviationMeters) return failure('provider_off_route');

  const geometryProgress = Math.max(0, Math.min(1, (best.distanceBefore + segmentLengths[best.index] * best.t) / totalGeometryDistance));
  const completedCoordinates = [...points.slice(0, best.index + 1), best.projected];
  const remainingCoordinates = [best.projected, ...points.slice(best.index + 1)];
  const distanceMeters = Number.isFinite(route.distanceMeters) ? Math.max(0, route.distanceMeters * (1 - geometryProgress)) : null;
  const durationSeconds = Number.isFinite(route.durationSeconds) ? Math.max(0, route.durationSeconds * (1 - geometryProgress)) : null;
  return { progress: { progress: geometryProgress, distanceMeters, durationSeconds, deviationMeters: best.deviation, completedCoordinates, remainingCoordinates }, failureCategory: null };
};

export const getRoadRouteProgress = (route, providerPosition, maxDeviationMeters = 150) => getRoadRouteProgressResult(route, providerPosition, maxDeviationMeters).progress;

export const formatArrivalTime = (durationSeconds, now = Date.now()) => {
  if (!Number.isFinite(durationSeconds) || durationSeconds < 0) return null;
  return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true }).format(new Date(now + durationSeconds * 1000));
};
