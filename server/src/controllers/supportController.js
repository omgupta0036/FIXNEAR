const crypto = require('crypto');
const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const SupportTicket = require('../models/SupportTicket');
const { getSupportAiConfig } = require('../config/supportAiConfig');
const { buildSupportSystemPrompt, getDeterministicSupportReply } = require('../services/supportKnowledge');
const { logSupportAiFailure } = require('../services/supportAiDiagnostics');

const TICKET_CATEGORIES = new Set(['booking', 'provider', 'tracking', 'pricing', 'payment', 'refund', 'account', 'technical', 'general']);
const isObjectId = (value) => mongoose.Types.ObjectId.isValid(value) && /^[a-f\d]{24}$/i.test(String(value));
const ticketDto = (ticket) => ({
  _id: String(ticket._id), ticketNumber: ticket.ticketNumber, bookingId: ticket.bookingId ? String(ticket.bookingId) : null,
  category: ticket.category, description: ticket.description, status: ticket.status, createdAt: ticket.createdAt,
  updatedAt: ticket.updatedAt, replies: (ticket.replies || []).map((reply) => ({ _id: String(reply._id), authorRole: reply.authorRole, message: reply.message, createdAt: reply.createdAt }))
});

const supportStatus = (req, res) => res.status(200).json({ success: true, data: { aiAvailable: getSupportAiConfig().available } });

const safeBookingContext = async (user) => {
  const ownerField = user.role === 'provider' ? 'provider' : 'customer';
  const bookings = await Booking.find({ [ownerField]: user._id })
    .sort({ updatedAt: -1 }).limit(12)
    .select('_id serviceName serviceCategory status scheduledDate timeSlot acceptedPrice updatedAt').lean();
  const bookingIds = bookings.map((booking) => booking._id);
  const payments = bookingIds.length ? await Payment.find({ bookingId: { $in: bookingIds }, [user.role === 'provider' ? 'providerId' : 'customerId']: user._id })
    .select('bookingId paymentStatus paymentMethod amount amountBasis').lean() : [];
  const paymentsByBooking = new Map(payments.map((payment) => [String(payment.bookingId), payment]));
  return bookings.map((booking) => {
    const payment = paymentsByBooking.get(String(booking._id));
    return {
      reference: String(booking._id).slice(-8), service: booking.serviceName || booking.serviceCategory,
      status: booking.status, scheduledAt: booking.scheduledDate, timeWindow: booking.timeSlot || null,
      acceptedFinalAmountPaise: Number.isSafeInteger(booking.acceptedPrice?.amountPaise) ? booking.acceptedPrice.amountPaise : null,
      payment: payment ? { status: payment.paymentStatus, method: payment.paymentMethod, amountPaise: payment.amount, amountBasis: payment.amountBasis || 'legacy' } : null
    };
  });
};

