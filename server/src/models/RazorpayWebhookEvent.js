const mongoose = require('mongoose');

const webhookEventSchema = new mongoose.Schema({
  eventId: { type: String, required: true, immutable: true },
  eventType: { type: String, required: true, immutable: true },
  payloadHash: { type: String, required: true, immutable: true },
  paymentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Payment', default: null },
  status: { type: String, enum: ['processing', 'processed', 'ignored', 'failed'], default: 'processing' },
  attempts: { type: Number, default: 1, min: 1 },
  processedAt: { type: Date, default: null }
}, { timestamps: true });

webhookEventSchema.index({ eventId: 1 }, { unique: true, name: 'unique_razorpay_webhook_event' });
module.exports = mongoose.model('RazorpayWebhookEvent', webhookEventSchema);
