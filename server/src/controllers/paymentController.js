const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const { validatePaymentConfig } = require('../config/paymentConfig');
const { createAndEmitBookingNotification } = require('../services/bookingNotificationService');
const { createEarningForPaidPayment, reverseEarningForRefund } = require('../services/providerEarningService');
const { validateRazorpayConfig } = require('../config/razorpayConfig');

const syncEarningSafely = async (operation, label) => {
  try { await operation(); }
  catch (error) {
    console.error(`[Earnings] ${label} failed; provider ledger will reconcile on its next read (${error.code || error.name || 'unknown error'}).`);
  }
};

const isId = (value) => mongoose.Types.ObjectId.isValid(value);
const sameId = (left, right) => String(left) === String(right);
const toPaymentDto = (payment, config, customerView = false) => ({
  _id: String(payment._id),
  bookingId: String(payment.bookingId),
  amount: payment.amount,
  currency: payment.currency,
  amountUnit: 'paise',
  amountBasis: payment.amountBasis || 'legacy_hourly_rate_reference',
  paymentMethod: payment.paymentMethod,
  paymentStatus: payment.paymentStatus,
  ...(payment.paymentMethod === 'razorpay' ? {
    razorpayAttempts: (payment.razorpayAttempts || []).map((attempt) => ({
      id: String(attempt._id), amount: attempt.amount, currency: attempt.currency,
      status: attempt.status, createdAt: attempt.createdAt, updatedAt: attempt.updatedAt,
      failedAt: attempt.failedAt || null, authorizedAt: attempt.authorizedAt || null, capturedAt: attempt.capturedAt || null
    }))
  } : {}),
  ...(customerView && payment.paymentMethod === 'upi' ? { transactionReferenceId: payment.transactionReferenceId } : {}),
  verification: {
    referenceSubmittedAt: payment.verification?.referenceSubmittedAt || null,
    confirmedAt: payment.verification?.confirmedAt || null,
    verifiedAt: payment.verification?.verifiedAt || null,
    note: payment.verification?.note || ''
  },
  createdAt: payment.createdAt,
  updatedAt: payment.updatedAt,
  ...(customerView ? { upiConfigured: Boolean(config.merchantVpa && config.merchantName) } : {})
});

const getParticipantBooking = async (bookingId, userId) => {
  if (!isId(bookingId)) return { error: { status: 400, message: 'Invalid booking ID.' } };
  const booking = await Booking.findById(bookingId).select('customer provider status acceptedPrice serviceName serviceCategory').lean();
  if (!booking) return { error: { status: 404, message: 'Booking not found.' } };
  if (!sameId(booking.customer, userId) && !sameId(booking.provider, userId)) return { error: { status: 403, message: 'You are not authorized to access this payment.' } };
  return { booking };
};

const notify = async ({ req, recipientId, payment, type, title, message, suffix }) => createAndEmitBookingNotification({
  recipientId,
  bookingId: payment.bookingId,
  type,
  title,
  message,
  dedupeKey: `payment:${payment._id}:${suffix}`,
  io: req.app.get('io')
});

const getPayment = async (req, res, next) => {
  try {
    const { booking, error } = await getParticipantBooking(req.params.bookingId, req.user._id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });
    const config = validatePaymentConfig();
    const payment = await Payment.findOne({ bookingId: booking._id }).lean();
    const customerView = sameId(booking.customer, req.user._id);
    const merchantDetails = customerView && config.merchantVpa && config.merchantName
      ? { upiConfigured: true, merchant: { vpa: config.merchantVpa, name: config.merchantName } }
      : { upiConfigured: false };
    const data = payment
      ? { payment: toPaymentDto(payment, config, customerView), amount: payment.amount, currency: 'INR', amountUnit: 'paise', amountBasis: payment.amountBasis || 'legacy_hourly_rate_reference', ...merchantDetails }
      : { payment: null, amount: booking.acceptedPrice?.amountPaise ?? null, currency: 'INR', amountUnit: 'paise', amountBasis: booking.acceptedPrice ? 'accepted_final_price' : null, ...merchantDetails };
    data.razorpayConfigured = validateRazorpayConfig().configured;
    return res.json({ success: true, data });
  } catch (error) { return next(error); }
};

