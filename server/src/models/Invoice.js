const mongoose = require('mongoose');

const partySnapshotSchema = new mongoose.Schema({
  name: { type: String, required: true, immutable: true },
  email: { type: String, default: '', immutable: true },
  phone: { type: String, default: '', immutable: true },
  role: { type: String, enum: ['customer', 'provider'], required: true, immutable: true },
  serviceCategory: { type: String, default: '', immutable: true },
  serviceArea: { type: String, default: '', immutable: true },
  address: { type: String, default: '', immutable: true }
}, { _id: false });

const invoiceSchema = new mongoose.Schema({
  invoiceNumber: { type: String, required: true, immutable: true, unique: true, index: true },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, immutable: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', required: true, immutable: true, unique: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, immutable: true },
  snapshot: {
    service: {
      name: { type: String, required: true, immutable: true },
      category: { type: String, required: true, immutable: true },
      description: { type: String, default: '', immutable: true }
    },
    customer: { type: partySnapshotSchema, required: true, immutable: true },
    provider: { type: partySnapshotSchema, required: true, immutable: true },
    serviceAddress: { type: String, default: '', immutable: true },
    priceBreakdown: {
      proposalVersion: { type: Number, required: true, immutable: true },
      laborPaise: { type: Number, required: true, immutable: true },
      materialPaise: { type: Number, required: true, immutable: true },
      additionalPaise: { type: Number, required: true, immutable: true },
      discountPaise: { type: Number, required: true, immutable: true },
      totalPaise: { type: Number, required: true, immutable: true },
      additionalDescription: { type: String, default: '', immutable: true },
      acceptedAt: { type: Date, required: true, immutable: true }
    }
  },
  currency: { type: String, enum: ['INR'], required: true, default: 'INR', immutable: true },
  totalAmountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger, immutable: true },
  paymentMethod: { type: String, enum: ['cash', 'upi', 'razorpay'], required: true, immutable: true },
  paymentStatusAtIssuance: { type: String, enum: ['paid'], required: true, immutable: true },
  issuedAt: { type: Date, required: true, default: Date.now, immutable: true },
  status: { type: String, enum: ['issued', 'void'], default: 'issued', required: true, immutable: true }
}, { timestamps: true, strict: 'throw' });

invoiceSchema.index({ customerId:  1, issuedAt: -1 });
invoiceSchema.index({ providerId: 1, issuedAt: -1 });
invoiceSchema.index({ bookingId: 1 });

module.exports = mongoose.model('Invoice', invoiceSchema);
