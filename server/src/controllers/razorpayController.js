const crypto = require('node:crypto');
const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const RazorpayWebhookEvent = require('../models/RazorpayWebhookEvent');
const { validateRazorpayConfig } = require('../config/razorpayConfig');
const { razorpayRequest, verifyHmac } = require('../services/razorpayService');
const { createAndEmitBookingNotification } = require('../services/bookingNotificationService');
const { createEarningForPaidPayment } = require('../services/providerEarningService');
const { createInvoiceForPaidPayment } = require('./invoiceController');

const sameId = (a, b) => String(a) === String(b);
const isObjectId = (v) => mongoose.Types.ObjectId.isValid(v);
const gatewayRequest = (req, path, options) => req.app.get('razorpayRequest')?.(path, options) || razorpayRequest(path, options);
const attemptSelect = '+razorpayOrderId +razorpayPaymentId +razorpaySignatureVerifiedAt +razorpayCapturedAt +razorpayOrderCreatedAt +razorpayOrderLockToken +razorpayOrderLockUntil +currentRazorpayAttemptId';
const paymentWithAttempts = (id) => Payment.findById(id).select(attemptSelect);
const latestAttempt = (payment) => payment.razorpayAttempts?.[payment.razorpayAttempts.length - 1] || null;
const ensureLegacyAttempt = async (payment) => {
  if (!payment || payment.razorpayAttempts?.length || !payment.razorpayOrderId) return payment;
  const now = payment.razorpayCapturedAt || payment.updatedAt || new Date();
  const status = payment.paymentStatus === 'paid' ? 'captured' : payment.paymentStatus === 'failed' ? 'failed' : 'pending';
  const attempt = {
    _id: new mongoose.Types.ObjectId(), amount: payment.amount, currency: payment.currency || 'INR',
    razorpayOrderId: payment.razorpayOrderId, razorpayPaymentId: payment.razorpayPaymentId || '',
    status, createdAt: payment.razorpayOrderCreatedAt || payment.createdAt || now, updatedAt: now,
    failedAt: status === 'failed' ? now : null, capturedAt: status === 'captured' ? payment.razorpayCapturedAt || now : null,
    signatureVerifiedAt: payment.razorpaySignatureVerifiedAt || null
  };
  await Payment.updateOne({ _id: payment._id, $or: [{ razorpayAttempts: { $size: 0 } }, { razorpayAttempts: { $exists: false } }] }, { $push: { razorpayAttempts: attempt }, $set: { currentRazorpayAttemptId: attempt._id } });
  return paymentWithAttempts(payment._id);
};
const markAttemptAuthorized = async (payment, attempt, paymentId) => Payment.updateOne({
  _id: payment._id, paymentMethod: 'razorpay',
  razorpayAttempts: { $elemMatch: { _id: attempt._id, razorpayOrderId: attempt.razorpayOrderId, status: { $nin: ['captured', 'failed'] } } }
}, { $set: {
  'razorpayAttempts.$.status': 'authorized', 'razorpayAttempts.$.razorpayPaymentId': paymentId,
  'razorpayAttempts.$.authorizedAt': new Date(), 'razorpayAttempts.$.updatedAt': new Date()
} });
const markAttemptFailed = async (payment, attempt, paymentId) => {
  const failedAt = new Date();
  await Payment.updateOne({
    _id: payment._id, paymentMethod: 'razorpay',
    razorpayAttempts: { $elemMatch: { _id: attempt._id, razorpayOrderId: attempt.razorpayOrderId, status: { $nin: ['captured', 'failed'] } } }
  }, { $set: {
    'razorpayAttempts.$.status': 'failed', 'razorpayAttempts.$.razorpayPaymentId': paymentId,
    'razorpayAttempts.$.failedAt': failedAt, 'razorpayAttempts.$.updatedAt': failedAt
  } });
  await Payment.updateOne({ _id: payment._id, paymentMethod: 'razorpay', paymentStatus: 'pending', currentRazorpayAttemptId: attempt._id }, { $set: { paymentStatus: 'failed', 'verification.note': 'Razorpay reported that the payment attempt failed.' } });
};
const responseForOrder = (payment, attempt, config, message = 'Razorpay order created.') => ({
  success: true, message,
  data: { paymentId: String(payment._id), attemptId: String(attempt._id), orderId: attempt.razorpayOrderId, amount: attempt.amount, currency: attempt.currency, keyId: config.keyId }
});
const sendPaidNotifications = async (req, payment) => Promise.all([
  createAndEmitBookingNotification({ recipientId: payment.customerId, bookingId: payment.bookingId, type: 'payment_received', title: 'Razorpay payment confirmed', message: 'Your Razorpay test-mode payment was verified.', dedupeKey: `payment:${payment._id}:razorpay-paid-customer`, io: req?.app?.get('io') }),
  createAndEmitBookingNotification({ recipientId: payment.providerId, bookingId: payment.bookingId, type: 'payment_received', title: 'Booking payment received', message: 'The booking payment was verified through Razorpay.', dedupeKey: `payment:${payment._id}:razorpay-paid-provider`, io: req?.app?.get('io') })
]);
const ensurePaidSideEffects = async (req, payment) => Promise.allSettled([
  sendPaidNotifications(req, payment),
  createEarningForPaidPayment(payment._id),
  createInvoiceForPaidPayment(payment._id)
]);

