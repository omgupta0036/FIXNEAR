const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const User = require('../models/User');
const Invoice = require('../models/Invoice');
const InvoiceCounter = require('../models/InvoiceCounter');
const { validatePaymentConfig } = require('../config/paymentConfig');
const { generateInvoicePdf } = require('../services/invoicePdfService');

const sameId = (left, right) => String(left) === String(right);
const currentInvoiceYear = (date = new Date()) => Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Kolkata' }).format(date));
const invoiceDto = (invoice) => ({
  _id: String(invoice._id), invoiceNumber: invoice.invoiceNumber,
  bookingId: String(invoice.bookingId), paymentId: String(invoice.paymentId),
  customerId: String(invoice.customerId), providerId: String(invoice.providerId),
  snapshot: invoice.snapshot, currency: invoice.currency,
  totalAmountPaise: invoice.totalAmountPaise, paymentMethod: invoice.paymentMethod,
  paymentStatusAtIssuance: invoice.paymentStatusAtIssuance,
  issuedAt: invoice.issuedAt, status: invoice.status
});
const isAdmin = (userId) => validatePaymentConfig().verifierIds.includes(String(userId).toLowerCase());
const canAccessInvoice = (invoice, userId) => isAdmin(userId) || sameId(invoice.customerId, userId) || sameId(invoice.providerId, userId);

const getInvoiceForParticipant = async (invoiceId, userId) => {
  if (!mongoose.Types.ObjectId.isValid(invoiceId)) return { error: { status: 400, message: 'Invalid invoice ID.' } };
  const invoice = await Invoice.findById(invoiceId).lean();
  if (!invoice) return { error: { status: 404, message: 'Invoice not found.' } };
  if (!canAccessInvoice(invoice, userId)) return { error: { status: 403, message: 'You are not authorized to access this invoice.' } };
  return { invoice };
};

