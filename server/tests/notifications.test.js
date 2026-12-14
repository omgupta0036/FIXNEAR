process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.EMAIL_PROVIDER = 'brevo_smtp';
process.env.BREVO_SMTP_HOST = 'smtp-relay.brevo.com';
process.env.BREVO_SMTP_PORT = '587';
process.env.BREVO_SMTP_USER = 'smtp-test-user@example.test';
process.env.BREVO_SMTP_KEY = 'smtp-test-key';
process.env.BREVO_SENDER_EMAIL = 'verified-sender@example.test';
process.env.BREVO_SENDER_NAME = 'FixNear';
process.env.DEV_OTP_ACCESS_KEY = 'notification-test-only-access-key-32-chars';
process.env.JWT_SECRET = 'notification-test-only-jwt-secret-32chars';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { io: socketClient } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const nodemailer = require('nodemailer');
const originalCreateTransport = nodemailer.createTransport;
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Notification = require('../src/models/Notification');
const { createAndEmitBookingNotification } = require('../src/services/bookingNotificationService');
const emailService = require('../src/services/emailService');

const deliveredEmails = [];
const failedEmailRecipients = new Set();
let smtpVerifyCalls = 0;
nodemailer.createTransport = () => ({
  async verify() { smtpVerifyCalls += 1; return true; },
  async sendMail(message) {
    if (failedEmailRecipients.has(message.to)) throw Object.assign(new Error('Mock SMTP outage'), { code: 'ETIMEDOUT' });
    deliveredEmails.push(message);
    return { accepted: [message.to], rejected: [] };
  },
  close() {}
});

let mongod;
let server;
let ioServer;
let uri;
const sockets = [];
let checks = 0;
let passed = 0;

const check = (label, condition) => {
  checks += 1;
  assert.ok(condition, label);
  passed += 1;
  console.log(`[PASS] ${label}`);
};

const request = async (path, { method = 'GET', token, body } = {}) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
};

const connect = async (token) => {
  const socket = socketClient(`http://127.0.0.1:${server.address().port}`, {
    autoConnect: false,
    reconnection: false,
    transports: ['websocket'],
    auth: { token }
  });
  sockets.push(socket);
  const result = new Promise((resolve) => {
    socket.once('connect', () => resolve(true));
    socket.once('connect_error', () => resolve(false));
  });
  socket.connect();
  return { socket, connected: await result };
};

const createBooking = async (customerToken, providerId) => request('/api/bookings', {
  method: 'POST',
  token: customerToken,
  body: {
    providerId,
    serviceCategory: 'plumber',
    problemDescription: 'Repair the leaking kitchen sink pipe.',
    address: 'Private service address',
    longitude: 77.209,
    latitude: 28.614,
    scheduledDate: new Date(Date.now() + 86400000).toISOString(),
    timeSlot: '09:00 AM - 11:00 AM',
    emergency: false
  }
});

const setStatus = (bookingId, token, status, rejectionReason) => request(status === 'cancelled' ? `/api/bookings/${bookingId}/cancel` : `/api/bookings/${bookingId}/status`, {
  method: 'PATCH',
  token,
  body: status === 'cancelled' ? { cancellationReason: 'Customer no longer needs the service.' } : { status, ...(rejectionReason ? { rejectionReason } : {}) }
});