const createOrder = async (req, res, next) => {
  try {
    const config = validateRazorpayConfig();
    if (!config.configured) return res.status(503).json({ success: false, message: 'Razorpay test mode is not configured. Cash and configured UPI remain available.' });
    const bookingId = req.params.bookingId;
    if (!isObjectId(bookingId)) return res.status(400).json({ success: false, message: 'Invalid booking ID.' });
    const booking = await Booking.findById(bookingId).select('customer provider status acceptedPrice priceProposals').lean();
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (req.user.role !== 'customer' || !sameId(booking.customer, req.user._id)) return res.status(403).json({ success: false, message: 'Only the booking customer can create a Razorpay order.' });
    if (booking.status !== 'completed') return res.status(409).json({ success: false, message: 'Razorpay payment is available after the booking is completed.' });
    const amount = booking.acceptedPrice?.amountPaise;
    if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(409).json({ success: false, message: 'A customer-approved final price is required.' });
    const acceptedProposal = (booking.priceProposals || []).find((item) => item.version === booking.acceptedPrice.proposalVersion && item.customerResponse === 'accepted' && item.totalPaise === amount && sameId(item.submittedBy, booking.provider));
    if (!acceptedProposal || !sameId(booking.acceptedPrice.customerId, booking.customer)) return res.status(409).json({ success: false, message: 'The accepted final price could not be verified.' });

    let payment = await Payment.findOne({ bookingId }).select(attemptSelect);
    if (payment && (payment.paymentMethod !== 'razorpay' || payment.amountBasis !== 'accepted_final_price' || payment.amount !== amount)) {
      return res.status(409).json({ success: false, message: 'A different payment method or historical payment already exists for this booking.' });
    }
    if (!payment) {
      try {
        payment = await Payment.findOneAndUpdate({ bookingId }, { $setOnInsert: { bookingId, customerId: booking.customer, providerId: booking.provider, amount, amountBasis: 'accepted_final_price', currency: 'INR', paymentMethod: 'razorpay', paymentStatus: 'pending', razorpayAttempts: [] } }, { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }).select(attemptSelect);
      } catch (error) {
        if (error.code !== 11000) throw error;
        payment = await Payment.findOne({ bookingId }).select(attemptSelect);
      }
      if (!payment || payment.paymentMethod !== 'razorpay' || payment.amount !== amount || payment.amountBasis !== 'accepted_final_price') return res.status(409).json({ success: false, message: 'A different payment method is already selected for this booking.' });
    }
    payment = await ensureLegacyAttempt(payment);
    if (payment.paymentStatus === 'paid' || payment.paymentStatus === 'refunded') return res.status(409).json({ success: false, message: 'This payment is no longer awaiting checkout.' });
    const previous = latestAttempt(payment);
    if (payment.paymentStatus === 'pending' && previous) {
      if (previous.status === 'pending' && previous.razorpayOrderId) return res.json(responseForOrder(payment, previous, config, 'Existing Razorpay order retained.'));
      return res.status(409).json({ success: false, message: 'The previous Razorpay attempt is still being created or has an unresolved status. Retry after its final status is confirmed.' });
    }
    if (payment.paymentStatus === 'failed' && (!previous || payment.razorpayAttempts.some((item) => item.status !== 'failed'))) return res.status(409).json({ success: false, message: 'Every previous Razorpay attempt must be confirmed failed before another payment can be started.' });
    if (!['pending', 'failed'].includes(payment.paymentStatus)) return res.status(409).json({ success: false, message: 'This payment is not eligible for Razorpay checkout.' });

    const attemptId = new mongoose.Types.ObjectId();
    const attempt = { _id: attemptId, amount, currency: 'INR', status: 'creating', razorpayOrderId: '', razorpayPaymentId: '', createdAt: new Date(), updatedAt: new Date() };
    const reservationFilter = {
      _id: payment._id,
      paymentStatus: payment.paymentStatus,
      currentRazorpayAttemptId: payment.currentRazorpayAttemptId || null
    };
    if (payment.razorpayAttempts?.length) reservationFilter.razorpayAttempts = { $size: payment.razorpayAttempts.length };
    else reservationFilter.$and = [{ $or: [{ razorpayAttempts: { $size: 0 } }, { razorpayAttempts: { $exists: false } }] }];
    const reservationUpdate = {
      $push: { razorpayAttempts: attempt },
      $set: { paymentStatus: 'pending', currentRazorpayAttemptId: attemptId, razorpayOrderLockToken: String(attemptId), razorpayOrderLockUntil: new Date(Date.now() + 30000), 'verification.note': '' },
      $unset: { razorpayOrderId: 1, razorpayPaymentId: 1, razorpaySignatureVerifiedAt: 1, razorpayCapturedAt: 1, razorpayOrderCreatedAt: 1 }
    };
    const reservation = await Payment.findOneAndUpdate(reservationFilter, reservationUpdate, { new: true, runValidators: true }).select(attemptSelect);
    if (!reservation) {
      payment = await paymentWithAttempts(payment._id);
      const current = latestAttempt(payment);
      if (payment?.paymentStatus === 'pending' && current?.status === 'pending' && current.razorpayOrderId) return res.json(responseForOrder(payment, current, config, 'Existing Razorpay order retained.'));
      return res.status(409).json({ success: false, message: 'Another payment attempt is being created. Refresh payment status before retrying.' });
    }
    try {
      const order = await gatewayRequest(req, '/orders', { method: 'POST', body: { amount, currency: 'INR', receipt: `fn_${payment._id}_${attemptId}`, notes: { paymentId: String(payment._id), attemptId: String(attemptId), bookingId: String(booking._id) } } });
      if (!order?.id || order.amount !== amount || order.currency !== 'INR') throw new Error('Razorpay returned an invalid order response.');
      const saved = await Payment.findOneAndUpdate({ _id: payment._id, currentRazorpayAttemptId: attemptId, razorpayOrderLockToken: String(attemptId), 'razorpayAttempts._id': attemptId, 'razorpayAttempts.status': 'creating' }, { $set: { 'razorpayAttempts.$.razorpayOrderId': order.id, 'razorpayAttempts.$.status': 'pending', 'razorpayAttempts.$.updatedAt': new Date(), razorpayOrderId: order.id, razorpayOrderLockToken: '', razorpayOrderLockUntil: null }, $currentDate: { razorpayOrderCreatedAt: true } }, { new: true }).select(attemptSelect);
      if (!saved) return res.status(409).json({ success: false, message: 'Payment changed while creating the order. Refresh before retrying.' });
      const createdAttempt = saved.razorpayAttempts.id(attemptId);
      return res.status(201).json(responseForOrder(saved, createdAttempt, config, 'Razorpay test order created.'));
    } catch (error) {
      // A network error can happen after Razorpay has accepted the order. Mark
      // this attempt unresolved instead of permitting a potentially duplicate charge.
      await Payment.updateOne({ _id: payment._id, currentRazorpayAttemptId: attemptId, 'razorpayAttempts._id': attemptId, 'razorpayAttempts.status': 'creating' }, { $set: { 'razorpayAttempts.$.status': 'unknown', 'razorpayAttempts.$.lastErrorAt': new Date(), 'razorpayAttempts.$.updatedAt': new Date(), razorpayOrderLockToken: '', razorpayOrderLockUntil: null, 'verification.note': 'Razorpay order creation could not be confirmed. Contact support before attempting another payment.' } });
      throw error;
    }
  } catch (error) { return next(error); }
};