const nextInvoiceNumber = async (year) => {
  let counter;
  try {
    counter = await InvoiceCounter.findOneAndUpdate(
      { _id: String(year) },
      { $inc: { sequence: 1 } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
  } catch (error) {
    // Two first-time upserts for a year can race on _id; retry as an increment.
    if (error.code !== 11000) throw error;
    counter = await InvoiceCounter.findOneAndUpdate({ _id: String(year) }, { $inc: { sequence: 1 } }, { new: true });
  }
  if (!counter || !Number.isSafeInteger(counter.sequence)) throw new Error('Invoice number counter could not be allocated.');
  return `FN-${year}-${String(counter.sequence).padStart(6, '0')}`;
};

const makeSnapshot = ({ booking, proposal, customer, provider }) => ({
  service: {
    name: booking.serviceName || booking.serviceCategory.replaceAll('_', ' '),
    category: booking.serviceCategory,
    description: booking.serviceDescription || booking.problemDescription || ''
  },
  customer: {
    name: customer.name, email: customer.email || '', phone: customer.phoneVerified ? customer.phone : '', role: 'customer'
  },
  provider: {
    name: provider.name, email: provider.email || '', phone: provider.phoneVerified ? provider.phone : '', role: 'provider',
    serviceCategory: provider.serviceCategory || '', serviceArea: booking.serviceArea || ''
  },
  serviceAddress: booking.customerLocation?.address || '',
  priceBreakdown: {
    proposalVersion: proposal.version,
    laborPaise: proposal.laborPaise,
    materialPaise: proposal.materialPaise,
    additionalPaise: proposal.additionalPaise,
    discountPaise: proposal.discountPaise,
    totalPaise: proposal.totalPaise,
    additionalDescription: proposal.additionalDescription || '',
    acceptedAt: booking.acceptedPrice.acceptedAt
  }
});

const createInvoiceForPaidPayment = async (paymentId) => {
  const payment = await Payment.findById(paymentId).select('+razorpayOrderId +razorpayPaymentId +razorpaySignatureVerifiedAt +razorpayCapturedAt').lean();
  if (!payment || payment.paymentStatus !== 'paid' || payment.amountBasis !== 'accepted_final_price' || payment.currency !== 'INR') return null;
  const existing = await Invoice.findOne({ paymentId: payment._id });
  if (existing) return existing;
  const booking = await Booking.findOne({ _id: payment.bookingId, customer: payment.customerId, provider: payment.providerId, status: 'completed' }).lean();
  if (!booking?.acceptedPrice || booking.acceptedPrice.amountPaise !== payment.amount) return null;
  const proposal = (booking.priceProposals || []).find((item) => item.version === booking.acceptedPrice.proposalVersion && item.customerResponse === 'accepted' && item.totalPaise === payment.amount && sameId(item.submittedBy, booking.provider));
  if (!proposal) return null;
  const config = validatePaymentConfig();
  const trusted = (payment.paymentMethod === 'razorpay' && payment.razorpayOrderId && payment.razorpayPaymentId && payment.razorpaySignatureVerifiedAt && payment.razorpayCapturedAt)
    || (payment.paymentMethod === 'cash' && sameId(payment.verification?.confirmedBy, booking.provider) && payment.verification?.confirmedAt)
    || (payment.paymentMethod === 'upi' && payment.verification?.verifiedAt && config.verifierIds.includes(String(payment.verification?.verifiedBy || '').toLowerCase()));
  if (!trusted) return null;
  const [customer, provider] = await Promise.all([
    User.findById(booking.customer).select('name email phone phoneVerified role').lean(),
    User.findById(booking.provider).select('name email phone phoneVerified serviceCategory role').lean()
  ]);
  if (!customer || !provider) return null;
  const issuedAt = new Date();
  const invoiceNumber = await nextInvoiceNumber(currentInvoiceYear(issuedAt));
  try {
    return await Invoice.create({ invoiceNumber, bookingId: booking._id, paymentId: payment._id, customerId: booking.customer, providerId: booking.provider,
      snapshot: makeSnapshot({ booking, proposal, customer, provider }), currency: 'INR', totalAmountPaise: payment.amount,
      paymentMethod: payment.paymentMethod, paymentStatusAtIssuance: 'paid', issuedAt, status: 'issued' });
  } catch (error) {
    if (error.code !== 11000) throw error;
    return Invoice.findOne({ paymentId: payment._id });
  }
};

const generateInvoice = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.paymentId)) return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
    const payment = await Payment.findById(req.params.paymentId).select('+razorpayOrderId +razorpayPaymentId +razorpaySignatureVerifiedAt +razorpayCapturedAt').lean();
    if (!payment) return res.status(404).json({ success: false, message: 'Payment not found.' });
    const admin = isAdmin(req.user._id);
    if (!admin && !sameId(payment.customerId, req.user._id) && !sameId(payment.providerId, req.user._id)) {
      return res.status(403).json({ success: false, message: 'You are not authorized to issue an invoice for this payment.' });
    }

    const existing = await Invoice.findOne({ paymentId: payment._id }).lean();
    if (existing) return res.status(200).json({ success: true, message: 'Invoice already issued.', data: { invoice: invoiceDto(existing) } });

    const booking = await Booking.findOne({ _id: payment.bookingId, customer: payment.customerId, provider: payment.providerId }).lean();
    if (!booking) return res.status(409).json({ success: false, message: 'Payment does not match its booking participants.' });
    if (booking.status !== 'completed') return res.status(409).json({ success: false, message: 'An invoice can be issued only for a completed booking.' });
    if (!booking.acceptedPrice || booking.acceptedPrice.amountPaise !== payment.amount || !sameId(booking.acceptedPrice.customerId, booking.customer)) {
      return res.status(409).json({ success: false, message: 'A matching customer-accepted final price is required before invoice issuance.' });
    }
    const proposal = (booking.priceProposals || []).find((item) => item.version === booking.acceptedPrice.proposalVersion);
    if (!proposal || proposal.customerResponse !== 'accepted' || proposal.totalPaise !== booking.acceptedPrice.amountPaise || !sameId(proposal.submittedBy, booking.provider)) {
      return res.status(409).json({ success: false, message: 'The accepted price proposal could not be verified.' });
    }
    if (payment.amountBasis !== 'accepted_final_price' || payment.currency !== 'INR' || payment.paymentStatus !== 'paid' || payment.amount !== booking.acceptedPrice.amountPaise) {
      return res.status(409).json({ success: false, message: 'Invoice issuance requires a paid payment matching the accepted final price.' });
    }
    const paymentConfig = validatePaymentConfig();
    const confirmedCash = payment.paymentMethod === 'cash'
      && sameId(payment.verification?.confirmedBy, booking.provider)
      && payment.verification?.confirmedAt;
    const trustedUpi = payment.paymentMethod === 'upi'
      && payment.verification?.verifiedAt
      && paymentConfig.verifierIds.includes(String(payment.verification?.verifiedBy || '').toLowerCase());
    const trustedRazorpay = payment.paymentMethod === 'razorpay'
      && Boolean(payment.razorpayOrderId && payment.razorpayPaymentId && payment.razorpaySignatureVerifiedAt && payment.razorpayCapturedAt);
    if (!confirmedCash && !trustedUpi && !trustedRazorpay) return res.status(409).json({ success: false, message: 'Trusted payment confirmation evidence is required before invoice issuance.' });

    const [customer, provider] = await Promise.all([
      User.findById(booking.customer).select('name email phone phoneVerified role').lean(),
      User.findById(booking.provider).select('name email phone phoneVerified serviceCategory role').lean()
    ]);
    if (!customer || !provider) return res.status(409).json({ success: false, message: 'Booking participant details are unavailable for the invoice snapshot.' });
    const issuedAt = new Date();
    const invoiceNumber = await nextInvoiceNumber(currentInvoiceYear(issuedAt));
    const invoiceData = {
      invoiceNumber, bookingId: booking._id, paymentId: payment._id,
      customerId: booking.customer, providerId: booking.provider,
      snapshot: makeSnapshot({ booking, proposal, customer, provider }),
      currency: 'INR', totalAmountPaise: booking.acceptedPrice.amountPaise,
      paymentMethod: payment.paymentMethod, paymentStatusAtIssuance: 'paid', issuedAt, status: 'issued'
    };
    let invoice;
    try {
      invoice = await Invoice.create(invoiceData);
    } catch (error) {
      if (error.code !== 11000) throw error;
      invoice = await Invoice.findOne({ paymentId: payment._id });
      if (!invoice) return res.status(409).json({ success: false, message: 'Invoice numbering collided. Retry the request.' });
    }
    return res.status(invoice.invoiceNumber === invoiceNumber ? 201 : 200).json({ success: true, message: invoice.invoiceNumber === invoiceNumber ? 'Invoice issued.' : 'Invoice already issued.', data: { invoice: invoiceDto(invoice) } });
  } catch (error) { return next(error); }
};

