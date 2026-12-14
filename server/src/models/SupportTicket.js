const mongoose = require('mongoose');

const supportReplySchema = new mongoose.Schema({
  authorRole: { type: String, enum: ['support', 'customer', 'provider'], required: true },
  message: { type: String, trim: true, maxlength: 4000, required: true },
  createdAt: { type: Date, default: Date.now, immutable: true }
}, { _id: true });

const supportTicketSchema = new mongoose.Schema({
  ticketNumber: { type: String, required: true, unique: true, immutable: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  userRole: { type: String, enum: ['customer', 'provider'], required: true, immutable: true },
  bookingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Booking', default: null },
  category: { type: String, enum: ['booking', 'provider', 'tracking', 'pricing', 'payment', 'refund', 'account', 'technical', 'general'], required: true },
  description: { type: String, trim: true, maxlength: 2000, required: true },
  status: { type: String, enum: ['open', 'in_progress', 'resolved', 'closed'], default: 'open', index: true },
  replies: { type: [supportReplySchema], default: [] }
}, { timestamps: true });

supportTicketSchema.index({ userId: 1, createdAt: -1 });

module.exports = mongoose.model('SupportTicket', supportTicketSchema);
