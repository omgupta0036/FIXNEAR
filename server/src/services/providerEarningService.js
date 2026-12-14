const Booking = require('../models/Booking');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const ProviderEarning = require('../models/ProviderEarning');
const { validatePaymentConfig } = require('../config/paymentConfig');
const { validateEarningsConfig } = require('../config/earningsConfig');

const sameId = (left, right) => String(left) === String(right);
const calculateCommissionPaise = (grossAmountPaise, commissionRateBps) => Number(
  (BigInt(grossAmountPaise) * BigInt(commissionRateBps) + 5000n) / 10000n
);

const paymentHasTrustedConfirmation = (payment, providerId) => {
  if (payment.paymentMethod === 'cash') {
    return sameId(payment.verification?.confirmedBy, providerId) && Boolean(payment.verification?.confirmedAt);
  }
  if (payment.paymentMethod === 'upi') {
    const { verifierIds } = validatePaymentConfig();
    return Boolean(payment.verification?.verifiedAt)
      && verifierIds.includes(String(payment.verification?.verifiedBy || '').toLowerCase());
  }
  if (payment.paymentMethod === 'razorpay') return Boolean(payment.razorpayOrderId && payment.razorpayPaymentId && payment.razorpaySignatureVerifiedAt && payment.razorpayCapturedAt);
  return false;
};

const createEarningForPaidPayment = async (paymentId) => {
  const payment = await Payment.findById(paymentId).select('+razorpayOrderId +razorpayPaymentId +razorpaySignatureVerifiedAt +razorpayCapturedAt').lean();
  if (!payment || payment.paymentStatus !== 'paid' || payment.amountBasis !== 'accepted_final_price' || payment.currency !== 'INR') return null;
  const existing = await ProviderEarning.findOne({ paymentId: payment._id }).lean();
  if (existing) {
    if (!existing.invoiceId) {
      const invoice = await Invoice.findOne({ paymentId: payment._id }).select('_id').lean();
      if (invoice) return ProviderEarning.findOneAndUpdate({ _id: existing._id, invoiceId: null }, { $set: { invoiceId: invoice._id } }, { new: true });
    }
    return existing;
  }

  const booking = await Booking.findOne({ _id: payment.bookingId, provider: payment.providerId, customer: payment.customerId, status: 'completed' }).lean();
  const accepted = booking?.acceptedPrice;
  if (!booking || !accepted || accepted.amountPaise !== payment.amount || !sameId(accepted.customerId, payment.customerId)) return null;
  const proposal = (booking.priceProposals || []).find((item) => item.version === accepted.proposalVersion);
  if (!proposal || proposal.customerResponse !== 'accepted' || proposal.totalPaise !== accepted.amountPaise || !sameId(proposal.submittedBy, payment.providerId)) return null;
  if (!paymentHasTrustedConfirmation(payment, payment.providerId)) return null;

  const { commissionRateBps } = validateEarningsConfig();
  const grossAmountPaise = accepted.amountPaise;
  const commissionAmountPaise = calculateCommissionPaise(grossAmountPaise, commissionRateBps);
  const netProviderAmountPaise = grossAmountPaise - commissionAmountPaise;
  const invoice = await Invoice.findOne({ paymentId: payment._id }).select('_id').lean();
  let earning;
  try {
    earning = await ProviderEarning.create({
      providerId: payment.providerId, bookingId: booking._id, paymentId: payment._id,
      invoiceId: invoice?._id || null,
      grossAmountPaise, commissionRateBps, commissionAmountPaise, netProviderAmountPaise,
      paymentMethod: payment.paymentMethod, currency: 'INR', status: 'pending_settlement'
    });
  } catch (error) {
    if (error.code !== 11000) throw error;
    earning = await ProviderEarning.findOne({ paymentId: payment._id });
  }
  const latestPayment = await Payment.findById(payment._id).select('paymentStatus verification.verifiedBy').lean();
  if (latestPayment?.paymentStatus === 'refunded') return reverseEarningForRefund(payment._id, latestPayment.verification?.verifiedBy || null);
  return earning;
};

const reverseEarningForRefund = async (paymentId, actorId, reason = 'Associated payment was refunded by an authorized verifier.') => {
  const earning = await ProviderEarning.findOne({ paymentId }).lean();
  if (!earning) return null;
  if (earning.status === 'reversed') return earning;
  const now = new Date();
  const updated = await ProviderEarning.findOneAndUpdate(
    { _id: earning._id, status: { $in: ['pending_settlement', 'settled'] } },
    { $set: {
      status: 'reversed',
      reversal: { reason, reversedBy: actorId, reversedAt: now, previousStatus: earning.status, settlementReference: earning.settlement?.reference || '' }
    } },
    { new: true, runValidators: true }
  );
  return updated || ProviderEarning.findById(earning._id);
};

const reconcileProviderEarnings = async (providerId) => {
  const payments = await Payment.find({ providerId, paymentStatus: { $in: ['paid', 'refunded'] } }).select('_id paymentStatus verification.verifiedBy').lean();
  for (const payment of payments) {
    if (payment.paymentStatus === 'paid') await createEarningForPaidPayment(payment._id);
    else await reverseEarningForRefund(payment._id, payment.verification?.verifiedBy || null);
  }
};

module.exports = { calculateCommissionPaise, paymentHasTrustedConfirmation, createEarningForPaidPayment, reverseEarningForRefund, reconcileProviderEarnings };