const listInvoices = async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const filter = isAdmin(req.user._id) ? {} : { $or: [{ customerId: req.user._id }, { providerId: req.user._id }] };
    const invoices = await Invoice.find(filter).sort({ issuedAt: -1, _id: -1 }).limit(limit).lean();
    return res.json({ success: true, data: { invoices: invoices.map(invoiceDto) } });
  } catch (error) { return next(error); }
};

const getInvoice = async (req, res, next) => {
  try {
    const { invoice, error } = await getInvoiceForParticipant(req.params.id, req.user._id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });
    return res.json({ success: true, data: { invoice: invoiceDto(invoice) } });
  } catch (error) { return next(error); }
};

const downloadInvoicePdf = async (req, res, next) => {
  try {
    const { invoice, error } = await getInvoiceForParticipant(req.params.id, req.user._id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });
    const pdf = await generateInvoicePdf(invoice);
    res.set({
      'Content-Type': 'application/pdf',
      'Content-Length': pdf.length,
      'Content-Disposition': `attachment; filename="${invoice.invoiceNumber}.pdf"`,
      'Cache-Control': 'private, no-store'
    });
    return res.status(200).send(pdf);
  } catch (error) { return next(error); }
};

module.exports = { generateInvoice, listInvoices, getInvoice, downloadInvoicePdf, createInvoiceForPaidPayment };