const settleCapturedPayment = async (payment, attempt, fetched, req, signatureVerifiedAt = null) => {
  const capturedAt = new Date();
  const updated = await Payment.findOneAndUpdate({
    _id: payment._id,
    paymentMethod: 'razorpay',
    paymentStatus: { $in: ['pending', 'failed'] },
    razorpayAttempts: { $elemMatch: { _id: attempt._id, razorpayOrderId: fetched.order_id, amount: fetched.amount, currency: fetched.currency, status: { $ne: 'captured' } } }
  }, { $set: {
    paymentStatus: 'paid', currentRazorpayAttemptId: attempt._id,
    'razorpayAttempts.$.razorpayPaymentId': fetched.id, 'razorpayAttempts.$.status': 'captured',
    'razorpayAttempts.$.signatureVerifiedAt': signatureVerifiedAt || attempt.signatureVerifiedAt || capturedAt,
    'razorpayAttempts.$.capturedAt': capturedAt, 'razorpayAttempts.$.updatedAt': capturedAt,
    razorpayOrderId: fetched.order_id, razorpayPaymentId: fetched.id,
    razorpaySignatureVerifiedAt: signatureVerifiedAt || attempt.signatureVerifiedAt || capturedAt,
    razorpayCapturedAt: capturedAt, 'verification.verifiedAt': capturedAt,
    'verification.note': 'Razorpay captured payment verified server-side.'
  } }, { new: true, runValidators: true });
  if (!updated) {
    const current = await Payment.findById(payment._id).select('+razorpayPaymentId');
    if (current?.paymentStatus === 'paid' && current.razorpayPaymentId === fetched.id) {
      await ensurePaidSideEffects(req, current);
      return current;
    }
    throw Object.assign(new Error('Payment state changed or Razorpay amount/order did not match.'), { status: 409 });
  }
  await ensurePaidSideEffects(req, updated);
  return updated;
};

