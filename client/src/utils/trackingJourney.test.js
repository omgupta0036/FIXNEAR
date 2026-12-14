import test from 'node:test';
import assert from 'node:assert/strict';
import { getTrackingJourney } from './trackingJourney.js';

test('journey highlights accepted and on-the-way steps from persisted status history', () => {
  const acceptedAt = '2026-11-29T06:00:00.000Z';
  const onTheWayAt = '2026-11-29T06:10:00.000Z';
  const steps = getTrackingJourney({
    status: 'provider_on_the_way',
    statusHistory: [
      { status: 'accepted', at: acceptedAt },
      { status: 'provider_on_the_way', at: onTheWayAt }
    ]
  });

  assert.equal(steps[0].complete, true);
  assert.equal(steps[0].timestamp, acceptedAt);
  assert.equal(steps[1].current, true);
  assert.equal(steps[1].timestamp, onTheWayAt);
  assert.equal(steps[2].timestamp, null);
});

test('arrival, work and completion only use actual recorded timestamps', () => {
  const arrivedAt = '2026-11-29T06:20:00.000Z';
  const startedAt = '2026-11-29T06:25:00.000Z';
  const completedAt = '2026-11-29T07:00:00.000Z';
  const steps = getTrackingJourney({
    status: 'completed',
    arrivalConfirmedAt: arrivedAt,
    completedAt,
    statusHistory: [
      { status: 'accepted', at: '2026-11-29T06:00:00.000Z' },
      { status: 'provider_on_the_way', at: '2026-11-29T06:10:00.000Z' },
      { status: 'in_progress', at: startedAt },
      { status: 'completed', at: completedAt }
    ]
  });

  assert.deepEqual(steps.map(({ complete }) => complete), [true, true, true, true, true]);
  assert.equal(steps[2].timestamp, arrivedAt);
  assert.equal(steps[3].timestamp, startedAt);
  assert.equal(steps[4].timestamp, completedAt);
});

test('unrecorded milestone timestamps stay blank rather than being invented', () => {
  const steps = getTrackingJourney({ status: 'in_progress', statusHistory: [] });
  assert.equal(steps[2].complete, false);
  assert.equal(steps[2].timestamp, null);
  assert.equal(steps[3].current, true);
  assert.equal(steps[3].timestamp, null);
});
