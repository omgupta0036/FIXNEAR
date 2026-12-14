const mongoose = require('mongoose');

const conversationSchema = new mongoose.Schema({
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', required: true, unique: true },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  providerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  lastMessage: { type: String, default: '', maxlength: 180 },
  lastMessageAt: { type: Date, default: null },
  customerUnreadCount: { type: Number, default: 0, min: 0 },
  providerUnreadCount: { type: Number, default: 0, min: 0 },
  status: { type: String, enum: ['open', 'closed'], default: 'open' }
}, { timestamps: true });

conversationSchema.index({ customerId: 1, lastMessageAt: -1 });
conversationSchema.index({ providerId: 1, lastMessageAt: -1 });

module.exports = mongoose.model('Conversation', conversationSchema);
