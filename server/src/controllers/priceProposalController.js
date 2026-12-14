const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const { createAndEmitBookingNotification } = require('../services/bookingNotificationService');

const MAX_PRICE_COMPONENT_PAISE = 100_000_000; // ₹10,00,000 per component and proposal total.
const sameId = (left, right) => String(left) === String(right);
const safeProposal = (proposal) => ({
  version: proposal.version,
  laborPaise: proposal.laborPaise,
  materialPaise: proposal.materialPaise,
  additionalPaise: proposal.additionalPaise,
  discountPaise: proposal.discountPaise,
  totalPaise: proposal.totalPaise,
  additionalDescription: proposal.additionalDescription,
  submittedAt: proposal.submittedAt,
  customerResponse: proposal.customerResponse,
  revisionReason: proposal.revisionReason,
  respondedAt: proposal.respondedAt
});

const getBooking = async (bookingId) => {
  if (!mongoose.Types.ObjectId.isValid(bookingId)) return { error: { status: 400, message: 'Invalid booking ID.' } };
  const booking = await Booking.findById(bookingId).select('customer provider status priceProposals acceptedPrice serviceName serviceCategory');
  if (!booking) return { error: { status: 404, message: 'Booking not found.' } };
  return { booking };
};

const sendNotification = ({ req, booking, recipientId, type, title, message, dedupeKey }) => createAndEmitBookingNotification({
  recipientId,
  bookingId: booking._id,
  type,
  title,
  message,
  dedupeKey,
  io: req.app.get('io')
});

const parseAmounts = (body) => {
  const fields = ['laborPaise', 'materialPaise', 'additionalPaise', 'discountPaise'];
  const values = {};
  for (const field of fields) {
    const value = body?.[field];
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PRICE_COMPONENT_PAISE) {
      return { error: `${field} must be a whole-paise amount between ₹0 and ₹10,00,000.` };
    }
    values[field] = value;
  }
  const additionalDescription = typeof body.additionalDescription === 'string' ? body.additionalDescription.trim() : '';
  if (additionalDescription.length > 500) return { error: 'Additional charge description cannot exceed 500 characters.' };
  if (values.additionalPaise > 0 && additionalDescription.length < 3) return { error: 'Describe additional charges when an additional amount is added.' };
  const subtotal = values.laborPaise + values.materialPaise + values.additionalPaise;
  if (values.discountPaise > subtotal) return { error: 'Discount cannot exceed labor, material and additional charges combined.' };
  const totalPaise = subtotal - values.discountPaise;
  if (!Number.isSafeInteger(totalPaise) || totalPaise < 1 || totalPaise > MAX_PRICE_COMPONENT_PAISE) return { error: 'Final total must be between ₹0.01 and ₹10,00,000.' };
  return { proposal: { ...values, totalPaise, additionalDescription } };
};

const submitPriceProposal = async (req, res, next) => {
  try {
    const { booking, error } = await getBooking(req.params.id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });
    if (req.user.role !== 'provider' || !sameId(booking.provider, req.user._id)) return res.status(403).json({ success: false, message: 'Only the assigned provider can submit this job price.' });
    if (booking.status !== 'completed') return res.status(409).json({ success: false, message: 'A final price can be proposed only after work is completed.' });
    if (booking.acceptedPrice) return res.status(409).json({ success: false, message: 'The customer-approved final price is locked and cannot be edited.' });
    const parsed = parseAmounts(req.body);
    if (parsed.error) return res.status(400).json({ success: false, message: parsed.error });

    const version = booking.priceProposals.length + 1;
    if (version > 20) return res.status(409).json({ success: false, message: 'This booking has reached the maximum price proposal history.' });
    const latest = booking.priceProposals.at(-1);
    if (latest && !['pending', 'revision_requested'].includes(latest.customerResponse)) {
      return res.status(409).json({ success: false, message: 'The current price proposal cannot be edited in its present state.' });
    }
    const now = new Date();
    const proposal = { version, ...parsed.proposal, submittedBy: req.user._id, submittedAt: now, customerResponse: 'pending', revisionReason: '', respondedAt: null };
    const filter = {
      _id: booking._id,
      provider: req.user._id,
      status: 'completed',
      acceptedPrice: { $exists: false },
      $expr: { $eq: [{ $size: { $ifNull: ['$priceProposals', []] } }, booking.priceProposals.length] },
      ...(latest ? { [`priceProposals.${version - 2}.customerResponse`]: { $in: ['pending', 'revision_requested'] } } : {})
    };
    const updated = await Booking.findOneAndUpdate(filter, [{ $set: {
      priceProposals: {
        $concatArrays: [
          { $map: { input: { $ifNull: ['$priceProposals', []] }, as: 'item', in: { $cond: [{ $eq: ['$$item.version', version - 1] }, { $mergeObjects: ['$$item', { customerResponse: 'superseded' }] }, '$$item'] } } },
          [proposal]
        ]
      }
    } }], { new: true });
    if (!updated) return res.status(409).json({ success: false, message: 'The price proposal changed concurrently. Refresh and try again.' });

    await sendNotification({
      req, booking: updated, recipientId: updated.customer,
      type: 'price_proposed', title: 'Final job price proposed',
      message: `Your provider submitted price proposal ${version} for ${updated.serviceName || updated.serviceCategory.replaceAll('_', ' ')}. Review the breakdown before approving.`,
      dedupeKey: `${updated._id}:price-proposal-${version}:customer`
    });
    return res.status(200).json({ success: true, message: 'Price proposal submitted for customer approval.', data: { proposal: safeProposal(updated.priceProposals.at(-1)), proposals: updated.priceProposals.map(safeProposal) } });
  } catch (error) { return next(error); }
};