const run = async () => {
  mongod = await MongoMemoryServer.create();
  uri = mongod.getUri('fixnear_notifications_test');
  process.env.MONGO_URI = uri;
  const { server: appServer, io, startServer } = require('../server');
  server = appServer;
  ioServer = io;
  await startServer();
  check('Backend startup validates Brevo settings without requiring an SMTP connection', smtpVerifyCalls === 0);
  await Promise.all([Notification.init(), Booking.init(), User.init()]);

  const customer = await User.create({ name: 'Notify Customer', email: 'notify-customer@test.fixnear', password: 'TestPass123!', phone: '9876502101', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const provider = await User.create({ name: 'Notify Provider', email: 'notify-provider@test.fixnear', password: 'TestPass123!', phone: '9876502102', role: 'provider', serviceCategory: 'plumber', hourlyRate: 750, isAvailable: true, emailVerified: true, phoneVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Notify Outsider', email: 'notify-outsider@test.fixnear', password: 'TestPass123!', phone: '9876502103', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const login = async (email) => {
    const result = await request('/api/auth/login', { method: 'POST', body: { email, password: 'TestPass123!' } });
    assert.equal(result.status, 200);
    return result.body.data.token;
  };
  const customerToken = await login(customer.email);
  const providerToken = await login(provider.email);
  const outsiderToken = await login(outsider.email);
  const customerSocket = await connect(customerToken);
  const providerSocket = await connect(providerToken);
  const outsiderSocket = await connect(outsiderToken);
  check('Authenticated customer/provider sockets connect for notification delivery', customerSocket.connected && providerSocket.connected && outsiderSocket.connected);

  let providerNewCount = 0;
  let customerAcceptedCount = 0;
  let outsiderNotificationCount = 0;
  providerSocket.socket.on('notification:new', (notification) => { if (notification.type === 'new_booking_request') providerNewCount += 1; });
  customerSocket.socket.on('notification:new', (notification) => { if (notification.type === 'booking_accepted') customerAcceptedCount += 1; });
  outsiderSocket.socket.on('notification:new', () => { outsiderNotificationCount += 1; });

  const newBooking = await createBooking(customerToken, String(provider._id));
  const bookingId = newBooking.body.booking?._id;
  await new Promise((resolve) => setTimeout(resolve, 100));
  const providerNotification = await Notification.findOne({ bookingId, type: 'new_booking_request' });
  check('New booking persists a provider notification before socket delivery', newBooking.status === 201 && providerNotification?.recipientId.equals(provider._id) && providerNewCount === 1);
  check('Booking creation sends mocked Brevo emails to the actual customer and provider addresses',
    deliveredEmails.some((email) => email.to === provider.email && email.subject.includes('New booking request') && email.text.includes(String(bookingId))) &&
    deliveredEmails.some((email) => email.to === customer.email && email.subject.includes('booking request was sent') && email.text.includes(String(bookingId))));
  const emailsBeforeDuplicate = deliveredEmails.length;
  const duplicateNotification = await createAndEmitBookingNotification({
    recipientId: provider._id, bookingId, type: 'new_booking_request', title: 'New booking request', message: 'Duplicate event', io
  });
  await new Promise((resolve) => setTimeout(resolve, 25));
  check('Duplicate persisted booking notifications do not send duplicate emails', !duplicateNotification.created && deliveredEmails.length === emailsBeforeDuplicate);

  const providerList = await request('/api/notifications', { token: providerToken });
  check('Authenticated notification API returns the exact recipient unread count and no other recipient data', providerList.status === 200 && providerList.body.data.notifications.length === 1 && providerList.body.data.notifications[0]._id === String(providerNotification._id) && providerList.body.data.unreadCount === 1 && !providerList.body.data.notifications[0].recipientId);
  const unauthorizedRead = await request(`/api/notifications/${providerNotification._id}/read`, { method: 'PATCH', token: outsiderToken });
  check('User cannot mark another recipient notification as read', unauthorizedRead.status === 404 && !(await Notification.findById(providerNotification._id)).isRead);
  const invalidId = await request('/api/notifications/not-an-id/read', { method: 'PATCH', token: providerToken });
  check('Notification API rejects malformed IDs', invalidId.status === 400);
  const unauthenticatedList = await request('/api/notifications');
  check('Notification API requires JWT authentication', unauthenticatedList.status === 401);

  const bookingRoom = `booking_${bookingId}`;
  providerSocket.socket.emit('join_booking', bookingId);
  customerSocket.socket.emit('join_booking', bookingId);
  await new Promise((resolve) => setTimeout(resolve, 100));
  const providerServerSocket = ioServer.sockets.sockets.get(providerSocket.socket.id);
  const customerServerSocket = ioServer.sockets.sockets.get(customerSocket.socket.id);
  check('Booking participants may subscribe to their own booking room', providerServerSocket?.rooms.has(bookingRoom) && customerServerSocket?.rooms.has(bookingRoom));

  const accepted = await setStatus(bookingId, providerToken, 'accepted');
  await new Promise((resolve) => setTimeout(resolve, 100));
  const acceptedNotification = await Notification.findOne({ bookingId, type: 'booking_accepted' });
  check('Accepting a booking persists and delivers one customer notification across joined rooms', accepted.status === 200 && acceptedNotification?.recipientId.equals(customer._id) && customerAcceptedCount === 1 && outsiderNotificationCount === 0);
  check('Booking acceptance emails the actual customer after status persistence', deliveredEmails.some((email) => email.to === customer.email && email.subject.includes('Booking accepted') && email.text.includes(String(bookingId))));
  check('Multiple room memberships do not create duplicate booking notifications', await Notification.countDocuments({ bookingId, type: 'booking_accepted' }) === 1 && customerAcceptedCount === 1);

  const readOne = await request(`/api/notifications/${acceptedNotification._id}/read`, { method: 'PATCH', token: customerToken });
  const readAgain = await request(`/api/notifications/${acceptedNotification._id}/read`, { method: 'PATCH', token: customerToken });
  check('Mark-one-as-read is idempotent and returns the persisted unread count', readOne.status === 200 && readOne.body.data.notification.isRead && readOne.body.data.changed === true && readOne.body.data.unreadCount >= 0 && readAgain.status === 200 && readAgain.body.data.changed === false && (await Notification.findById(acceptedNotification._id)).isRead);

  await new Promise((resolve) => ioServer.close(resolve));
  delete require.cache[require.resolve('../server')];
  const restartedServerModule = require('../server');
  server = restartedServerModule.server;
  ioServer = restartedServerModule.io;
  await restartedServerModule.startServer();
  const afterReconnect = await request('/api/notifications', { token: providerToken });
  check('Persisted notifications remain available after restarting the backend server', afterReconnect.status === 200 && afterReconnect.body.data.notifications.some((item) => item._id === String(providerNotification._id)));

  const rejectedBooking = await createBooking(customerToken, String(provider._id));
  const rejectedId = rejectedBooking.body.booking._id;
  const rejected = await setStatus(rejectedId, providerToken, 'rejected', 'Unable to take this request.');
  check('Rejecting a booking creates a customer notification', rejected.status === 200 && await Notification.exists({ bookingId: rejectedId, recipientId: customer._id, type: 'booking_rejected' }));

  const cancelledBooking = await createBooking(customerToken, String(provider._id));
  const cancelledId = cancelledBooking.body.booking._id;
  const cancelled = await setStatus(cancelledId, customerToken, 'cancelled');
  check('Cancelling a booking notifies the other participant', cancelled.status === 200 && await Notification.exists({ bookingId: cancelledId, recipientId: provider._id, type: 'booking_cancelled' }));

  await setStatus(bookingId, providerToken, 'provider_on_the_way');
  await setStatus(bookingId, providerToken, 'in_progress');
  await setStatus(bookingId, providerToken, 'completed');
  check('On-the-way, work-started, and work-completed events create customer notifications',
    await Notification.countDocuments({ bookingId, recipientId: customer._id, type: { $in: ['provider_on_the_way', 'work_started', 'work_completed'] } }) === 3);

  const readAll = await request('/api/notifications/read-all', { method: 'PATCH', token: customerToken });
  const customerNotifications = await request('/api/notifications', { token: customerToken });
  check('Mark-all-as-read clears the authenticated user unread count', readAll.status === 200 && customerNotifications.body.data.unreadCount === 0 && customerNotifications.body.data.notifications.every((item) => item.isRead));
  const outsiderList = await request('/api/notifications', { token: outsiderToken });
  check('Other authenticated users cannot retrieve another user notification data', outsiderList.status === 200 && outsiderList.body.data.notifications.length === 0 && outsiderList.body.data.unreadCount === 0);

  failedEmailRecipients.add(provider.email);
  const mailFailureBooking = await createBooking(customerToken, String(provider._id));
  const mailFailureId = mailFailureBooking.body.booking._id;
  await new Promise((resolve) => setTimeout(resolve, 50));
  check('SMTP outage does not fail booking creation or prevent notification persistence',
    mailFailureBooking.status === 201 && await Notification.exists({ bookingId: mailFailureId, recipientId: provider._id, type: 'new_booking_request' }));

  console.log(`Notification integration summary: ${passed}/${checks} passed.`);
};

run().catch((error) => {
  const detail = String(error.message || '').replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[redacted database URI]').split('\n')[0];
  console.error('[FAIL] Notification integration suite failed:', error.name, error.code || '', error.causeCode || '', detail);
  process.exitCode = 1;
}).finally(async () => {
  sockets.forEach((socket) => socket.disconnect());
  emailService.closeEmailTransports();
  nodemailer.createTransport = originalCreateTransport;
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});
