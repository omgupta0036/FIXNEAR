const mongoose = require('mongoose');

const settlementSchema = new mongoose.Schema({
  reference: { type: String, trim: true, maxlength: 120, default: '' },
  recordedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  recordedAt: { type: Date, default: null },
  note: { type: String, trim: true, maxlength: 500, default: '' }
}, { _id: false });

const reversalSchema = new mongoose.Schema({
  reason: { type: String, trim: true, maxlength: 500, default: '' },
  reversedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  reversedAt: { type: Date, default: null },
  previousStatus: { type: String, enum: ['pending_settlement', 'settled'], default: null },
  settlementReference: { type: String, default: '' }
}, { _id: false });

const providerEarningSchema = new mongoose.Schema({
  providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, immutable: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true, immutable: true },
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', default: null },
  grossAmountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  commissionRateBps: { type: Number, required: true, min: 0, max: 10000, validate: Number.isSafeInteger, immutable: true },
  commissionAmountPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
  netProviderAmountPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger, immutable: true },
  paymentMethod: { type: String, enum: ['cash', 'upi', 'razorpay'], required: true, immutable: true },
  currency: { type: String, enum: ['INR'], required: true, default: 'INR', immutable: true },
  status: { type: String, enum: ['pending_settlement', 'settled', 'reversed'], default: 'pending_settlement', required: true },
  settlement: { type: settlementSchema, default: () => ({}) },
  reversal: { type: reversalSchema, default: () => ({}) }
}, { timestamps: true, strict: 'throw' });

providerEarningSchema.index({ paymentId: 1 }, { unique: true, name: 'one_provider_earning_per_payment' });
providerEarningSchema.index({ providerId: 1, createdAt: -1 });
providerEarningSchema.index({ providerId: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model('ProviderEarning', providerEarningSchema);