const chat = async (req, res, next) => {
  try {
    const { message, history } = req.body || {};
    if (typeof message !== 'string' || !message.trim() || message.trim().length > 2000) {
      return res.status(400).json({ success: false, message: 'Enter a question between 1 and 2000 characters.' });
    }
    if (history !== undefined && !Array.isArray(history)) return res.status(400).json({ success: false, message: 'Conversation history must be a list.' });
    const groundedReply = getDeterministicSupportReply(message.trim());
    if (groundedReply) return res.status(200).json({ success: true, data: { reply: groundedReply } });
    const config = getSupportAiConfig();
    if (!config.available) {
      logSupportAiFailure({ provider: config.provider, keyConfigured: config.keyConfigured, code: config.reason, message: config.reason, stage: 'configuration' });
      return res.status(503).json({ success: false, message: 'AI support is not configured or is temporarily unavailable. You can still submit a human support request.' });
    }
    console.info(`[Support AI] request ${JSON.stringify({ provider: config.provider, apiKeyConfigured: config.keyConfigured })}`);

    const context = await safeBookingContext(req.user);
    const systemPrompt = buildSupportSystemPrompt(req.user.role, context);
    // Prior assistant text is model-generated and may contain hallucinations; never feed it back as context.
    const validHistory = (Array.isArray(history) ? history : []).slice(-16).flatMap((item) => {
      if (!item || item.role !== 'user' || typeof item.content !== 'string') return [];
      const content = item.content.trim().slice(0, 2000);
      return content ? [{ role: item.role, content }] : [];
    });
    const endpoint = config.baseUrl.endsWith('/chat/completions') ? config.baseUrl : `${config.baseUrl}/chat/completions`;
    let upstream;
    try {
      upstream = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${config.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: config.model, messages: [{ role: 'system', content: systemPrompt }, ...validHistory, { role: 'user', content: message.trim() }], temperature: 0.2 }),
        signal: AbortSignal.timeout(25000)
      });
    } catch (error) {
      logSupportAiFailure({
        provider: config.provider, keyConfigured: config.keyConfigured,
        code: error?.cause?.code || error?.code || error?.name,
        message: error?.cause?.message || error?.message,
        stage: 'connection'
      });
      return res.status(503).json({ success: false, message: 'AI support could not reach its configured service. Please retry or submit a human support request.' });
    }
    if (!upstream.ok) {
      const providerError = await upstream.json().catch(() => null);
      const errorDetails = providerError?.error || providerError || {};
      const status = upstream.status;
      const code = typeof errorDetails === 'object' ? errorDetails.code || errorDetails.type : 'provider_error';
      const errorMessage = typeof errorDetails === 'object' ? errorDetails.message || errorDetails.error : errorDetails;
      logSupportAiFailure({ provider: config.provider, keyConfigured: config.keyConfigured, status, code, message: errorMessage || 'Provider rejected generation.', stage: 'response' });
      return res.status(502).json({ success: false, message: 'The AI support service returned an error. Please retry or submit a human support request.' });
    }
    const result = await upstream.json().catch(() => null);
    const reply = result?.choices?.[0]?.message?.content;
    if (typeof reply !== 'string' || !reply.trim()) {
      const providerError = result?.error || {};
      logSupportAiFailure({ provider: config.provider, keyConfigured: config.keyConfigured, status: upstream.status, code: providerError.code || providerError.type || 'empty_completion', message: providerError.message || 'Provider response did not contain a completion.', stage: 'response' });
      return res.status(502).json({ success: false, message: 'The AI support service returned no answer. Please retry or submit a human support request.' });
    }
    return res.status(200).json({ success: true, data: { reply: reply.trim().slice(0, 6000) } });
  } catch (error) { return next(error); }
};

const listTickets = async (req, res, next) => {
  try {
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const tickets = await SupportTicket.find({ userId: req.user._id }).sort({ createdAt: -1 }).limit(limit).lean();
    return res.status(200).json({ success: true, data: { tickets: tickets.map(ticketDto) } });
  } catch (error) { return next(error); }
};

const getTicket = async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid support request ID.' });
    const ticket = await SupportTicket.findOne({ _id: req.params.id, userId: req.user._id }).lean();
    if (!ticket) return res.status(404).json({ success: false, message: 'Support request not found.' });
    return res.status(200).json({ success: true, data: { ticket: ticketDto(ticket) } });
  } catch (error) { return next(error); }
};

const createTicket = async (req, res, next) => {
  try {
    const { category, description, bookingId } = req.body || {};
    if (!TICKET_CATEGORIES.has(category)) return res.status(400).json({ success: false, message: 'Choose a valid support issue category.' });
    if (typeof description !== 'string' || description.trim().length < 10 || description.trim().length > 2000) {
      return res.status(400).json({ success: false, message: 'Describe the issue in 10 to 2000 characters.' });
    }
    let ownedBookingId = null;
    if (bookingId !== undefined && bookingId !== null && bookingId !== '') {
      if (!isObjectId(bookingId)) return res.status(400).json({ success: false, message: 'Invalid booking reference.' });
      const ownerField = req.user.role === 'provider' ? 'provider' : 'customer';
      const booking = await Booking.findOne({ _id: bookingId, [ownerField]: req.user._id }).select('_id').lean();
      if (!booking) return res.status(404).json({ success: false, message: 'That booking was not found in your account.' });
      ownedBookingId = booking._id;
    }
    const ticket = await SupportTicket.create({
      ticketNumber: `FN-SUP-${new Date().getUTCFullYear()}-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
      userId: req.user._id, userRole: req.user.role, bookingId: ownedBookingId,
      category, description: description.trim()
    });
    return res.status(201).json({ success: true, message: 'Support request submitted.', data: { ticket: ticketDto(ticket) } });
  } catch (error) { return next(error); }
};

module.exports = { supportStatus, chat, listTickets, getTicket, createTicket };
