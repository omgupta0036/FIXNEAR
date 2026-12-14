const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema({
  recipientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  bookingId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Booking',
    required: true
  },
  dedupeKey: { type: String, trim: true },
  type: {
    type: String,
    enum: [
      'new_booking_request',
      'booking_accepted',
      'booking_rejected',
      'provider_on_the_way',
      'work_started',
      'work_completed',
      'booking_cancelled',
      'reschedule_requested',
      'reschedule_accepted',
      'reschedule_rejected',
      'provider_arrived',
      'payment_verification_pending',
      'payment_received',
      'payment_failed',
      'payment_refunded',
      'price_proposed',
      'price_revision_requested',
      'price_final_accepted',
      'message_received'
    ],
    required: true
  },
  title: { type: String, required: true, trim: true, maxlength: 100 },
  message: { type: String, required: true, trim: true, maxlength: 300 },
  isRead: { type: Boolean, default: false, index: true },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, { versionKey: false });

notificationSchema.index({ recipientId: 1, createdAt: -1 });
notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, sparse: true, name: 'notification_dedupe_unique' });

module.exports = mongoose.model('Notification', notificationSchema);
