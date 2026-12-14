const Conversation = require('../models/Conversation');
const Booking = require('../models/Booking');
const Message = require('../models/Message');
const Notification = require('../models/Notification');
const User = require('../models/User');
const { validId, participantQuery, getOrCreateConversation, createMessage, messageDto, conversationDto } = require('../services/conversationService');

const participantInfo = async (ids) => User.find({ _id: { $in: ids } }).select('_id name avatar profilePhoto photoUrl role').lean();
const enrichConversations = async (conversations, user) => {
  const userIds = [...new Set(conversations.flatMap((conversation) => [String(conversation.customerId), String(conversation.providerId)]))];
  const bookingIds = conversations.map((conversation) => conversation.bookingId);
  const [users, bookings] = await Promise.all([
    participantInfo(userIds),
    Booking.find({ _id: { $in: bookingIds } }).select('_id serviceName serviceCategory status scheduledDate').lean()
  ]);
  const userMap = new Map(users.map((item) => [String(item._id), item]));
  const bookingMap = new Map(bookings.map((item) => [String(item._id), item]));
  return conversations.map((conversation) => {
    const otherId = String(conversation.customerId) === String(user._id) ? conversation.providerId : conversation.customerId;
    return { ...conversationDto(conversation, user), participant: userMap.get(String(otherId)) || null, booking: bookingMap.get(String(conversation.bookingId)) || null };
  });
};

const listConversations = async (req, res, next) => {
  try {
    const conversations = await Conversation.find({ ...participantQuery(req.user._id) }).sort({ lastMessageAt: -1, updatedAt: -1 }).limit(100).lean();
    return res.json({ success: true, data: { conversations: await enrichConversations(conversations, req.user) } });
  } catch (error) { return next(error); }
};

const openConversation = async (req, res, next) => {
  try {
    const result = await getOrCreateConversation(req.body?.bookingId, req.user);
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    const [conversation] = await enrichConversations([result.conversation.toObject()], req.user);
    return res.status(200).json({ success: true, data: { conversation } });
  } catch (error) { return next(error); }
};

const listMessages = async (req, res, next) => {
  try {
    if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
    const conversation = await Conversation.findOne({ _id: req.params.id, ...participantQuery(req.user._id) });
    if (!conversation) return res.status(404).json({ success: false, message: 'Conversation not found.' });
    const before = req.query.before ? new Date(req.query.before) : null;
    if (req.query.before && (!before || Number.isNaN(before.getTime()))) return res.status(400).json({ success: false, message: 'Invalid message cursor.' });
    const unreadField = String(conversation.customerId) === String(req.user._id) ? 'customerUnreadCount' : 'providerUnreadCount';
    await Message.updateMany({ conversationId: conversation._id, receiverId: req.user._id, readAt: null }, { $set: { readAt: new Date() } });
    await Conversation.updateOne({ _id: conversation._id, ...participantQuery(req.user._id) }, { $set: { [unreadField]: 0 } });
    await Notification.updateMany({ recipientId: req.user._id, bookingId: conversation.bookingId, type: 'message_received', isRead: false }, { $set: { isRead: true } });
    req.app.get('io')?.to(`user_${req.user._id}`).emit('messages:read', { conversationId: String(conversation._id) });
    const filter = { conversationId: conversation._id, ...(before ? { createdAt: { $lt: before } } : {}) };
    const messages = await Message.find(filter).sort({ createdAt: -1, _id: -1 }).limit(50).lean();
    return res.json({ success: true, data: { messages: messages.reverse().map(messageDto), hasMore: messages.length === 50 } });
  } catch (error) { return next(error); }
};

const sendMessage = async (req, res, next) => {
  try {
    const result = await createMessage({ conversationId: req.params.id, user: req.user, text: req.body?.text, clientMessageId: req.body?.clientMessageId, io: req.app.get('io') });
    if (result.error) return res.status(result.status).json({ success: false, message: result.error });
    return res.status(result.duplicate ? 200 : 201).json({ success: true, data: { message: messageDto(result.message), duplicate: result.duplicate } });
  } catch (error) { return next(error); }
};

module.exports = { listConversations, openConversation, listMessages, sendMessage };
