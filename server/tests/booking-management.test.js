process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'booking-management-test-access-key-32';
process.env.JWT_SECRET = 'booking-management-test-jwt-secret-32';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { io: socketClient } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Notification = require('../src/models/Notification');

let mongod;
let appServer;
const sockets = [];
let pass = 0;
const check = (message, condition) => { assert.ok(condition, message); pass += 1; console.log(`[PASS] ${message}`); };
const req = async (path, { method = 'GET', token, body } = {}) => {
  const response = await fetch(`http://127.0.0.1:${appServer.address().port}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
};
const futureDate = (days = 2) => {
  const date = new Date(Date.now() + days * 86400000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
};
const createBooking = async (customerToken, providerId, date = futureDate()) => req('/api/bookings', {
  method: 'POST', token: customerToken,
  body: { providerId, serviceCategory: 'plumber', problemDescription: 'Repair a leaking kitchen sink pipe.', address: 'Authorized private service address', longitude: 77.209, latitude: 28.614, scheduledDate: `${date}T00:00:00+05:30`, timeSlot: '09:00 AM - 11:00 AM', emergency: false }
});
const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_booking_management_test');
  const { server, startServer } = require('../server');
  appServer = server;
  await startServer();
  const customer = await User.create({ name: 'Booking Customer', email: 'booking-customer@test.fixnear', password: 'TestPass123!', phone: '9876502111', role: 'customer', emailVerified: true, isActive: true });
  const provider = await User.create({ name: 'Booking Provider', email: 'booking-provider@test.fixnear', password: 'TestPass123!', phone: '9876502112', role: 'provider', serviceCategory: 'plumber', hourlyRate: 700, isAvailable: true, emailVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Other Provider', email: 'booking-outsider@test.fixnear', password: 'TestPass123!', phone: '9876502113', role: 'provider', serviceCategory: 'plumber', hourlyRate: 600, isAvailable: true, emailVerified: true, isActive: true });
  const login = async (email) => { const result = await req('/api/auth/login', { method: 'POST', body: { email, password: 'TestPass123!' } }); assert.equal(result.status, 200); return result.body.data.token; };
  const customerToken = await login(customer.email);
  const providerToken = await login(provider.email);
  const outsiderToken = await login(outsider.email);
  const connectSocket = (token) => new Promise((resolve, reject) => {
    const socket = socketClient(`http://127.0.0.1:${appServer.address().port}`, { transports: ['websocket'], reconnection: false, auth: { token } });
    sockets.push(socket);
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
  const customerSocket = await connectSocket(customerToken);
  const providerSocket = await connectSocket(providerToken);
  const waitForNotification = (socket, type, bookingId) => new Promise((resolve) => {
    const timeout = setTimeout(() => { socket.off('notification:new', listener); resolve(false); }, 1000);
    const listener = (notification) => {
      if (notification.type !== type || notification.bookingId !== String(bookingId)) return;
      clearTimeout(timeout); socket.off('notification:new', listener); resolve(true);
    };
    socket.on('notification:new', listener);
  });

  const pendingResponse = await createBooking(customerToken, String(provider._id));
  const pendingId = pendingResponse.body.booking._id;
  const noReason = await req(`/api/bookings/${pendingId}/cancel`, { method: 'PATCH', token: customerToken, body: {} });
  check('Cancellation rejects a missing reason', noReason.status === 400);
  const cancel = await req(`/api/bookings/${pendingId}/cancel`, { method: 'PATCH', token: customerToken, body: { cancellationReason: 'Plans changed.' } });
  const cancelledDoc = await Booking.findById(pendingId).lean();
  const cancellationNotification = await Notification.findOne({ bookingId: pendingId, type: 'booking_cancelled' });
  check('Customer cancellation records actor, reason, timestamp and timeline entry', cancel.status === 200 && cancelledDoc.status === 'cancelled' && cancelledDoc.cancelledBy.equals(customer._id) && cancelledDoc.cancellationReason === 'Plans changed.' && cancelledDoc.cancelledAt && cancelledDoc.statusHistory.some((entry) => entry.status === 'cancelled'));
  check('Cancellation persists notification for the provider and clears GPS coordinates', cancellationNotification?.recipientId.equals(provider._id) && cancelledDoc.latestProviderLocation === undefined && cancelledDoc.trackingStatus === 'stopped');
  const unauthorizedCancel = await req(`/api/bookings/${pendingId}/cancel`, { method: 'PATCH', token: outsiderToken, body: { cancellationReason: 'Unauthorized attempt.' } });
  check('Non-participant cannot cancel a booking', unauthorizedCancel.status === 403);
  const repeatedCancel = await req(`/api/bookings/${pendingId}/cancel`, { method: 'PATCH', token: customerToken, body: { cancellationReason: 'Second attempt.' } });
  check('Terminal booking cannot be cancelled twice', repeatedCancel.status === 409);

  const providerCancelTarget = await createBooking(customerToken, String(provider._id));
  const providerCancelled = await req(`/api/bookings/${providerCancelTarget.body.booking._id}/cancel`, { method: 'PATCH', token: providerToken, body: { cancellationReason: 'Provider is unavailable for this appointment.' } });
  const providerCancelledDoc = await Booking.findById(providerCancelTarget.body.booking._id).lean();
  const customerCancellationNotification = await Notification.findOne({ bookingId: providerCancelTarget.body.booking._id, type: 'booking_cancelled' });
  check('Assigned provider can cancel and notify the customer with an audit record', providerCancelled.status === 200 && providerCancelledDoc.cancelledBy.equals(provider._id) && providerCancelledDoc.cancelledAt && customerCancellationNotification?.recipientId.equals(customer._id));

  const acceptedResponse = await createBooking(customerToken, String(provider._id));
  const acceptedId = acceptedResponse.body.booking._id;
  await req(`/api/bookings/${acceptedId}/status`, { method: 'PATCH', token: providerToken, body: { status: 'accepted' } });
  const original = await Booking.findById(acceptedId).lean();
  const invalidPast = await req(`/api/bookings/${acceptedId}/reschedule`, { method: 'POST', token: customerToken, body: { requestedDate: '2000-01-01', requestedTimeSlot: '09:00 AM - 11:00 AM' } });
  check('Reschedule request rejects past dates', invalidPast.status === 400);
  const unauthorizedRequest = await req(`/api/bookings/${acceptedId}/reschedule`, { method: 'POST', token: outsiderToken, body: { requestedDate: futureDate(5), requestedTimeSlot: '11:00 AM - 01:00 PM' } });
  check('Provider cannot submit a customer reschedule request', unauthorizedRequest.status === 403);
  const requestedDate = futureDate(5);
  const providerRealtimePromise = waitForNotification(providerSocket, 'reschedule_requested', acceptedId);
  const requestResult = await req(`/api/bookings/${acceptedId}/reschedule`, { method: 'POST', token: customerToken, body: { requestedDate, requestedTimeSlot: '11:00 AM - 01:00 PM' } });
  const requestId = requestResult.body.booking?.rescheduleRequests?.[0]?.requestId;
  const providerRealtime = await providerRealtimePromise;
  const providerNotification = await Notification.findOne({ bookingId: acceptedId, type: 'reschedule_requested' });
  const afterRequest = await Booking.findById(acceptedId).lean();
  check('Reschedule request persists a provider notification and preserves original schedule', requestResult.status === 201 && providerNotification?.recipientId.equals(provider._id) && afterRequest.scheduledDate.getTime() === original.scheduledDate.getTime() && afterRequest.timeSlot === original.timeSlot);
  check('Reschedule request reaches the assigned provider socket room', providerRealtime);
  const duplicateRequest = await req(`/api/bookings/${acceptedId}/reschedule`, { method: 'POST', token: customerToken, body: { requestedDate: futureDate(6), requestedTimeSlot: '02:00 PM - 04:00 PM' } });
  check('Only one pending reschedule request is allowed', duplicateRequest.status === 409);
  const unauthorizedDecision = await req(`/api/bookings/${acceptedId}/reschedule/${requestId}`, { method: 'PATCH', token: outsiderToken, body: { decision: 'accepted' } });
  check('Unassigned provider cannot decide a reschedule request', unauthorizedDecision.status === 404);
  const customerRealtimePromise = waitForNotification(customerSocket, 'reschedule_accepted', acceptedId);
  const decision = await req(`/api/bookings/${acceptedId}/reschedule/${requestId}`, { method: 'PATCH', token: providerToken, body: { decision: 'accepted' } });
  const customerRealtime = await customerRealtimePromise;
  const acceptedNotification = await Notification.findOne({ bookingId: acceptedId, type: 'reschedule_accepted' });
  const afterDecision = await Booking.findById(acceptedId).lean();
  check('Provider acceptance updates the schedule and records decision history', decision.status === 200 && afterDecision.scheduledDate.toISOString().slice(0, 10) === requestedDate && afterDecision.timeSlot === '11:00 AM - 01:00 PM' && afterDecision.rescheduleRequests[0].status === 'accepted' && afterDecision.rescheduleRequests[0].decidedAt);
  check('Customer receives a persisted reschedule decision notification', acceptedNotification?.recipientId.equals(customer._id));
  check('Reschedule decision reaches the customer socket room', customerRealtime);
  const duplicateDecision = await req(`/api/bookings/${acceptedId}/reschedule/${requestId}`, { method: 'PATCH', token: providerToken, body: { decision: 'rejected' } });
  check('Reschedule decision cannot be applied twice', duplicateDecision.status === 409);

  const rejectionBooking = await createBooking(customerToken, String(provider._id), futureDate(3));
  const rejectionId = rejectionBooking.body.booking._id;
  await req(`/api/bookings/${rejectionId}/status`, { method: 'PATCH', token: providerToken, body: { status: 'accepted' } });
  const rejectionOriginal = await Booking.findById(rejectionId).lean();
  const requestToReject = await req(`/api/bookings/${rejectionId}/reschedule`, { method: 'POST', token: customerToken, body: { requestedDate: futureDate(8), requestedTimeSlot: '04:00 PM - 06:00 PM' } });
  const rejectionRequestId = requestToReject.body.booking?.rescheduleRequests?.[0]?.requestId;
  const rejectedDecision = await req(`/api/bookings/${rejectionId}/reschedule/${rejectionRequestId}`, { method: 'PATCH', token: providerToken, body: { decision: 'rejected', reason: 'That window is unavailable.' } });
  const rejectedSchedule = await Booking.findById(rejectionId).lean();
  const rejectedNotification = await Notification.findOne({ bookingId: rejectionId, type: 'reschedule_rejected' });
  check('Reschedule rejection keeps original schedule and notifies the customer', rejectedDecision.status === 200 && rejectedSchedule.scheduledDate.getTime() === rejectionOriginal.scheduledDate.getTime() && rejectedSchedule.timeSlot === rejectionOriginal.timeSlot && rejectedSchedule.rescheduleRequests[0].decisionReason === 'That window is unavailable.' && rejectedNotification?.recipientId.equals(customer._id));
  const history = await req('/api/bookings/my-bookings?status=accepted&page=1&limit=10', { token: customerToken });
  check('Booking history API supports status filters and pagination metadata', history.status === 200 && history.body.page === 1 && history.body.pages >= 1 && history.body.bookings.some((booking) => booking._id === acceptedId));

  console.log(`Booking management checks: ${pass} passed.`);
};

run().catch((error) => { console.error('Booking management tests failed:', error.message); process.exitCode = 1; }).finally(async () => {
  for (const socket of sockets) socket.disconnect();
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop();
});
