import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'BookingPaymentPanel.jsx'), 'utf8');

test('payment panel is restricted to completed bookings and displays server paise as INR', () => {
  assert.match(source, /if \(booking\.status !== 'completed'\) return null/);
  assert.match(source, /details\.amount \/ 100/);
  assert.match(source, /accepted final price/);
  assert.match(source, /customer-approved final price/);
  assert.match(source, /legacy_hourly_rate_reference/);
});

test('customer selects only cash or configured UPI and references stay pending verification', () => {
  assert.match(source, /selectMethod\('cash'\)/);
  assert.match(source, /selectMethod\('upi'\)/);
  assert.match(source, /!details\.upiConfigured/);
  assert.match(source, /paymentStatus === 'pending'/);
  assert.match(source, /verification_pending/);
  assert.match(source, /does not confirm payment/);
});

test('provider cash receipt action requires explicit checked confirmation and disables while busy', () => {
  assert.match(source, /I explicitly confirm that I received the agreed cash payment/);
  assert.match(source, /disabled=\{busy \|\| !confirmedCash\}/);
  assert.match(source, /\/cash\/confirm/);
  assert.match(source, /confirmReceived: true/);
});

test('frontend never submits an amount or a client-selected payment status', () => {
  assert.doesNotMatch(source, /api\.(post|patch)\([^\n]*\{[^}]*amount\s*:/);
  assert.doesNotMatch(source, /paymentStatus\s*:\s*['"]paid['"]/);
});

test('Razorpay uses server-created orders, verifies callback with backend and does not treat checkout dismissal as success', () => {
  assert.match(source, /razorpay\/order/);
  assert.match(source, /razorpay\/verify/);
  assert.match(source, /order_id: order\.orderId/);
  assert.match(source, /Checkout closed\. Payment status was not changed\./);
  assert.match(source, /Razorpay \(Test\)/);
  assert.match(source, /details\.razorpayConfigured/);
  assert.doesNotMatch(source, /RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET/);
});

test('Razorpay failure offers retry only after backend status is failed and shows persisted attempts', () => {
  assert.match(source, /payment\.paymentMethod === 'razorpay' && payment\.paymentStatus === 'failed'/);
  assert.match(source, /Retry Payment/);
  assert.match(source, /payment\.razorpayAttempts/);
  assert.match(source, /FixNear will enable a retry after the server confirms the failure/);
  assert.match(source, /api\.post\(`\/payments\/bookings\/\$\{booking\._id\}\/razorpay\/order`\)/);
});

test('authorized and pending Razorpay attempts can be reconciled without creating a new order', () => {
  assert.match(source, /payment\.razorpayAttempts/);
  assert.match(source, /Refresh payment status/);
  assert.match(source, /razorpay\/reconcile/);
  assert.match(source, /Do not start another payment/);
  assert.match(source, /Do not retry; contact FixNear support/);
});