const selectPaymentMethod = async (req, res, next) => {
  try {
    const { booking, error } = await getParticipantBooking(req.params.bookingId, req.user._id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });
    if (!sameId(booking.customer, req.user._id)) return res.status(403).json({ success: false, message: 'Only the booking customer can select a payment method.' });
    if (booking.status !== 'completed') return res.status(409).json({ success: false, message: 'Payment selection is available after the booking is completed.' });
    const method = req.body?.paymentMethod;
    if (!['cash', 'upi'].includes(method)) return res.status(400).json({ success: false, message: 'Choose cash or UPI.' });
    const config = validatePaymentConfig();
    if (method === 'upi' && (!config.merchantVpa || !config.merchantName)) return res.status(503).json({ success: false, message: 'UPI payment is not configured. Choose cash or contact FixNear support.' });
    const existingPayment = await Payment.findOne({ bookingId: booking._id });
    if (existingPayment) {
      if (existingPayment.paymentMethod !== method) return res.status(409).json({ success: false, message: 'A payment method is already selected for this booking.' });
      return res.status(200).json({ success: true, message: 'Existing payment record retained.', data: { payment: toPaymentDto(existingPayment, config, true), amount: existingPayment.amount, currency: existingPayment.currency, amountUnit: 'paise', amountBasis: existingPayment.amountBasis || 'legacy_hourly_rate_reference', ...(method === 'upi' ? { merchant: config.merchantVpa && config.merchantName ? { vpa: config.merchantVpa, name: config.merchantName } : undefined } : {}) } });
    }
    const amount = booking.acceptedPrice?.amountPaise;
    if (!Number.isSafeInteger(amount) || amount <= 0) return res.status(409).json({ success: false, message: 'The customer must approve a final price before a new payment can be created.' });

    let payment;
    try {
      payment = await Payment.findOneAndUpdate(
        { bookingId: booking._id },
        { $setOnInsert: { bookingId: booking._id, customerId: booking.customer, providerId: booking.provider, amount, amountBasis: 'accepted_final_price', currency: 'INR', paymentMethod: method, paymentStatus: 'pending' } },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      );
    } catch (dbError) {
      if (dbError.code !== 11000) throw dbError;
      payment = await Payment.findOne({ bookingId: booking._id });
    }
    if (!payment) return res.status(409).json({ success: false, message: 'A payment record already exists. Refresh and try again.' });
    if (payment.paymentMethod !== method) return res.status(409).json({ success: false, message: 'A payment method is already selected for this booking.' });
    return res.status(200).json({ success: true, message: 'Payment method saved.', data: { payment: toPaymentDto(payment, config, true), amount: payment.amount, currency: payment.currency, amountUnit: 'paise', amountBasis: payment.amountBasis || 'legacy_hourly_rate_reference', ...(method === 'upi' ? { merchant: { vpa: config.merchantVpa, name: config.merchantName } } : {}) } });
  } catch (error) { return next(error); }
};

const confirmCashReceived = async (req, res, next) => {
  try {
    if (req.body?.confirmReceived !== true) return res.status(400).json({ success: false, message: 'Explicit confirmation that cash was received is required.' });
    if (!isId(req.params.paymentId)) return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
    const payment = await Payment.findById(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' });
    if (!sameId(payment.providerId, req.user._id) || req.user.role !== 'provider') return res.status(403).json({ success: false, message: 'Only the assigned provider can confirm cash received.' });
    const booking = await Booking.findById(payment.bookingId).select('status provider');
    if (!booking || booking.status !== 'completed' || !sameId(booking.provider, req.user._id)) return res.status(409).json({ success: false, message: 'Cash can only be confirmed for the assigned provider on a completed booking.' });
    if (payment.paymentMethod !== 'cash') return res.status(409).json({ success: false, message: 'This payment was not selected as cash.' });
    const now = new Date();
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, providerId: req.user._id, paymentMethod: 'cash', paymentStatus: 'pending', 'verification.confirmedAt': null },
      { $set: { paymentStatus: 'paid', 'verification.confirmedBy': req.user._id, 'verification.confirmedAt': now, 'verification.verifiedBy': req.user._id, 'verification.verifiedAt': now, 'verification.note': 'Cash receipt explicitly confirmed by assigned provider.' } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: 'Cash receipt was already confirmed or payment state changed.' });
    await syncEarningSafely(() => createEarningForPaidPayment(updated._id), 'cash ledger creation');
    await notify({ req, recipientId: updated.customerId, payment: updated, type: 'payment_received', title: 'Cash payment confirmed', message: 'The assigned provider confirmed receipt of cash for your completed booking.', suffix: 'cash-received' });
    return res.json({ success: true, message: 'Cash receipt confirmed.', data: { payment: toPaymentDto(updated, validatePaymentConfig()) } });
  } catch (error) { return next(error); }
};

