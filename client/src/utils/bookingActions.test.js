import test from 'node:test';
import assert from 'node:assert/strict';
import { canProviderTransition, getProviderStatusActions } from './bookingActions.js';

test('accepted booking exposes only provider_on_the_way', () => {
  const booking = { status: 'accepted', allowedProviderStatuses: ['provider_on_the_way'] };
  assert.deepEqual(getProviderStatusActions(booking), [{ status: 'provider_on_the_way', label: 'On the way' }]);
  assert.equal(canProviderTransition(booking, 'provider_on_the_way'), true);
});

test('provider_on_the_way booking exposes only in_progress, never a duplicate on-the-way action', () => {
  const booking = { status: 'provider_on_the_way', allowedProviderStatuses: ['in_progress'] };
  assert.deepEqual(getProviderStatusActions(booking), [{ status: 'in_progress', label: 'Start Work' }]);
  assert.equal(canProviderTransition(booking, 'provider_on_the_way'), false);
  assert.equal(canProviderTransition(booking, 'in_progress'), true);
});

test('in_progress booking exposes completion as its only next action', () => {
  const booking = { status: 'in_progress', allowedProviderStatuses: ['completed'] };
  assert.deepEqual(getProviderStatusActions(booking), [{ status: 'completed', label: 'Complete job' }]);
  assert.equal(canProviderTransition(booking, 'completed'), true);
});

for (const status of ['completed', 'cancelled', 'rejected']) {
  test(`${status} booking exposes no provider actions`, () => {
    const booking = { status, allowedProviderStatuses: [] };
    assert.deepEqual(getProviderStatusActions(booking), []);
    assert.equal(canProviderTransition(booking, status), false);
  });
}

test('frontend does not invent actions when backend transition data is missing', () => {
  assert.deepEqual(getProviderStatusActions({ status: 'accepted' }), []);
});

test('frontend filters a backend status identical to the current booking status', () => {
  const booking = { status: 'provider_on_the_way', allowedProviderStatuses: ['provider_on_the_way', 'in_progress'] };
  assert.deepEqual(getProviderStatusActions(booking), [{ status: 'in_progress', label: 'Start Work' }]);
  assert.equal(canProviderTransition(booking, 'provider_on_the_way'), false);
});
