import test from 'node:test';
import assert from 'node:assert/strict';
import { formatArrivalTime, getRoadRouteProgress, getRoadRouteProgressResult } from './routeProgress.js';

const route = {
  coordinates: [[0, 0], [0, 0.01]],
  distanceMeters: 1000,
  durationSeconds: 600
};

test('route progress returns traveled and remaining road geometry and metrics', () => {
  const progress = getRoadRouteProgress(route, [0, 0.005]);
  assert.ok(progress);
  assert.ok(Math.abs(progress.progress - 0.5) < 0.001);
  assert.ok(Math.abs(progress.distanceMeters - 500) < 1);
  assert.ok(Math.abs(progress.durationSeconds - 300) < 1);
  assert.equal(progress.completedCoordinates.length, 2);
  assert.equal(progress.remainingCoordinates.length, 2);
});

test('duplicate adjacent OSRM vertices do not invalidate otherwise valid route metrics', () => {
  const duplicatedRoute = { ...route, coordinates: [[0, 0], [0, 0], [0, 0.005], [0, 0.01]] };
  const progress = getRoadRouteProgress(duplicatedRoute, [0, 0.005]);
  assert.ok(progress);
  assert.ok(Math.abs(progress.distanceMeters - 500) < 1);
  assert.ok(Math.abs(progress.durationSeconds - 300) < 1);
  assert.ok(progress.remainingCoordinates.length >= 2);
  assert.equal(getRoadRouteProgress({ ...route, coordinates: [[0, 0], [0, 0]] }, [0, 0]), null);
});

test('overlapping provider and destination route points report zero remaining distance', () => {
  const progress = getRoadRouteProgress(route, [0, 0.01]);
  assert.ok(progress);
  assert.ok(progress.distanceMeters < 0.01);
  assert.ok(progress.durationSeconds < 0.01);
});

test('invalid routes or provider coordinates have no progress estimate', () => {
  assert.equal(getRoadRouteProgress(null, [0, 0]), null);
  assert.equal(getRoadRouteProgress(route, [91, 0]), null);
  assert.equal(getRoadRouteProgress({ ...route, coordinates: [[0, 0], [91, 200]] }, [0, 0]), null);
});

test('route progress diagnostics distinguish invalid geometry from a provider fix off the route', () => {
  assert.equal(getRoadRouteProgressResult({ coordinates: [[0, 0], [91, 200]] }, [0, 0]).failureCategory, 'invalid_coordinates_or_geometry');
  assert.equal(getRoadRouteProgressResult(route, [1, 1]).failureCategory, 'provider_off_route');
});

test('arrival time is explicitly formatted in Asia/Kolkata', () => {
  assert.equal(formatArrivalTime(0, Date.parse('2026-01-01T00:00:00Z')), '5:30 am');
});
