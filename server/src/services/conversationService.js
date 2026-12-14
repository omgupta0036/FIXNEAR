const mongoose = require('mongoose');
const Booking = require('../models/Booking');
const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const { createAndEmitBookingNotification } = require('./bookingNotificationService');

const validId = (id) => /^[a-f\d]{24}$/i.test(String(id || '')) && mongoose.Types.ObjectId.isValid(id);
const participantQuery = (userId) => ({ $or: [{ customerId: userId }, { providerId: userId }] });

const getOrCreateConversation = async (bookingId, user) => {
  if (!validId(bookingId)) return { error: 'Invalid booking ID.', status: 400 };
  const booking = await Booking.findOne({ _id: bookingId, $or: [{ customer: user._id }, { provider: user._id }] }).select('_id customer provider').lean();
  if (!booking) return { error: 'Conversation is available only to the customer and assigned provider.', status: 404 };
  const filter = { bookingId: booking._id };
  const update = { $setOnInsert: { bookingId: booking._id, customerId: booking.customer, providerId: booking.provider } };
  try {
    const conversation = await Conversation.findOneAndUpdate(filter, update, { upsert: true, new: true, setDefaultsOnInsert: true });
    return { conversation };
  } catch (error) {
    if (error.code !== 11000) throw error;
    const conversation = await Conversation.findOne(filter);
    if (conversation && [String(conversation.customerId), String(conversation.providerId)].includes(String(user._id))) return { conversation };
    return { error: 'Conversation is unavailable.', status: 404 };
  }
};

const createMessage = async ({ conversationId, user, text, clientMessageId, io }) => {
  if (!validId(conversationId)) return { error: 'Invalid conversation ID.', status: 400 };
  if (typeof text !== 'string' || !text.trim() || text.trim().length > 4000) return { error: 'Message must contain 1 to 4000 characters.', status: 400 };
  if (typeof clientMessageId !== 'string' || !/^[a-zA-Z0-9:_-]{8,80}$/.test(clientMessageId)) return { error: 'A valid client message ID is required.', status: 400 };
  const conversation = await Conversation.findOne({ _id: conversationId, ...participantQuery(user._id), status: 'open' });
  if (!conversation) return { error: 'Conversation not found or closed.', status: 404 };
  const senderId = user._id;
  const isCustomer = String(senderId) === String(conversation.customerId);
  const receiverId = isCustomer ? conversation.providerId : conversation.customerId;
  let message;
  let duplicate = false;
  try {
    message = await Message.create({ conversationId: conversation._id, senderId, receiverId, text: text.trim(), clientMessageId });
  } catch (error) {
    if (error.code !== 11000) throw error;
    message = await Message.findOne({ senderId, clientMessageId });
    if (!message || String(message.conversationId) !== String(conversation._id)) return { error: 'Message ID has already been used.', status: 409 };
    duplicate = true;
  }
  let updated;
  if (!duplicate) {
    const update = { $set: { lastMessage: text.trim().slice(0, 180), lastMessageAt: message.createdAt }, $inc: { [isCustomer ? 'providerUnreadCount' : 'customerUnreadCount']: 1 } };
    updated = await Conversation.findOneAndUpdate({ _id: conversation._id, ...participantQuery(user._id) }, update, { new: true });
  } else {
    updated = await Conversation.findById(conversation._id);
  }
  // Persist the recipient notification before any real-time message event. The
  // message ID makes retries idempotent if delivery previously failed midway.
  await createAndEmitBookingNotification({
    recipientId: receiverId,
    bookingId: conversation.bookingId,
    type: 'message_received',
    title: `New message from ${user.name || (isCustomer ? 'your customer' : 'your provider')}`,
    message: 'You received a new message about your booking.',
    io,
    dedupeKey: `message:${message._id}:received`
  });
  if (!duplicate && io) {
    const dto = messageDto(message);
    io.to(`conversation_${conversation._id}`).emit('messages:new', { conversationId: String(conversation._id), message: dto });
    io.to(`user_${receiverId}`).emit('messages:conversation', conversationDto(updated, { _id: receiverId }));
    io.to(`user_${senderId}`).emit('messages:conversation', conversationDto(updated, { _id: senderId }));
  }
  return { message, conversation, duplicate };
};

const messageDto = (message) => ({ _id: String(message._id), conversationId: String(message.conversationId), senderId: String(message.senderId), receiverId: String(message.receiverId), text: message.text, createdAt: message.createdAt, readAt: message.readAt || null, clientMessageId: message.clientMessageId });
const conversationDto = (conversation, user) => {
  const isCustomer = String(conversation.customerId) === String(user._id);
  return { _id: String(conversation._id), bookingId: String(conversation.bookingId), customerId: String(conversation.customerId), providerId: String(conversation.providerId), lastMessage: conversation.lastMessage, lastMessageAt: conversation.lastMessageAt, unreadCount: isCustomer ? conversation.customerUnreadCount : conversation.providerUnreadCount, status: conversation.status };
};

module.exports = { validId, participantQuery, getOrCreateConversation, createMessage, messageDto, conversationDto };
