process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'payments-test-access-key-value-32chars';
process.env.JWT_SECRET = 'payments-test-jwt-secret-value-at-least-32-chars';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';
process.env.UPI_MERCHANT_VPA = 'fixnear.test@upi';
process.env.UPI_MERCHANT_NAME = 'FixNear Test Merchant';
process.env.PAYMENT_VERIFIER_USER_IDS = '';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Payment = require('../src/models/Payment');
const Notification = require('../src/models/Notification');

let mongod;
let appServer;
let passed = 0;
const check = (message, value) => { assert.ok(value, message); passed += 1; console.log(`[PASS] ${message}`); };

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_payments_test');
  const { server, startServer } = require('../server');
  appServer = server;
  await startServer();
  await Payment.init();

  const customer = await User.create({ name: 'Pay Customer', email: 'pay-customer@test.example', password: 'TestPass123!', phone: '9876509121', role: 'customer', emailVerified: true, isActive: true });
  const provider = await User.create({ name: 'Pay Provider', email: 'pay-provider@test.example', password: 'TestPass123!', phone: '9876509122', role: 'provider', hourlyRate: 123.45, emailVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Pay Outsider', email: 'pay-outsider@test.example', password: 'TestPass123!', phone: '9876509123', role: 'customer', emailVerified: true, isActive: true });
  const verifier = await User.create({ name: 'Payment Verifier', email: 'pay-verifier@test.example', password: 'TestPass123!', phone: '9876509124', role: 'customer', emailVerified: true, isActive: true });
  process.env.PAYMENT_VERIFIER_USER_IDS = String(verifier._id);

  const tokens = Object.fromEntries([customer, provider, outsider, verifier].map((user) => [user.email, jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' })]));
  const createCompletedBooking = () => Booking.create({
    customer: customer._id,
    provider: provider._id,
    serviceCategory: 'plumber',
    problemDescription: 'Repair the leaking kitchen sink pipe.',
    status: 'completed',
    hourlyRate: 123.45,
    acceptedPrice: { amountPaise: 9000, customerId: customer._id, acceptedAt: new Date(), proposalVersion: 1 },
    serviceName: 'Kitchen pipe repair',
    scheduledDate: new Date(Date.now() - 86400000),
    timeSlot: '09:00 AM - 11:00 AM',
    completedAt: new Date(),
    statusHistory: [{ status: 'pending', at: new Date(Date.now() - 86400000) }, { status: 'completed', at: new Date() }]
  });
  const request = async (path, { method = 'GET', token, body } = {}) => {
    const response = await fetch(`http://127.0.0.1:${appServer.address().port}${path}`, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };
  const customerToken = tokens[customer.email];
  const providerToken = tokens[provider.email];
  const outsiderToken = tokens[outsider.email];
  const verifierToken = tokens[verifier.email];

  const cashBooking = await createCompletedBooking();
  const cashSelected = await request(`/api/payments/bookings/${cashBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'cash', amount: 1, paymentStatus: 'paid' } });
  check('Cash selection creates one pending payment from accepted server price in integer paise', cashSelected.status === 200 && cashSelected.body.data.payment.paymentStatus === 'pending' && cashSelected.body.data.payment.amount === 9000 && cashSelected.body.data.payment.amountBasis === 'accepted_final_price' && Number.isSafeInteger(cashSelected.body.data.payment.amount));
  await request(`/api/payments/bookings/${cashBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'cash' } });
  check('Repeated identical selection does not create a duplicate payment record', await Payment.countDocuments({ bookingId: cashBooking._id }) === 1);
  check('Client amount/status tampering is ignored', (await Payment.findOne({ bookingId: cashBooking._id })).amount === 9000 && (await Payment.findOne({ bookingId: cashBooking._id })).paymentStatus === 'pending');
  const outsiderRead = await request(`/api/payments/bookings/${cashBooking._id}`, { token: outsiderToken });
  check('Unrelated customer cannot read a payment', outsiderRead.status === 403);
  const customerCashConfirmation = await request(`/api/payments/${cashSelected.body.data.payment._id}/cash/confirm`, { method: 'PATCH', token: customerToken, body: { confirmReceived: true } });
  check('Customer cannot confirm their own cash payment', customerCashConfirmation.status === 403);
  const outsiderCashConfirmation = await request(`/api/payments/${cashSelected.body.data.payment._id}/cash/confirm`, { method: 'PATCH', token: outsiderToken, body: { confirmReceived: true } });
  check('Unassigned customer cannot confirm cash', outsiderCashConfirmation.status === 403);
  const noExplicitCashConfirm = await request(`/api/payments/${cashSelected.body.data.payment._id}/cash/confirm`, { method: 'PATCH', token: providerToken });
  check('Cash receipt requires explicit server-validated acknowledgement', noExplicitCashConfirm.status === 400);
  const providerCashConfirmation = await request(`/api/payments/${cashSelected.body.data.payment._id}/cash/confirm`, { method: 'PATCH', token: providerToken, body: { confirmReceived: true } });
  check('Assigned provider can explicitly confirm cash receipt', providerCashConfirmation.status === 200 && providerCashConfirmation.body.data.payment.paymentStatus === 'paid' && providerCashConfirmation.body.data.payment.verification.confirmedAt);
  const duplicateCashConfirmation = await request(`/api/payments/${cashSelected.body.data.payment._id}/cash/confirm`, { method: 'PATCH', token: providerToken, body: { confirmReceived: true } });
  check('Cash confirmation cannot be applied twice', duplicateCashConfirmation.status === 409);
  check('Cash confirmation notification is persisted for customer', Boolean(await Notification.findOne({ bookingId: cashBooking._id, type: 'payment_received', recipientId: customer._id })));

  const upiBooking = await createCompletedBooking();
  const upiSelected = await request(`/api/payments/bookings/${upiBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'upi' } });
  check('UPI selection exposes only the explicitly configured merchant details', upiSelected.status === 200 && upiSelected.body.data.merchant.vpa === process.env.UPI_MERCHANT_VPA);
  const paymentId = upiSelected.body.data.payment._id;
  const badReference = await request(`/api/payments/${paymentId}/upi/reference`, { method: 'POST', token: customerToken, body: { transactionReferenceId: 'x' } });
  check('Invalid UPI reference is rejected', badReference.status === 400);
  const submittedReference = await request(`/api/payments/${paymentId}/upi/reference`, { method: 'POST', token: customerToken, body: { transactionReferenceId: 'UPI2026REF001' } });
  const pendingPayment = await Payment.findById(paymentId).lean();
  check('UPI reference submission stays verification_pending and does not mark paid', submittedReference.status === 200 && pendingPayment.paymentStatus === 'verification_pending' && pendingPayment.transactionReferenceId === 'UPI2026REF001');
  const providerCannotVerify = await request(`/api/payments/${paymentId}/verify`, { method: 'PATCH', token: providerToken, body: { status: 'paid', note: 'Provider attempted self-verification.' } });
  check('Non-allowlisted participant cannot verify UPI payment', providerCannotVerify.status === 403);
  const verifierPaid = await request(`/api/payments/${paymentId}/verify`, { method: 'PATCH', token: verifierToken, body: { status: 'paid', note: 'Verified against trusted merchant statement.' } });
  check('Explicitly allowlisted verifier can confirm UPI payment', verifierPaid.status === 200 && verifierPaid.body.data.payment.paymentStatus === 'paid' && Boolean(verifierPaid.body.data.payment.verification.verifiedAt));
  const duplicateUpi = await request(`/api/payments/bookings/${upiBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'cash' } });
  check('A booking cannot switch methods or create a second payment', duplicateUpi.status === 409 && await Payment.countDocuments({ bookingId: upiBooking._id }) === 1);
  const upiProviderRead = await request(`/api/payments/bookings/${upiBooking._id}`, { token: providerToken });
  check('Provider can read participant payment status without seeing the customer reference or merchant VPA', upiProviderRead.status === 200 && !('transactionReferenceId' in upiProviderRead.body.data.payment) && !upiProviderRead.body.data.merchant);
  const refund = await request(`/api/payments/${paymentId}/verify`, { method: 'PATCH', token: verifierToken, body: { status: 'refunded', note: 'Merchant statement confirms reversal.' } });
  check('Trusted verifier can refund only a previously paid transaction', refund.status === 200 && refund.body.data.payment.paymentStatus === 'refunded');

  const invalidBooking = await Booking.create({ customer: customer._id, provider: provider._id, serviceCategory: 'plumber', problemDescription: 'Inspect a leaking kitchen faucet.', status: 'pending', hourlyRate: 123.45 });
  const earlyPayment = await request(`/api/payments/bookings/${invalidBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'cash' } });
  check('Payment cannot be selected for a non-completed booking', earlyPayment.status === 409 && !(await Payment.exists({ bookingId: invalidBooking._id })));
  const unauthorizedSelection = await request(`/api/payments/bookings/${upiBooking._id}/select`, { method: 'POST', token: providerToken, body: { paymentMethod: 'cash' } });
  check('Provider cannot select the customer payment method', unauthorizedSelection.status === 403);

  delete process.env.UPI_MERCHANT_VPA;
  delete process.env.UPI_MERCHANT_NAME;
  const noMerchantDetails = await request(`/api/payments/bookings/${upiBooking._id}`, { token: customerToken });
  const upiUnavailable = await request(`/api/payments/bookings/${upiBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'upi' } });
  check('UPI remains unavailable and merchant details stay absent when configuration is missing', noMerchantDetails.status === 200 && noMerchantDetails.body.data.upiConfigured === false && !noMerchantDetails.body.data.merchant && upiUnavailable.status === 503);

  const legacyBooking = await Booking.create({ customer: customer._id, provider: provider._id, serviceCategory: 'plumber', problemDescription: 'Check the historical hourly rate reference.', status: 'completed', hourlyRate: 123.45, completedAt: new Date() });
  const legacyPayment = await Payment.create({ bookingId: legacyBooking._id, customerId: customer._id, providerId: provider._id, amount: 12345, currency: 'INR', paymentMethod: 'cash', paymentStatus: 'pending' });
  const legacyRead = await request(`/api/payments/bookings/${legacyBooking._id}`, { token: customerToken });
  const legacyRetry = await request(`/api/payments/bookings/${legacyBooking._id}/select`, { method: 'POST', token: customerToken, body: { paymentMethod: 'cash' } });
  const legacyStored = await Payment.findById(legacyPayment._id).lean();
  check('Historical Phase 5.1 amount and missing basis remain unchanged and are explicitly identified as legacy', legacyRead.body.data.amount === 12345 && legacyRead.body.data.amountBasis === 'legacy_hourly_rate_reference' && legacyRetry.body.data.payment.amountBasis === 'legacy_hourly_rate_reference' && legacyStored.amount === 12345 && legacyStored.amountBasis === undefined);

  console.log(`Payment API checks: ${passed} passed.`);
};

run().catch((error) => { console.error('Payment tests failed:', error.message); process.exitCode = 1; }).finally(async () => {
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