const verifyCheckout = async (req, res, next) => {
  try {
    const config = validateRazorpayConfig();
    if (!config.configured) return res.status(503).json({ success: false, message: 'Razorpay test mode is not configured.' });
    if (!isObjectId(req.params.paymentId)) return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
    let payment = await paymentWithAttempts(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' });
    if (req.user.role !== 'customer' || !sameId(payment.customerId, req.user._id)) return res.status(403).json({ success: false, message: 'Only the booking customer can verify this checkout.' });
    if (payment.paymentMethod !== 'razorpay') return res.status(409).json({ success: false, message: 'A valid Razorpay order is required.' });
    payment = await ensureLegacyAttempt(payment);
    const { razorpay_payment_id: paymentId, razorpay_order_id: orderId, razorpay_signature: signature } = req.body || {};
    const attempt = payment.razorpayAttempts.find((item) => item.razorpayOrderId === orderId);
    if (!attempt || typeof paymentId !== 'string' || !/^pay_[A-Za-z0-9_]+$/.test(paymentId) || !verifyHmac(`${attempt.razorpayOrderId}|${paymentId}`, config.keySecret, signature)) return res.status(400).json({ success: false, message: 'Razorpay checkout signature or order is invalid.' });
    const fetched = await gatewayRequest(req, `/payments/${encodeURIComponent(paymentId)}`);
    if (fetched.id !== paymentId || fetched.order_id !== attempt.razorpayOrderId || fetched.amount !== attempt.amount || fetched.amount !== payment.amount || fetched.currency !== attempt.currency || fetched.currency !== 'INR') return res.status(409).json({ success: false, message: 'Razorpay payment details do not match this booking.' });
    if (fetched.status === 'authorized') {
      await markAttemptAuthorized(payment, attempt, fetched.id);
      return res.status(409).json({ success: false, message: 'Razorpay authorized this payment but has not captured it yet. The booking remains unpaid while capture is reconciled.' });
    }
    if (fetched.status === 'failed') {
      await markAttemptFailed(payment, attempt, fetched.id);
      return res.status(409).json({ success: false, message: 'Razorpay confirmed that this attempt failed. You can start a new payment attempt.' });
    }
    if (fetched.status !== 'captured') return res.status(409).json({ success: false, message: 'Razorpay has not captured this payment yet. The booking remains unpaid.' });
    const settled = await settleCapturedPayment(payment, attempt, fetched, req, new Date());
    return res.json({ success: true, message: 'Razorpay payment verified.', data: { payment: { _id: String(settled._id), paymentStatus: settled.paymentStatus, paymentMethod: settled.paymentMethod, amount: settled.amount, currency: settled.currency } } });
  } catch (error) { return next(error); }
};

const reconcilePayment = async (req, res, next) => {
  try {
    if (!validateRazorpayConfig().configured) return res.status(503).json({ success: false, message: 'Razorpay test mode is not configured.' });
    if (!isObjectId(req.params.paymentId)) return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
    let payment = await paymentWithAttempts(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' });
    if (req.user.role !== 'customer' || !sameId(payment.customerId, req.user._id)) return res.status(403).json({ success: false, message: 'Only the booking customer can reconcile this payment.' });
    if (payment.paymentMethod !== 'razorpay') return res.status(409).json({ success: false, message: 'This is not a Razorpay payment.' });
    payment = await ensureLegacyAttempt(payment);
    if (payment.paymentStatus === 'paid') {
      await ensurePaidSideEffects(req, payment);
      return res.json({ success: true, message: 'Payment is already confirmed.', data: { paymentStatus: 'paid', attempts: payment.razorpayAttempts.map((item) => ({ id: String(item._id), status: item.status, updatedAt: item.updatedAt })) } });
    }

    const unresolvedAttempts = payment.razorpayAttempts.filter((item) => !['failed', 'captured'].includes(item.status));
    for (const attempt of unresolvedAttempts) {
      if (!attempt.razorpayOrderId) return res.status(409).json({ success: false, message: 'This order has an unknown creation outcome and cannot be safely retried. Contact FixNear support for gateway reconciliation.' });
      const orderPayments = await gatewayRequest(req, `/orders/${encodeURIComponent(attempt.razorpayOrderId)}/payments`);
      const items = Array.isArray(orderPayments?.items) ? orderPayments.items.filter((item) => item.order_id === attempt.razorpayOrderId && item.amount === attempt.amount && item.currency === attempt.currency) : [];
      const captured = items.find((item) => item.status === 'captured');
      if (captured) {
        await settleCapturedPayment(payment, attempt, captured, req);
        payment = await paymentWithAttempts(payment._id);
        break;
      }
      const authorized = items.find((item) => item.status === 'authorized');
      if (authorized) await markAttemptAuthorized(payment, attempt, authorized.id);
      else if (items.length > 0 && items.every((item) => item.status === 'failed')) await markAttemptFailed(payment, attempt, items[items.length - 1].id);
    }

    payment = await paymentWithAttempts(payment._id);
    const unresolved = payment.razorpayAttempts.some((item) => !['failed', 'captured'].includes(item.status));
    return res.json({ success: true, message: unresolved ? 'Payment status is still being reconciled; no new charge was started.' : 'Payment attempts reconciled.', data: {
      paymentStatus: payment.paymentStatus,
      attempts: payment.razorpayAttempts.map((item) => ({ id: String(item._id), amount: item.amount, currency: item.currency, status: item.status, createdAt: item.createdAt, updatedAt: item.updatedAt, failedAt: item.failedAt || null, authorizedAt: item.authorizedAt || null, capturedAt: item.capturedAt || null }))
    } });
  } catch (error) { return next(error); }
};

const webhook = async (req, res, next) => {
  let eventDoc;
  try {
    const config = validateRazorpayConfig();
    if (!config.configured) return res.status(503).json({ success: false, message: 'Razorpay webhook is not configured.' });
    const rawBody = req.rawBody;
    const signature = req.get('x-razorpay-signature');
    const eventId = req.get('x-razorpay-event-id');
    if (!Buffer.isBuffer(rawBody) || !eventId || eventId.length > 200 || !verifyHmac(rawBody, config.webhookSecret, signature)) return res.status(401).json({ success: false, message: 'Invalid Razorpay webhook signature.' });
    const body = JSON.parse(rawBody.toString('utf8'));
    const payloadHash = crypto.createHash('sha256').update(rawBody).digest('hex');
    try {
      eventDoc = await RazorpayWebhookEvent.create({ eventId, eventType: String(body.event || 'unknown'), payloadHash, status: 'processing' });
    } catch (error) {
      if (error.code !== 11000) throw error;
      eventDoc = await RazorpayWebhookEvent.findOne({ eventId });
      if (eventDoc.payloadHash !== payloadHash) return res.status(409).json({ success: false, message: 'Webhook event ID was reused with a different payload.' });
      if (['processed', 'ignored'].includes(eventDoc.status)) return res.status(200).json({ success: true, duplicate: true });
      if (eventDoc.status === 'processing') return res.status(409).json({ success: false, message: 'This Razorpay event is currently being processed. Retry shortly.' });
      eventDoc = await RazorpayWebhookEvent.findOneAndUpdate({ _id: eventDoc._id, status: 'failed' }, { $set: { status: 'processing' }, $inc: { attempts: 1 } }, { new: true });
      if (!eventDoc) return res.status(200).json({ success: true, duplicate: true });
    }
    const event = body.event;
    const entity = body.payload?.payment?.entity;
    if (!['payment.captured', 'payment.failed', 'payment.authorized'].includes(event) || !entity?.id || !entity?.order_id) {
      eventDoc.status = 'ignored'; eventDoc.processedAt = new Date(); await eventDoc.save();
      return res.json({ success: true, ignored: true });
    }
    let payment = await Payment.findOne({ paymentMethod: 'razorpay', $or: [{ 'razorpayAttempts.razorpayOrderId': entity.order_id }, { razorpayOrderId: entity.order_id }] }).select(attemptSelect);
    if (!payment || entity.amount !== payment.amount || entity.currency !== 'INR') {
      eventDoc.status = 'ignored'; eventDoc.processedAt = new Date(); await eventDoc.save();
      return res.json({ success: true, ignored: true });
    }
    payment = await ensureLegacyAttempt(payment);
    const attempt = payment.razorpayAttempts.find((item) => item.razorpayOrderId === entity.order_id);
    if (!attempt || entity.amount !== attempt.amount || entity.currency !== attempt.currency) {
      eventDoc.status = 'ignored'; eventDoc.processedAt = new Date(); await eventDoc.save();
      return res.json({ success: true, ignored: true });
    }
    eventDoc.paymentId = payment._id;
    if (event === 'payment.captured' && entity.status === 'captured') await settleCapturedPayment(payment, attempt, entity, req);
    else if (event === 'payment.authorized' && entity.status === 'authorized') await markAttemptAuthorized(payment, attempt, entity.id);
    else if (event === 'payment.failed' && entity.status === 'failed') await markAttemptFailed(payment, attempt, entity.id);
    eventDoc.status = 'processed'; eventDoc.processedAt = new Date(); await eventDoc.save();
    return res.json({ success: true });
  } catch (error) {
    if (eventDoc) { eventDoc.status = 'failed'; eventDoc.attempts = (eventDoc.attempts || 1) + 1; await eventDoc.save().catch(() => {}); }
    return next(error);
  }
};

module.exports = { createOrder, verifyCheckout, reconcilePayment, webhook };
