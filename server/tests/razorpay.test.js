process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'razorpay-test-access-key-value-over-32';
process.env.JWT_SECRET = 'razorpay-test-jwt-secret-value-at-least-32-characters';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';
process.env.UPI_MERCHANT_VPA = 'fixnear.test@upi';
process.env.UPI_MERCHANT_NAME = 'FixNear Test Merchant';
process.env.PAYMENT_VERIFIER_USER_IDS = '';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Payment = require('../src/models/Payment');
const Invoice = require('../src/models/Invoice');
const ProviderEarning = require('../src/models/ProviderEarning');

let mongod;
let appServer;
let passed = 0;
const check = (label, condition) => { assert.ok(condition, label); passed += 1; console.log(`[PASS] ${label}`); };

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_razorpay_test');
  const { server, startServer, app } = require('../server');
  appServer = server;
  await startServer();
  const customer = await User.create({ name: 'Gateway Customer', email: 'gateway-customer@test.example', password: 'TestPass123!', phone: '9876511101', role: 'customer', emailVerified: true, isActive: true });
  const provider = await User.create({ name: 'Gateway Provider', email: 'gateway-provider@test.example', password: 'TestPass123!', phone: '9876511102', role: 'provider', emailVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Gateway Outsider', email: 'gateway-outsider@test.example', password: 'TestPass123!', phone: '9876511103', role: 'customer', emailVerified: true, isActive: true });
  const token = (user) => jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const req = async (url, { method = 'GET', who, body, raw } = {}) => {
    const response = await fetch(`http://127.0.0.1:${appServer.address().port}${url}`, {
      method,
      headers: { ...(who ? { Authorization: `Bearer ${token(who)}` } : {}), ...(body || raw ? { 'Content-Type': 'application/json' } : {}), ...(raw?.headers || {}) },
      ...(body ? { body: JSON.stringify(body) } : raw ? { body: raw.body } : {})
    });
    const contentType = response.headers.get('content-type') || '';
    return { status: response.status, body: contentType.includes('json') ? await response.json() : await response.text() };
  };
  const createBooking = () => Booking.create({
    customer: customer._id, provider: provider._id, serviceCategory: 'plumber', problemDescription: 'Repair a leaking sink pipe at the service address.', status: 'completed', hourlyRate: 120,
    acceptedPrice: { amountPaise: 12500, customerId: customer._id, acceptedAt: new Date(), proposalVersion: 1 },
    priceProposals: [{ version: 1, laborPaise: 9000, materialPaise: 3500, additionalPaise: 0, discountPaise: 0, totalPaise: 12500, submittedBy: provider._id, submittedAt: new Date(), customerResponse: 'accepted', respondedAt: new Date() }],
    serviceName: 'Sink repair', completedAt: new Date()
  });

  process.env.RAZORPAY_MODE = 'test';
  process.env.RAZORPAY_KEY_ID = 'rzp_test_fixnear';
  process.env.RAZORPAY_KEY_SECRET = 'unit-test-secret';
  process.env.RAZORPAY_WEBHOOK_SECRET = 'unit-test-webhook-secret';
  let orderSequence = 0;
  const orderCalls = [];
  const gatewayPayments = new Map();
  const gatewayOrderPayments = new Map();
  let pauseNextOrder = false;
  let orderPaused;
  let releaseOrder;
  app.set('razorpayRequest', async (path, options = {}) => {
    if (path === '/orders') {
      const requestBody = options.body;
      orderCalls.push(requestBody);
      orderSequence += 1;
      if (pauseNextOrder) {
        pauseNextOrder = false;
        orderPaused?.();
        await new Promise((resolve) => { releaseOrder = resolve; });
      }
      return { id: `order_test_${orderSequence}`, amount: requestBody.amount, currency: requestBody.currency, status: 'created' };
    }
    if (path.startsWith('/payments/')) return gatewayPayments.get(decodeURIComponent(path.slice('/payments/'.length)));
    if (path.includes('/payments')) return gatewayOrderPayments.get(path) || { items: [] };
    throw new Error('Unexpected gateway request in test.');
  });
  const sendWebhook = async (event, eventId, entity) => {
    const webhookBody = JSON.stringify({ event, payload: { payment: { entity } } });
    const signature = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(webhookBody).digest('hex');
    return req('/api/payments/razorpay/webhook', { method: 'POST', raw: { body: webhookBody, headers: { 'x-razorpay-signature': signature, 'x-razorpay-event-id': eventId } } });
  };
  try {
    const booking = await createBooking();
    const unauthorized = await req(`/api/payments/bookings/${booking._id}/razorpay/order`, { method: 'POST', who: outsider });
    check('Only booking customer can create a Razorpay order', unauthorized.status === 403);
    const orderResult = await req(`/api/payments/bookings/${booking._id}/razorpay/order`, { method: 'POST', who: customer, body: { amount: 1, currency: 'USD' } });
    check('Order amount is the accepted server-side paise amount; response exposes only public key ID', orderResult.status === 201 && orderResult.body.data.amount === 12500 && orderResult.body.data.currency === 'INR' && orderResult.body.data.keyId === process.env.RAZORPAY_KEY_ID && !JSON.stringify(orderResult.body).includes(process.env.RAZORPAY_KEY_SECRET));
    check('Razorpay order uses correct amount, INR and an attempt-specific receipt', orderCalls.length === 1 && orderCalls[0].amount === 12500 && orderCalls[0].currency === 'INR' && orderCalls[0].receipt.startsWith(`fn_${orderResult.body.data.paymentId}_`) && orderResult.body.data.attemptId);
    const duplicateOrder = await req(`/api/payments/bookings/${booking._id}/razorpay/order`, { method: 'POST', who: customer });
    check('Repeated order creation reuses the existing Razorpay order', duplicateOrder.status === 200 && duplicateOrder.body.data.orderId === orderResult.body.data.orderId && orderCalls.length === 1);
    const paymentId = orderResult.body.data.paymentId;
    const unauthorizedReconcile = await req(`/api/payments/${paymentId}/razorpay/reconcile`, { method: 'POST', who: outsider });
    check('Only the booking customer can reconcile a Razorpay payment', unauthorizedReconcile.status === 403);
    gatewayPayments.set('pay_test_1', { id: 'pay_test_1', order_id: 'order_test_1', amount: 12500, currency: 'INR', status: 'captured' });
    const badSignature = await req(`/api/payments/${paymentId}/razorpay/verify`, { method: 'POST', who: customer, body: { razorpay_order_id: 'order_test_1', razorpay_payment_id: 'pay_test_1', razorpay_signature: '0'.repeat(64) } });
    check('Invalid checkout signature is rejected without marking payment paid', badSignature.status === 400 && (await Payment.findById(paymentId)).paymentStatus === 'pending');
    const signature = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update('order_test_1|pay_test_1').digest('hex');
    const verified = await req(`/api/payments/${paymentId}/razorpay/verify`, { method: 'POST', who: customer, body: { razorpay_order_id: 'order_test_1', razorpay_payment_id: 'pay_test_1', razorpay_signature: signature } });
    if (verified.status !== 200 || !(await Invoice.exists({ paymentId })) || !(await ProviderEarning.exists({ paymentId }))) console.log('Razorpay verify diagnostic:', { status: verified.status, message: verified.body.message, paymentStatus: (await Payment.findById(paymentId)).paymentStatus, invoice: Boolean(await Invoice.exists({ paymentId })), earning: Boolean(await ProviderEarning.exists({ paymentId })) });
    check('Verified captured checkout marks payment paid and creates invoice and provider earning', verified.status === 200 && verified.body.data.payment.paymentStatus === 'paid' && await Invoice.exists({ paymentId }) && await ProviderEarning.exists({ paymentId }));
    const repeatVerify = await req(`/api/payments/${paymentId}/razorpay/verify`, { method: 'POST', who: customer, body: { razorpay_order_id: 'order_test_1', razorpay_payment_id: 'pay_test_1', razorpay_signature: signature } });
    check('Repeated verified callback does not duplicate invoice or earning', repeatVerify.status === 200 && await Invoice.countDocuments({ paymentId }) === 1 && await ProviderEarning.countDocuments({ paymentId }) === 1);
    const captureWebhookAfterCheckout = await sendWebhook('payment.captured', 'evt-checkout-first-capture', { id: 'pay_test_1', order_id: 'order_test_1', amount: 12500, currency: 'INR', status: 'captured' });
    check('Checkout-before-webhook ordering remains paid and creates one invoice', captureWebhookAfterCheckout.status === 200 && (await Payment.findById(paymentId)).paymentStatus === 'paid' && await Invoice.countDocuments({ paymentId }) === 1);

    const retryBooking = await createBooking();
    const firstAttemptResponse = await req(`/api/payments/bookings/${retryBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    const retryPaymentId = firstAttemptResponse.body.data.paymentId;
    const failedAttemptId = firstAttemptResponse.body.data.attemptId;
    check('First Razorpay attempt is persisted with a unique internal ID', firstAttemptResponse.status === 201 && failedAttemptId && (await Payment.findById(retryPaymentId)).razorpayAttempts.length === 1);
    const firstFailedEvent = await sendWebhook('payment.failed', 'evt-retry-failed-1', { id: 'pay_retry_failed_1', order_id: firstAttemptResponse.body.data.orderId, amount: 12500, currency: 'INR', status: 'failed' });
    let retryPayment = await Payment.findById(retryPaymentId);
    check('Signed failure webhook marks the attempt terminal without deleting it', firstFailedEvent.status === 200 && retryPayment.paymentStatus === 'failed' && retryPayment.razorpayAttempts[0].status === 'failed');

    const retryOrder = await req(`/api/payments/bookings/${retryBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    retryPayment = await Payment.findById(retryPaymentId);
    check('Customer can create a new order after a confirmed failed attempt', retryOrder.status === 201 && retryOrder.body.data.orderId !== firstAttemptResponse.body.data.orderId && retryPayment.paymentStatus === 'pending' && retryPayment.razorpayAttempts.length === 2 && retryPayment.razorpayAttempts[0].status === 'failed' && String(retryPayment.razorpayAttempts[1]._id) !== failedAttemptId);
    const retryOrderCount = orderCalls.length;
    const duplicateRetry = await req(`/api/payments/bookings/${retryBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    check('Duplicate retry request reuses the active order instead of creating a second one', duplicateRetry.status === 200 && duplicateRetry.body.data.orderId === retryOrder.body.data.orderId && orderCalls.length === retryOrderCount);
    await sendWebhook('payment.authorized', 'evt-retry-authorized', { id: 'pay_retry_2', order_id: retryOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'authorized' });
    const unresolvedRetry = await req(`/api/payments/bookings/${retryBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    check('Authorized payment remains unpaid and cannot create another order', unresolvedRetry.status === 409 && orderCalls.length === retryOrderCount && (await Payment.findById(retryPaymentId)).paymentStatus === 'pending' && (await Payment.findById(retryPaymentId)).razorpayAttempts[1].status === 'authorized');
    const retrySignature = crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${retryOrder.body.data.orderId}|pay_retry_2`).digest('hex');
    gatewayPayments.set('pay_retry_2', { id: 'pay_retry_2', order_id: retryOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'authorized' });
    const delayedVerification = await req(`/api/payments/${retryPaymentId}/razorpay/verify`, { method: 'POST', who: customer, body: { razorpay_order_id: retryOrder.body.data.orderId, razorpay_payment_id: 'pay_retry_2', razorpay_signature: retrySignature } });
    check('Delayed verification leaves an authorized payment unpaid', delayedVerification.status === 409 && (await Payment.findById(retryPaymentId)).paymentStatus === 'pending');
    gatewayOrderPayments.set(`/orders/${retryOrder.body.data.orderId}/payments`, { items: [{ id: 'pay_retry_2', order_id: retryOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'authorized' }] });
    const stillAuthorized = await req(`/api/payments/${retryPaymentId}/razorpay/reconcile`, { method: 'POST', who: customer });
    check('Reconciliation preserves an authorized state without creating another order', stillAuthorized.status === 200 && stillAuthorized.body.data.paymentStatus === 'pending' && stillAuthorized.body.data.attempts[1].status === 'authorized' && orderCalls.length === retryOrderCount);
    gatewayOrderPayments.set(`/orders/${retryOrder.body.data.orderId}/payments`, { items: [{ id: 'pay_retry_2', order_id: retryOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'captured' }] });
    const successfulRetry = await req(`/api/payments/${retryPaymentId}/razorpay/reconcile`, { method: 'POST', who: customer });
    check('Delayed captured state reconciles and pays the original booking payment', successfulRetry.status === 200 && successfulRetry.body.data.paymentStatus === 'paid' && (await Payment.findById(retryPaymentId)).paymentStatus === 'paid');
    const retryCapturedEvent = await sendWebhook('payment.captured', 'evt-retry-captured', { id: 'pay_retry_2', order_id: retryOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'captured' });
    const retryCapturedDuplicate = await sendWebhook('payment.captured', 'evt-retry-captured', { id: 'pay_retry_2', order_id: retryOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'captured' });
    const staleFailure = await sendWebhook('payment.failed', 'evt-retry-late-failed', { id: 'pay_retry_failed_1', order_id: firstAttemptResponse.body.data.orderId, amount: 12500, currency: 'INR', status: 'failed' });
    check('Duplicate capture webhook and late failed attempt cannot regress paid status or duplicate invoice', retryCapturedEvent.status === 200 && retryCapturedDuplicate.status === 200 && retryCapturedDuplicate.body.duplicate === true && staleFailure.status === 200 && (await Payment.findById(retryPaymentId)).paymentStatus === 'paid' && await Invoice.countDocuments({ paymentId: retryPaymentId }) === 1);

    const legacyBooking = await createBooking();
    const legacyPayment = await Payment.create({ bookingId: legacyBooking._id, customerId: customer._id, providerId: provider._id, amount: 12500, amountBasis: 'accepted_final_price', currency: 'INR', paymentMethod: 'razorpay', paymentStatus: 'failed', razorpayOrderId: 'order_legacy_failed', razorpayPaymentId: 'pay_legacy_failed' });
    await Payment.updateOne({ _id: legacyPayment._id }, { $unset: { razorpayAttempts: 1 } });
    const legacyRetry = await req(`/api/payments/bookings/${legacyBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    const migratedLegacyPayment = await Payment.findById(legacyPayment._id);
    check('Legacy failed payment is preserved in attempt history before retry', legacyRetry.status === 201 && migratedLegacyPayment.razorpayAttempts.length === 2 && migratedLegacyPayment.razorpayAttempts[0].razorpayOrderId === 'order_legacy_failed' && migratedLegacyPayment.razorpayAttempts[0].status === 'failed');

    const delayedFailureBooking = await createBooking();
    const delayedFailureOrder = await req(`/api/payments/bookings/${delayedFailureBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    gatewayOrderPayments.set(`/orders/${delayedFailureOrder.body.data.orderId}/payments`, { items: [{ id: 'pay_delayed_failed', order_id: delayedFailureOrder.body.data.orderId, amount: 12500, currency: 'INR', status: 'failed' }] });
    const reconciledFailure = await req(`/api/payments/${delayedFailureOrder.body.data.paymentId}/razorpay/reconcile`, { method: 'POST', who: customer });
    const retryAfterReconciledFailure = await req(`/api/payments/bookings/${delayedFailureBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    check('Delayed gateway failure is reconciled before a new attempt is allowed', reconciledFailure.status === 200 && reconciledFailure.body.data.paymentStatus === 'failed' && reconciledFailure.body.data.attempts[0].status === 'failed' && retryAfterReconciledFailure.status === 201);

    const concurrentBooking = await createBooking();
    const concurrentFirst = await req(`/api/payments/bookings/${concurrentBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    await sendWebhook('payment.failed', 'evt-concurrent-failed', { id: 'pay_concurrent_failed', order_id: concurrentFirst.body.data.orderId, amount: 12500, currency: 'INR', status: 'failed' });
    pauseNextOrder = true;
    const orderStarted = new Promise((resolve) => { orderPaused = resolve; });
    const firstConcurrentRetryPromise = req(`/api/payments/bookings/${concurrentBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    await orderStarted;
    const secondConcurrentRetry = await req(`/api/payments/bookings/${concurrentBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    releaseOrder();
    const firstConcurrentRetry = await firstConcurrentRetryPromise;
    check('Two simultaneous retry requests reserve only one new Razorpay order', firstConcurrentRetry.status === 201 && secondConcurrentRetry.status === 409 && orderCalls.filter((call) => call.notes.bookingId === String(concurrentBooking._id)).length === 2);

    const webhookBooking = await createBooking();
    const webhookOrder = await req(`/api/payments/bookings/${webhookBooking._id}/razorpay/order`, { method: 'POST', who: customer });
    const webhookPayment = await Payment.findById(webhookOrder.body.data.paymentId);
    const webhookOrderId = webhookOrder.body.data.orderId;
    const webhookBody = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_webhook_2', order_id: webhookOrderId, amount: 12500, currency: 'INR', status: 'captured' } } } });
    const webhookSig = crypto.createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET).update(webhookBody).digest('hex');
    const badWebhook = await req('/api/payments/razorpay/webhook', { method: 'POST', raw: { body: webhookBody, headers: { 'x-razorpay-signature': '0'.repeat(64), 'x-razorpay-event-id': 'evt-invalid' } } });
    check('Webhook with invalid signature is rejected', badWebhook.status === 401);
    const goodWebhook = await req('/api/payments/razorpay/webhook', { method: 'POST', raw: { body: webhookBody, headers: { 'x-razorpay-signature': webhookSig, 'x-razorpay-event-id': 'evt-captured-1' } } });
    check('Signed raw-body captured webhook confirms only its linked payment', goodWebhook.status === 200 && (await Payment.findById(webhookPayment._id)).paymentStatus === 'paid');
    gatewayPayments.set('pay_webhook_2', { id: 'pay_webhook_2', order_id: webhookOrderId, amount: 12500, currency: 'INR', status: 'captured' });
    const checkoutAfterWebhook = await req(`/api/payments/${webhookPayment._id}/razorpay/verify`, { method: 'POST', who: customer, body: { razorpay_order_id: webhookOrderId, razorpay_payment_id: 'pay_webhook_2', razorpay_signature: crypto.createHmac('sha256', process.env.RAZORPAY_KEY_SECRET).update(`${webhookOrderId}|pay_webhook_2`).digest('hex') } });
    check('Webhook-before-Checkout verification is idempotent and remains paid', checkoutAfterWebhook.status === 200 && (await Payment.findById(webhookPayment._id)).paymentStatus === 'paid' && await Invoice.countDocuments({ paymentId: webhookPayment._id }) === 1);
    const repeatedWebhook = await req('/api/payments/razorpay/webhook', { method: 'POST', raw: { body: webhookBody, headers: { 'x-razorpay-signature': webhookSig, 'x-razorpay-event-id': 'evt-captured-1' } } });
    check('Duplicate webhook event is idempotently acknowledged', repeatedWebhook.status === 200 && repeatedWebhook.body.duplicate === true && await Invoice.countDocuments({ paymentId: webhookPayment._id }) === 1);

    const { validateRazorpayConfig } = require('../src/config/razorpayConfig');
    process.env.RAZORPAY_MODE = 'test';
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;
    delete process.env.RAZORPAY_WEBHOOK_SECRET;
    check('Missing Razorpay credentials cleanly disable gateway while Cash/manual UPI stay available', validateRazorpayConfig().configured === false);
    process.env.RAZORPAY_KEY_ID = 'rzp_test_partial';
    assert.throws(() => validateRazorpayConfig(), /together/);
    check('Partial Razorpay configuration is rejected clearly', true);
    process.env.RAZORPAY_KEY_ID = 'rzp_live_not_allowed';
    process.env.RAZORPAY_KEY_SECRET = 'unit-test-secret';
    process.env.RAZORPAY_WEBHOOK_SECRET = 'unit-test-webhook-secret';
    assert.throws(() => validateRazorpayConfig(), /test-mode key/);
    check('Live Razorpay key is rejected in test-only configuration', true);
  } finally {
    app.set('razorpayRequest', null);
  }
  console.log(`Razorpay integration checks: ${passed} passed.`);
};

run().catch((error) => { console.error('Razorpay tests failed:', error.message); process.exitCode = 1; }).finally(async () => {
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
