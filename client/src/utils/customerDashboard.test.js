import test from 'node:test';
import assert from 'node:assert/strict';
import { canCustomerCancelBooking, canCustomerOpenTracking, canShowVerifiedProviderPhone } from './customerDashboard.js';

test('tracking is offered only for eligible active booking states', () => {
  for (const status of ['accepted', 'provider_on_the_way', 'in_progress']) assert.equal(canCustomerOpenTracking({ status }), true);
  for (const status of ['pending', 'completed', 'cancelled', 'rejected']) assert.equal(canCustomerOpenTracking({ status }), false);
});

test('customer cancellation visibility follows the existing backend-cancellable statuses', () => {
  for (const status of ['pending', 'accepted', 'provider_on_the_way', 'in_progress']) assert.equal(canCustomerCancelBooking({ status }), true);
  for (const status of ['completed', 'cancelled', 'rejected']) assert.equal(canCustomerCancelBooking({ status }), false);
});

test('provider phone is displayed only when the booking response marks it verified', () => {
  assert.equal(canShowVerifiedProviderPhone({ phone: '9876543210', phoneVerified: true }), true);
  assert.equal(canShowVerifiedProviderPhone({ phone: '9876543210', phoneVerified: false }), false);
  assert.equal(canShowVerifiedProviderPhone({ phone: '9876543210' }), false);
});
