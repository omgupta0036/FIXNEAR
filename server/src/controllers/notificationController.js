const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { notificationDto } = require('../services/bookingNotificationService');

const isObjectId = (value) => /^[a-f\d]{24}$/i.test(String(value)) && mongoose.Types.ObjectId.isValid(value);

const getNotifications = async (req, res, next) => {
  try {
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ recipientId: req.user._id })
        .sort({ createdAt: -1, _id: -1 })
        .limit(limit)
        .select('_id bookingId type title message isRead createdAt')
        .lean(),
      Notification.countDocuments({ recipientId: req.user._id, isRead: false })
    ]);
    return res.status(200).json({
      success: true,
      data: { notifications: notifications.map(notificationDto), unreadCount }
    });
  } catch (error) {
    return next(error);
  }
};

const markNotificationRead = async (req, res, next) => {
  try {
    if (!isObjectId(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid notification ID.' });
    }
    let notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipientId: req.user._id, isRead: false },
      { $set: { isRead: true } },
      { new: true }
    ).select('_id bookingId type title message isRead createdAt').lean();
    const changed = Boolean(notification);
    if (!notification) notification = await Notification.findOne({ _id: req.params.id, recipientId: req.user._id }).select('_id bookingId type title message isRead createdAt').lean();
    if (!notification) return res.status(404).json({ success: false, message: 'Notification not found.' });
    const unreadCount = await Notification.countDocuments({ recipientId: req.user._id, isRead: false });
    return res.status(200).json({ success: true, data: { notification: notificationDto(notification), changed: Boolean(changed), unreadCount } });
  } catch (error) {
    return next(error);
  }
};

const markAllNotificationsRead = async (req, res, next) => {
  try {
    const result = await Notification.updateMany(
      { recipientId: req.user._id, isRead: false },
      { $set: { isRead: true } }
    );
    const unreadCount = await Notification.countDocuments({ recipientId: req.user._id, isRead: false });
    return res.status(200).json({ success: true, data: { modifiedCount: result.modifiedCount, unreadCount } });
  } catch (error) {
    return next(error);
  }
};

module.exports = { getNotifications, markNotificationRead, markAllNotificationsRead };
