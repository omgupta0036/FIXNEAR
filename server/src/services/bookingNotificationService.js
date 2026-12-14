const Notification = require('../models/Notification');
const Booking = require('../models/Booking');
const User = require('../models/User');
const { getEmailProvider } = require('../config/otpProviders');
const { sendBookingEmail } = require('./emailService');

const EMAIL_NOTIFICATION_TYPES = new Set([
  'booking_created', 'new_booking_request', 'booking_accepted', 'booking_rejected', 'booking_cancelled',
  'provider_on_the_way', 'provider_arrived', 'work_started', 'work_completed',
  'reschedule_requested', 'reschedule_accepted', 'reschedule_rejected',
  'price_proposed', 'price_revision_requested', 'price_final_accepted'
]);

const deliverBookingEmail = async ({ recipientId, bookingId, type, title, message }) => {
  // Booking email delivery is enabled when Brevo is explicitly selected. Keep
  // existing Resend OTP behavior and development mock behavior independent.
  if (getEmailProvider() !== 'brevo_smtp' || !EMAIL_NOTIFICATION_TYPES.has(type)) return;

  const [recipient, booking] = await Promise.all([
    User.findById(recipientId).select('name email').lean(),
    Booking.findById(bookingId).select('serviceName serviceCategory scheduledDate timeSlot acceptedPrice').lean()
  ]);
  if (!recipient?.email || !booking) return;

  const service = booking.serviceName || String(booking.serviceCategory || 'Home service').replaceAll('_', ' ');
  const scheduledDate = booking.scheduledDate
    ? new Intl.DateTimeFormat('en-IN', { dateStyle: 'long', timeZone: 'Asia/Kolkata' }).format(new Date(booking.scheduledDate))
    : '';
  await sendBookingEmail({
    to: recipient.email,
    title,
    message,
    bookingId: String(bookingId),
    service,
    scheduledDate,
    timeSlot: booking.timeSlot,
    amountPaise: booking.acceptedPrice?.amountPaise
  });
};

const queueBookingEmail = (details) => {
  deliverBookingEmail(details).catch((error) => {
    const category = error?.code === 'BREVO_DELIVERY_FAILED' ? 'provider-rejected' : 'delivery-error';
    console.error(`[Email] Booking email failed (${details.type}, ${category}).`);
  });
};

const notificationDto = (notification) => ({
  _id: String(notification._id),
  bookingId: String(notification.bookingId),
  type: notification.type,
  title: notification.title,
  message: notification.message,
  isRead: notification.isRead,
  createdAt: notification.createdAt
});

const createAndEmitBookingNotification = async ({ recipientId, bookingId, type, title, message, io, dedupeKey }) => {
  const stableDedupeKey = dedupeKey || `${bookingId}:${type}`;
  let notification;
  try {
    notification = await Notification.create({ recipientId, bookingId, type, title, message, dedupeKey: stableDedupeKey });
  } catch (error) {
    // The event-specific dedupe key makes retries idempotent. A duplicate is
    // already persisted, so do not emit a second real-time event.
    if (error.code !== 11000) throw error;
    return { notification: await Notification.findOne({ dedupeKey: stableDedupeKey }), created: false };
  }

  const dto = notificationDto(notification);
  if (io) io.to(`user_${recipientId}`).emit('notification:new', dto);
  queueBookingEmail({ recipientId, bookingId, type, title, message });
  return { notification, created: true };
};

module.exports = { createAndEmitBookingNotification, notificationDto, queueBookingEmail };
