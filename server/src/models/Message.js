const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  conversationId: { type: mongoose.Schema.Types.ObjectId, ref: 'Conversation', required: true },
  senderId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  receiverId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  text: { type: String, required: true, trim: true, minlength: 1, maxlength: 4000 },
  clientMessageId: { type: String, required: true, maxlength: 80 },
  readAt: { type: Date, default: null }
}, { timestamps: true });

messageSchema.index({ conversationId:  1, createdAt: 1, _id: 1 });
messageSchema.index({ senderId: 1, clientMessageId: 1 }, { unique: true, name: 'uniq_sender_client_message' });

module.exports = mongoose.model('Message', messageSchema);
