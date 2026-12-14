const mongoose = require('mongoose');
const ProviderEarning = require('../models/ProviderEarning');
const { validatePaymentConfig } = require('../config/paymentConfig');
const { reconcileProviderEarnings } = require('../services/providerEarningService');

const sameId = (left, right) => String(left) === String(right);

const parseDateRange = (query) => {
  const range = {};
  for (const key of ['from', 'to']) {
    if (query[key] === undefined) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(query[key])) return { error: `${key} must use YYYY-MM-DD format.` };
    const calendarDate = new Date(`${query[key]}T00:00:00.000Z`);
    if (Number.isNaN(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== query[key]) return { error: `${key} must be a valid calendar date.` };
    range[key] = new Date(`${query[key]}T00:00:00.000+05:30`);
  }
  if (range.from && range.to && range.from > range.to) return { error: 'The from date must not be after the to date.' };
  const createdAt = {};
  if (range.from) createdAt.$gte = range.from;
  if (range.to) {
    const indiaEndOfDay = new Date(`${query.to}T23:59:59.999+05:30`);
    if (Number.isNaN(indiaEndOfDay.getTime())) return { error: 'to must be a valid calendar date.' };
    createdAt.$lte = indiaEndOfDay;
  }
  return { filter: Object.keys(createdAt).length ? { createdAt } : {} };
};

const earningDto = (earning) => ({
  _id: String(earning._id), providerId: String(earning.providerId),
  bookingId: String(earning.bookingId), paymentId: String(earning.paymentId),
  invoiceId: earning.invoiceId ? String(earning.invoiceId) : null,
  grossAmountPaise: earning.grossAmountPaise,
  commissionRateBps: earning.commissionRateBps,
  commissionAmountPaise: earning.commissionAmountPaise,
  netProviderAmountPaise: earning.netProviderAmountPaise,
  currency: earning.currency, paymentMethod: earning.paymentMethod,
  status: earning.status, settlement: earning.settlement,
  reversal: earning.reversal, createdAt: earning.createdAt, updatedAt: earning.updatedAt
});

const getProviderFilter = async (req, res, next) => {
  try {
    const dateRange = parseDateRange(req.query);
    if (dateRange.error) {
      res.status(400).json({ success: false, message: dateRange.error });
      return null;
    }
    await reconcileProviderEarnings(req.user._id);
    return { filter: { providerId: req.user._id, ...dateRange.filter } };
  } catch (error) { return next(error); }
};

const getEarningsSummary = async (req, res, next) => {
  try {
    const result = await getProviderFilter(req, res, next);
    if (!result) return;
    const [summary = {}] = await ProviderEarning.aggregate([
      { $match: result.filter },
      { $group: {
        _id: null,
        grossRevenuePaise: { $sum: { $cond: [{ $ne: ['$status', 'reversed'] }, '$grossAmountPaise', 0] } },
        commissionTotalPaise: { $sum: { $cond: [{ $ne: ['$status', 'reversed'] }, '$commissionAmountPaise', 0] } },
        netEarningsPaise: { $sum: { $cond: [{ $ne: ['$status', 'reversed'] }, '$netProviderAmountPaise', 0] } },
        pendingSettlementPaise: { $sum: { $cond: [{ $eq: ['$status', 'pending_settlement'] }, '$netProviderAmountPaise', 0] } },
        settledEarningsPaise: { $sum: { $cond: [{ $eq: ['$status', 'settled'] }, '$netProviderAmountPaise', 0] } },
        reversedGrossPaise: { $sum: { $cond: [{ $eq: ['$status', 'reversed'] }, '$grossAmountPaise', 0] } },
        reversedNetPaise: { $sum: { $cond: [{ $eq: ['$status', 'reversed'] }, '$netProviderAmountPaise', 0] } },
        completedPaidJobsCount: { $sum: { $cond: [{ $ne: ['$status', 'reversed'] }, 1, 0] } }
      } }
    ]);
    return res.json({ success: true, data: { summary: {
      grossRevenuePaise: summary.grossRevenuePaise || 0,
      commissionTotalPaise: summary.commissionTotalPaise || 0,
      netEarningsPaise: summary.netEarningsPaise || 0,
      pendingSettlementPaise: summary.pendingSettlementPaise || 0,
      settledEarningsPaise: summary.settledEarningsPaise || 0,
      reversedGrossPaise: summary.reversedGrossPaise || 0,
      reversedNetPaise: summary.reversedNetPaise || 0,
      completedPaidJobsCount: summary.completedPaidJobsCount || 0,
      currency: 'INR'
    } } });
  } catch (error) { return next(error); }
};

const listEarnings = async (req, res, next) => {
  try {
    const result = await getProviderFilter(req, res, next);
    if (!result) return;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [earnings, total] = await Promise.all([
      ProviderEarning.find(result.filter).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      ProviderEarning.countDocuments(result.filter)
    ]);
    return res.json({ success: true, data: { earnings: earnings.map(earningDto), pagination: { page, limit, total, pages: Math.ceil(total / limit) } } });
  } catch (error) { return next(error); }
};

const getEarning = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid earning ID.' });
    const earning = await ProviderEarning.findOne({ _id: req.params.id, providerId: req.user._id }).lean();
    if (!earning) return res.status(404).json({ success: false, message: 'Earning not found.' });
    return res.json({ success: true, data: { earning: earningDto(earning) } });
  } catch (error) { return next(error); }
};

const recordSettlement = async (req, res, next) => {
  try {
    const { verifierIds } = validatePaymentConfig();
    if (!verifierIds.includes(String(req.user._id).toLowerCase())) return res.status(403).json({ success: false, message: 'This account is not authorized to record settlements.' });
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid earning ID.' });
    const reference = typeof req.body?.settlementReference === 'string' ? req.body.settlementReference.trim() : '';
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (reference.length < 3 || reference.length > 120) return res.status(400).json({ success: false, message: 'A settlement reference between 3 and 120 characters is required.' });
    if (note.length < 3 || note.length > 500) return res.status(400).json({ success: false, message: 'A settlement note between 3 and 500 characters is required.' });
    const existing = await ProviderEarning.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Earning not found.' });
    if (existing.status === 'settled') {
      if (existing.settlement?.reference === reference) return res.json({ success: true, message: 'Settlement record already exists. No transfer was initiated.', data: { earning: earningDto(existing) } });
      return res.status(409).json({ success: false, message: 'This earning already has a different settlement record.' });
    }
    if (existing.status !== 'pending_settlement') return res.status(409).json({ success: false, message: 'Reversed earnings cannot be recorded as settled.' });
    const updated = await ProviderEarning.findOneAndUpdate(
      { _id: existing._id, status: 'pending_settlement' },
      { $set: { status: 'settled', settlement: { reference, recordedBy: req.user._id, recordedAt: new Date(), note } } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(409).json({ success: false, message: 'Earning state changed. Refresh and retry.' });
    return res.json({ success: true, message: 'Settlement record saved. This records authorized confirmation only; no bank transfer was initiated.', data: { earning: earningDto(updated) } });
  } catch (error) { return next(error); }
};

module.exports = { getEarningsSummary, listEarnings, getEarning, recordSettlement, parseDateRange };