const submitUpiReference = async (req, res, next) => {
  try {
    if (!isId(req.params.paymentId)) return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
    const reference = typeof req.body?.transactionReferenceId === 'string' ? req.body.transactionReferenceId.trim() : '';
    if (!/^[A-Za-z0-9_-]{6,100}$/.test(reference)) return res.status(400).json({ success: false, message: 'Enter a valid UPI transaction/reference ID (6–100 letters, numbers, underscores or hyphens).' });
    const payment = await Payment.findById(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' });
    if (req.user.role !== 'customer' || !sameId(payment.customerId, req.user._id)) return res.status(403).json({ success: false, message: 'Only the booking customer can submit a UPI reference.' });
    if (payment.paymentMethod !== 'upi' || payment.paymentStatus !== 'pending') return res.status(409).json({ success: false, message: 'This UPI payment is not awaiting a reference.' });
    const booking = await Booking.findById(payment.bookingId).select('status customer');
    if (!booking || booking.status !== 'completed' || !sameId(booking.customer, req.user._id)) return res.status(409).json({ success: false, message: 'UPI reference submission requires your completed booking.' });
    const now = new Date();
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, customerId: req.user._id, paymentMethod: 'upi', paymentStatus: 'pending' },
      { $set: { paymentStatus: 'verification_pending', transactionReferenceId: reference, 'verification.referenceSubmittedBy': req.user._id, 'verification.referenceSubmittedAt': now, 'verification.note': 'Customer submitted a reference; payment awaits trusted verification.' } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: 'Payment state changed. Refresh and try again.' });
    await notify({ req, recipientId: updated.providerId, payment: updated, type: 'payment_verification_pending', title: 'UPI payment needs verification', message: 'The customer submitted a UPI reference. Payment remains unverified.', suffix: 'upi-reference' });
    return res.json({ success: true, message: 'Reference submitted. Payment remains pending trusted verification.', data: { payment: toPaymentDto(updated, validatePaymentConfig(), true) } });
  } catch (error) { return next(error); }
};

const verifyPayment = async (req, res, next) => {
  try {
    if (!isId(req.params.paymentId)) return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
    const config = validatePaymentConfig();
    if (!config.verifierIds.includes(String(req.user._id))) return res.status(403).json({ success: false, message: 'This account is not authorized to verify payments.' });
    const { status, note } = req.body || {};
    if (!['paid', 'failed', 'refunded'].includes(status)) return res.status(400).json({ success: false, message: 'Verification status must be paid, failed or refunded.' });
    if (typeof note !== 'string' || note.trim().length < 3 || note.trim().length > 500) return res.status(400).json({ success: false, message: 'A verification note between 3 and 500 characters is required.' });
    const payment = await Payment.findById(req.params.paymentId);
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' });
    const allowed = (payment.paymentMethod === 'upi' && payment.paymentStatus === 'verification_pending' && ['paid', 'failed'].includes(status)) || (payment.paymentStatus === 'paid' && status === 'refunded');
    if (!allowed) return res.status(409).json({ success: false, message: `Invalid payment transition: ${payment.paymentStatus} → ${status}.` });
    const now = new Date();
    const updated = await Payment.findOneAndUpdate(
      { _id: payment._id, paymentStatus: payment.paymentStatus, paymentMethod: payment.paymentMethod },
      { $set: { paymentStatus: status, 'verification.verifiedBy': req.user._id, 'verification.verifiedAt': now, 'verification.note': note.trim() } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: 'Payment state changed. Refresh before verifying.' });
    if (status === 'paid') await syncEarningSafely(() => createEarningForPaidPayment(updated._id), 'paid payment ledger creation');
    if (status === 'refunded') await syncEarningSafely(() => reverseEarningForRefund(updated._id, req.user._id, note.trim()), 'refund ledger reversal');
    const message = status === 'paid' ? 'UPI payment was verified.' : status === 'failed' ? 'UPI payment was marked failed.' : 'Payment was marked refunded.';
    for (const [recipientId, suffix] of [[updated.customerId, 'customer'], [updated.providerId, 'provider']]) {
      await notify({ req, recipientId, payment: updated, type: status === 'paid' ? 'payment_received' : status === 'failed' ? 'payment_failed' : 'payment_refunded', title: status === 'paid' ? 'UPI payment verified' : status === 'failed' ? 'UPI payment could not be verified' : 'Payment refunded', message, suffix: `verification-${status}-${suffix}` });
    }
    return res.json({ success: true, message, data: { payment: toPaymentDto(updated, config) } });
  } catch (error) { return next(error); }
};

module.exports = { getPayment, selectPaymentMethod, confirmCashReceived, submitUpiReference, verifyPayment };