const respondToPriceProposal = async (req, res, next) => {
  try {
    const { booking, error } = await getBooking(req.params.id);
    if (error) return res.status(error.status).json({ success: false, message: error.message });
    if (req.user.role !== 'customer' || !sameId(booking.customer, req.user._id)) return res.status(403).json({ success: false, message: 'Only the booking customer can respond to its price proposal.' });
    if (booking.status !== 'completed') return res.status(409).json({ success: false, message: 'Price approval is available only for a completed booking.' });
    if (booking.acceptedPrice) return res.status(409).json({ success: false, message: 'A final price has already been accepted and is locked.' });
    const version = Number(req.params.version);
    const index = booking.priceProposals.length - 1;
    const latest = booking.priceProposals[index];
    if (!Number.isSafeInteger(version) || version < 1 || !latest || latest.version !== version) return res.status(409).json({ success: false, message: 'That price proposal is no longer current. Refresh and review the latest proposal.' });
    if (latest.customerResponse !== 'pending') return res.status(409).json({ success: false, message: 'This proposal has already received a customer response.' });

    const action = req.params.action;
    const now = new Date();
    if (action === 'revision') {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (reason.length < 3 || reason.length > 500) return res.status(400).json({ success: false, message: 'Provide a revision reason between 3 and 500 characters.' });
      const updated = await Booking.findOneAndUpdate(
        { _id: booking._id, customer: req.user._id, status: 'completed', acceptedPrice: { $exists: false }, [`priceProposals.${index}.version`]: version, [`priceProposals.${index}.customerResponse`]: 'pending' },
        { $set: { [`priceProposals.${index}.customerResponse`]: 'revision_requested', [`priceProposals.${index}.revisionReason`]: reason, [`priceProposals.${index}.respondedAt`]: now } },
        { new: true, runValidators: true }
      );
      if (!updated) return res.status(409).json({ success: false, message: 'The proposal changed concurrently. Refresh and try again.' });
      await sendNotification({
        req, booking: updated, recipientId: updated.provider,
        type: 'price_revision_requested', title: 'Customer requested a price revision',
        message: `The customer requested a revision to price proposal ${version}: ${reason}`,
        dedupeKey: `${updated._id}:price-revision-${version}:provider`
      });
      return res.json({ success: true, message: 'Revision request sent to the provider.', data: { proposal: safeProposal(updated.priceProposals[index]), proposals: updated.priceProposals.map(safeProposal) } });
    }

    if (action !== 'accept') return res.status(404).json({ success: false, message: 'Unknown price response.' });
    const acceptedPrice = { amountPaise: latest.totalPaise, customerId: req.user._id, acceptedAt: now, proposalVersion: version };
    const updated = await Booking.findOneAndUpdate(
      { _id: booking._id, customer: req.user._id, status: 'completed', acceptedPrice: { $exists: false }, [`priceProposals.${index}.version`]: version, [`priceProposals.${index}.customerResponse`]: 'pending' },
      { $set: { [`priceProposals.${index}.customerResponse`]: 'accepted', [`priceProposals.${index}.respondedAt`]: now, acceptedPrice } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: 'The proposal changed concurrently. Refresh and try again.' });
    const service = updated.serviceName || updated.serviceCategory.replaceAll('_', ' ');
    await Promise.all([
      sendNotification({ req, booking: updated, recipientId: updated.provider, type: 'price_final_accepted', title: 'Customer accepted the final price', message: `The customer accepted the ₹${(acceptedPrice.amountPaise / 100).toFixed(2)} final price for ${service}.`, dedupeKey: `${updated._id}:price-final-accepted-${version}:provider` }),
      sendNotification({ req, booking: updated, recipientId: updated.customer, type: 'price_final_accepted', title: 'Final price approved', message: `You approved the ₹${(acceptedPrice.amountPaise / 100).toFixed(2)} final price for ${service}.`, dedupeKey: `${updated._id}:price-final-accepted-${version}:customer` })
    ]);
    return res.json({ success: true, message: 'Final job price accepted and locked.', data: { acceptedPrice: { amountPaise: updated.acceptedPrice.amountPaise, customerId: String(updated.acceptedPrice.customerId), acceptedAt: updated.acceptedPrice.acceptedAt, proposalVersion: updated.acceptedPrice.proposalVersion }, proposal: safeProposal(updated.priceProposals[index]) } });
  } catch (error) { return next(error); }
};

module.exports = { submitPriceProposal, respondToPriceProposal };
