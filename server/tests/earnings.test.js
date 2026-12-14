process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'earnings-test-access-key-value-32chars';
process.env.JWT_SECRET = 'earnings-test-jwt-secret-value-at-least-32-chars';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';
process.env.UPI_MERCHANT_VPA = 'fixnear.test@upi';
process.env.UPI_MERCHANT_NAME = 'FixNear Test Merchant';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Payment = require('../src/models/Payment');
const ProviderEarning = require('../src/models/ProviderEarning');
const { calculateCommissionPaise, createEarningForPaidPayment } = require('../src/services/providerEarningService');
const { validateEarningsConfig } = require('../src/config/earningsConfig');

let mongod;
let appServer;
let passed = 0;
const check = (label, condition) => { assert.ok(condition, label); passed += 1; console.log(`[PASS] ${label}`); };

const run = async () => {
  check('Commission configuration rejects missing and out-of-range values at startup validation', (() => {
    assert.throws(() => validateEarningsConfig({}), /PLATFORM_COMMISSION_RATE_BPS/);
    assert.throws(() => validateEarningsConfig({ PLATFORM_COMMISSION_RATE_BPS: '10001' }), /0 to 10000/);
    return true;
  })());
  check('Commission configuration accepts explicit integer basis points', validateEarningsConfig({ PLATFORM_COMMISSION_RATE_BPS: '1000' }).commissionRateBps === 1000);
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_earnings_test');
  const { server, startServer } = require('../server');
  appServer = server;
  await startServer();
  await Promise.all([ProviderEarning.init(), Payment.init()]);

  const customer = await User.create({ name: 'Earn Customer', email: 'earn-customer@test.example', password: 'TestPass123!', role: 'customer', emailVerified: true, isActive: true });
  const provider = await User.create({ name: 'Earn Provider', email: 'earn-provider@test.example', password: 'TestPass123!', role: 'provider', emailVerified: true, isActive: true });
  const otherProvider = await User.create({ name: 'Other Provider', email: 'earn-other@test.example', password: 'TestPass123!', role: 'provider', emailVerified: true, isActive: true });
  const verifier = await User.create({ name: 'Earnings Verifier', email: 'earn-verifier@test.example', password: 'TestPass123!', role: 'customer', emailVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Earnings Outsider', email: 'earn-outsider@test.example', password: 'TestPass123!', role: 'customer', emailVerified: true, isActive: true });
  process.env.PAYMENT_VERIFIER_USER_IDS = String(verifier._id);
  const tokens = Object.fromEntries([customer, provider, otherProvider, verifier, outsider].map((user) => [user.email, jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' })]));
  const request = async (path, { method = 'GET', user = provider, body } = {}) => {
    const response = await fetch(`http://127.0.0.1:${appServer.address().port}${path}`, {
      method,
      headers: { Authorization: `Bearer ${tokens[user.email]}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {})
    });
    return { status: response.status, body: await response.json() };
  };
  const makeBooking = async ({ amount = 12501, assignedProvider = provider, proposalVersion = 1 } = {}) => {
    const now = new Date();
    return Booking.create({
      customer: customer._id, provider: assignedProvider._id,
      serviceCategory: 'plumber', problemDescription: 'Repair the leaking kitchen sink connection.',
      status: 'completed', hourlyRate: 999, serviceName: 'Kitchen sink repair', completedAt: now,
      acceptedPrice: { amountPaise: amount, customerId: customer._id, acceptedAt: now, proposalVersion },
      priceProposals: [{ version: proposalVersion, laborPaise: amount, materialPaise: 0, additionalPaise: 0, discountPaise: 0, totalPaise: amount, submittedBy: assignedProvider._id, submittedAt: now, customerResponse: 'accepted', respondedAt: now }]
    });
  };
  const paymentSelection = async (booking, paymentMethod = 'cash') => {
    const response = await request(`/api/payments/bookings/${booking._id}/select`, { method: 'POST', user: customer, body: { paymentMethod } });
    assert.equal(response.status, 200);
    return response.body.data.payment;
  };
  const cashPaymentAndConfirm = async (booking) => {
    const payment = await paymentSelection(booking, 'cash');
    const result = await request(`/api/payments/${payment._id}/cash/confirm`, { method: 'PATCH', user: provider, body: { confirmReceived: true } });
    assert.equal(result.status, 200);
    return payment._id;
  };

  check('Commission calculation uses integer paise and rounds half up', calculateCommissionPaise(1, 5000) === 1 && calculateCommissionPaise(10001, 3333) === 3333);

  const cashBooking = await makeBooking();
  const pendingPayment = await paymentSelection(cashBooking, 'cash');
  const pendingSummary = await request('/api/earnings/summary');
  check('Pending cash payment is excluded from earnings', pendingSummary.status === 200 && pendingSummary.body.data.summary.completedPaidJobsCount === 0 && !(await ProviderEarning.exists({ paymentId: pendingPayment._id })));
  const cashConfirmed = await request(`/api/payments/${pendingPayment._id}/cash/confirm`, { method: 'PATCH', user: provider, body: { confirmReceived: true } });
  const cashEarning = await ProviderEarning.findOne({ paymentId: pendingPayment._id }).lean();
  check('Assigned-provider cash confirmation creates earning from accepted final price', cashConfirmed.status === 200 && cashEarning?.grossAmountPaise === 12501 && cashEarning.paymentMethod === 'cash');
  check('Commission rate and integer-paise totals are recorded correctly', cashEarning?.commissionRateBps === 1000 && cashEarning.commissionAmountPaise === 1250 && cashEarning.netProviderAmountPaise === 11251);

  const duplicateWrites = await Promise.all([createEarningForPaidPayment(pendingPayment._id), createEarningForPaidPayment(pendingPayment._id)]);
  check('Duplicate concurrent earning creation returns one record per payment', duplicateWrites.every((item) => String(item._id) === String(cashEarning._id)) && await ProviderEarning.countDocuments({ paymentId: pendingPayment._id }) === 1);

  const cashInvoice = await request(`/api/invoices/payments/${pendingPayment._id}/generate`, { method: 'POST', user: customer });
  await request('/api/earnings/summary');
  const invoiceLinkedEarning = await ProviderEarning.findById(cashEarning._id).lean();
  check('Existing Phase 5.3 invoice is linked when it becomes available', cashInvoice.status === 201 && String(invoiceLinkedEarning.invoiceId) === cashInvoice.body.data.invoice._id);

  const upiBooking = await makeBooking();
  const upiPayment = await paymentSelection(upiBooking, 'upi');
  await request(`/api/payments/${upiPayment._id}/upi/reference`, { method: 'POST', user: customer, body: { transactionReferenceId: 'EARNINGSUPI001' } });
  check('UPI reference in verification_pending does not create earnings', !(await ProviderEarning.exists({ paymentId: upiPayment._id })));
  const verified = await request(`/api/payments/${upiPayment._id}/verify`, { method: 'PATCH', user: verifier, body: { status: 'paid', note: 'Confirmed against trusted merchant statement.' } });
  const upiEarning = await ProviderEarning.findOne({ paymentId: upiPayment._id }).lean();
  check('Trusted verifier confirmation creates UPI earnings', verified.status === 200 && upiEarning?.status === 'pending_settlement' && upiEarning.paymentMethod === 'upi');

  const legacyBooking = await makeBooking();
  const legacyPayment = await Payment.create({ bookingId: legacyBooking._id, customerId: customer._id, providerId: provider._id, amount: 99900, currency: 'INR', paymentMethod: 'cash', paymentStatus: 'paid', verification: { confirmedBy: provider._id, confirmedAt: new Date() } });
  const summary = await request('/api/earnings/summary?from=2020-01-01&to=2035-12-31');
  check('Historical hourly-rate payment is excluded from earnings', summary.status === 200 && !(await ProviderEarning.exists({ paymentId: legacyPayment._id })));
  check('Summary separates gross, commission, net, pending, settled, reversed and paid-job count', summary.body.data.summary.grossRevenuePaise === cashEarning.grossAmountPaise + upiEarning.grossAmountPaise && summary.body.data.summary.commissionTotalPaise === cashEarning.commissionAmountPaise + upiEarning.commissionAmountPaise && summary.body.data.summary.pendingSettlementPaise === cashEarning.netProviderAmountPaise + upiEarning.netProviderAmountPaise && summary.body.data.summary.completedPaidJobsCount === 2);
  check('Invalid earnings date filters are rejected', (await request('/api/earnings?from=2026-02-31')).status === 400);

  const earningsList = await request('/api/earnings?limit=1&page=1');
  check('Provider earnings history is paginated', earningsList.status === 200 && earningsList.body.data.earnings.length === 1 && earningsList.body.data.pagination.total === 2 && earningsList.body.data.pagination.pages === 2);
  const otherProviderList = await request('/api/earnings', { user: otherProvider });
  check('Provider list is isolated to the authenticated provider', otherProviderList.status === 200 && otherProviderList.body.data.earnings.length === 0);
  check('Provider cannot read another provider earning detail', (await request(`/api/earnings/${cashEarning._id}`, { user: otherProvider })).status === 404);
  check('Customer cannot access provider earnings APIs', (await request('/api/earnings/summary', { user: customer })).status === 403);

  const noAuthorization = await request(`/api/earnings/${cashEarning._id}/settle`, { method: 'PATCH', user: provider, body: { settlementReference: 'SETTLE-001', note: 'Settlement recorded by provider.' } });
  check('Settlement recording is denied to provider accounts', noAuthorization.status === 403);
  const settlementBody = { settlementReference: 'SETTLE-2026-001', note: 'Reconciled against the administrator settlement register.' };
  const settled = await request(`/api/earnings/${cashEarning._id}/settle`, { method: 'PATCH', user: verifier, body: settlementBody });
  const settlementRetry = await request(`/api/earnings/${cashEarning._id}/settle`, { method: 'PATCH', user: verifier, body: settlementBody });
  check('Authorized settlement recording is idempotent and does not claim a transfer', settled.status === 200 && settlementRetry.status === 200 && settled.body.message.includes('no bank transfer') && settlementRetry.body.data.earning.settlement.reference === settlementBody.settlementReference);

  const refunded = await request(`/api/payments/${upiPayment._id}/verify`, { method: 'PATCH', user: verifier, body: { status: 'refunded', note: 'Refund confirmed by authorized verifier.' } });
  const reversedUpi = await ProviderEarning.findOne({ paymentId: upiPayment._id }).lean();
  check('Verified refund reverses earning with an audit trail and preserves the record', refunded.status === 200 && reversedUpi.status === 'reversed' && reversedUpi.reversal.previousStatus === 'pending_settlement' && reversedUpi.reversal.reversedBy.equals(verifier._id) && await ProviderEarning.countDocuments({ paymentId: upiPayment._id }) === 1);
  const reversedCash = await request(`/api/payments/${pendingPayment._id}/verify`, { method: 'PATCH', user: verifier, body: { status: 'refunded', note: 'Refund confirmed after settlement record.' } });
  const cashReversal = await ProviderEarning.findById(cashEarning._id).lean();
  check('Refund after recorded settlement reverses rather than deleting settled earnings', reversedCash.status === 200 && cashReversal.status === 'reversed' && cashReversal.reversal.previousStatus === 'settled' && cashReversal.reversal.settlementReference === settlementBody.settlementReference);
  const finalSummary = await request('/api/earnings/summary');
  check('Refunded earnings are excluded from available totals and reported as reversed', finalSummary.body.data.summary.grossRevenuePaise === 0 && finalSummary.body.data.summary.reversedGrossPaise === cashEarning.grossAmountPaise + upiEarning.grossAmountPaise);

  console.log(`Provider earnings integration checks: ${passed} passed.`);
};

run().catch((error) => { console.error('Earnings tests failed:', error.stack || error.message); process.exitCode = 1; }).finally(async () => {
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
