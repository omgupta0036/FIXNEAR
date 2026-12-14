const mongoose = require('mongoose');

const razorpayAttemptSchema = new mongoose.Schema({
  amount: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  currency: { type: String, enum: ['INR'], required: true, default: 'INR' },
  razorpayOrderId: { type: String, default: '' },
  razorpayPaymentId: { type: String, default: '' },
  status: { type: String, enum: ['creating', 'pending', 'authorized', 'captured', 'failed', 'unknown'], required: true },
  failedAt: { type: Date, default: null },
  authorizedAt: { type: Date, default: null },
  capturedAt: { type: Date, default: null },
  signatureVerifiedAt: { type: Date, default: null },
  lastErrorAt: { type: Date, default: null }
}, { timestamps: true });

const paymentSchema = new mongoose.Schema({
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  // Integer paise. New records use the customer-accepted final price. Existing
  // records without amountBasis remain legacy hourly-rate references.
  amount: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  amountBasis: { type: String, enum: ['accepted_final_price', 'legacy_hourly_rate_reference'] },
  currency: { type: String, enum: ['INR'], default: 'INR', required: true },
  paymentMethod: { type: String, enum: ['cash', 'upi', 'razorpay'], required: true },
  paymentStatus: { type: String, enum: ['pending', 'verification_pending', 'paid', 'failed', 'refunded'], default: 'pending', required: true, index: true },
  transactionReferenceId: { type: String, trim: true, maxlength: 100, default: '' },
  razorpayOrderId: { type: String, default: undefined, select: false },
  razorpayPaymentId: { type: String, default: undefined, select: false },
  razorpaySignatureVerifiedAt: { type: Date, default: null, select: false },
  razorpayCapturedAt: { type: Date, default: null, select: false },
  razorpayOrderCreatedAt: { type: Date, default: null, select: false },
  razorpayOrderLockToken: { type: String, default: '', select: false },
  razorpayOrderLockUntil: { type: Date, default: null, select: false },
  // Append-only attempt history. Top-level Razorpay fields remain as a
  // compatibility mirror of the current attempt for existing invoice/earning code.
  razorpayAttempts: { type: [razorpayAttemptSchema], default: [] },
  currentRazorpayAttemptId: { type: mongoose.Schema.Types.ObjectId, default: null, select: false },
  verification: {
    referenceSubmittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    referenceSubmittedAt: { type: Date, default: null },
    confirmedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    confirmedAt: { type: Date, default: null },
    verifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    verifiedAt: { type: Date, default: null },
    note: { type: String, trim: true, maxlength: 500, default: '' }
  }
}, { timestamps: true });

// Keep this name aligned with the existing Atlas index. The key and unique
// constraint are unchanged; a different name makes createIndexes fail with
// IndexOptionsConflict on databases that already have bookingId_1.
paymentSchema.index({ bookingId: 1 }, { unique: true, name: 'bookingId_1' });
paymentSchema.index({ customerId: 1, createdAt: -1 });
paymentSchema.index({ providerId: 1, createdAt: -1 });
paymentSchema.index({ razorpayOrderId: 1 }, { unique: true, sparse: true, name: 'unique_razorpay_order' });
paymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, sparse: true, name: 'unique_razorpay_payment' });

module.exports = mongoose.model('Payment', paymentSchema);
