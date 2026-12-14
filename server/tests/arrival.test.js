process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'arrival-test-only-access-key-is-long-enough';
process.env.JWT_SECRET = 'arrival-test-only-jwt-secret-is-long-enough';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';
process.env.ARRIVAL_RADIUS_METERS = '100';

const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { io: socketClient } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const Notification = require('../src/models/Notification');
const { getArrivalEligibility } = require('../src/services/arrivalService');

let mongod;
let server;
const sockets = [];

const request = async (path, { token, method = 'GET' } = {}) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  return { status: response.status, body: await response.json() };
};

const connect = async (token) => {
  const socket = socketClient(`http://127.0.0.1:${server.address().port}`, {
    autoConnect: false, reconnection: false, transports: ['websocket'], auth: { token }
  });
  sockets.push(socket);
  const ready = new Promise((resolve) => {
    socket.once('connect', () => resolve(true));
    socket.once('connect_error', () => resolve(false));
  });
  socket.connect();
  assert.equal(await ready, true);
  return socket;
};

const emitAck = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));
const waitForEvent = (socket, name, timeoutMs = 1500) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => { socket.off(name, listener); reject(new Error(`Timed out waiting for ${name}`)); }, timeoutMs);
  const listener = (payload) => { clearTimeout(timer); resolve(payload); };
  socket.once(name, listener);
});

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_arrival_test');
  const serverModule = require('../server');
  server = serverModule.server;
  await serverModule.startServer();
  await Promise.all([User.init(), Booking.init(), Notification.init()]);

  const customer = await User.create({ name: 'Arrival Customer', email: 'arrival-customer@test.fixnear', password: 'ArrivalPass123!', phone: '9876510101', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const provider = await User.create({ name: 'Arrival Provider', email: 'arrival-provider@test.fixnear', password: 'ArrivalPass123!', phone: '9876510102', role: 'provider', serviceCategory: 'plumber', hourlyRate: 600, emailVerified: true, phoneVerified: true, isActive: true });
  const otherProvider = await User.create({ name: 'Other Arrival Provider', email: 'arrival-other@test.fixnear', password: 'ArrivalPass123!', phone: '9876510103', role: 'provider', serviceCategory: 'plumber', hourlyRate: 600, emailVerified: true, phoneVerified: true, isActive: true });
  const makeToken = (user) => jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET, { expiresIn: '1h' });
  const customerToken = makeToken(customer);
  const providerToken = makeToken(provider);
  const otherProviderToken = makeToken(otherProvider);
  const customerSocket = await connect(customerToken);
  const providerSocket = await connect(providerToken);

  const customerLocation = [77.209, 28.614];
  const booking = await Booking.create({
    customer: customer._id, provider: provider._id, serviceCategory: 'plumber', serviceName: 'Pipe repair',
    problemDescription: 'Repair a leaking kitchen water pipe.', status: 'provider_on_the_way', hourlyRate: 600,
    customerLocation: { type: 'Point', coordinates: customerLocation, address: 'Private service address' },
    scheduledDate: new Date(Date.now() + 3600000), trackingStatus: 'active', providerConsent: true,
    providerConsentAt: new Date(), trackingStartedAt: new Date()
  });
  const bookingId = String(booking._id);
  const now = Date.now();
  const within = getArrivalEligibility({ ...booking.toObject(), latestProviderLocation: { type: 'Point', coordinates: customerLocation, accuracyMeters: 5, updatedAt: new Date(now) } }, now);
  const inaccurate = getArrivalEligibility({ ...booking.toObject(), latestProviderLocation: { type: 'Point', coordinates: customerLocation, accuracyMeters: 51, updatedAt: new Date(now) } }, now);
  const stale = getArrivalEligibility({ ...booking.toObject(), latestProviderLocation: { type: 'Point', coordinates: customerLocation, accuracyMeters: 5, updatedAt: new Date(now - 121000) } }, now);
  const outside = getArrivalEligibility({ ...booking.toObject(), latestProviderLocation: { type: 'Point', coordinates: [77.211, 28.614], accuracyMeters: 5, updatedAt: new Date(now) } }, now);
  assert.equal(within.eligible, true, 'fresh accurate point inside the arrival radius is eligible');
  assert.equal(inaccurate.eligible, false, 'poor GPS accuracy is not eligible');
  assert.equal(stale.eligible, false, 'stale GPS point is not eligible');
  assert.equal(outside.eligible, false, 'point outside configured arrival radius is not eligible');
  assert.equal(getArrivalEligibility({ ...booking.toObject(), status: 'accepted', trackingStatus: 'active', providerConsent: true, latestProviderLocation: { type: 'Point', coordinates: customerLocation, accuracyMeters: 5, updatedAt: new Date(now) } }, now).eligible, false, 'arrival detection is limited to on-the-way bookings');
  assert.equal(getArrivalEligibility({ ...booking.toObject(), latestProviderLocation: { type: 'Point', coordinates: [181, 28.6], accuracyMeters: 5, updatedAt: new Date(now) } }, now).eligible, false, 'invalid coordinates are not eligible');

  let providerEligibility;
  const eligibilityWait = waitForEvent(providerSocket, 'tracking:arrival:eligibility').then((event) => { providerEligibility = event; });
  const update = await emitAck(providerSocket, 'tracking:location', {
    bookingId, latitude: customerLocation[1], longitude: customerLocation[0], accuracyMeters: 4
  });
  await eligibilityWait;
  assert.equal(update.success, true);
  assert.equal(providerEligibility.eligible, true);
  assert.equal(providerEligibility.bookingId, bookingId);
  console.log('[PASS] Only the assigned provider receives fresh within-radius arrival eligibility.');

  assert.equal((await request(`/api/bookings/${bookingId}/confirm-arrival`, { token: customerToken, method: 'PATCH' })).status, 403);
  assert.equal((await request(`/api/bookings/${bookingId}/confirm-arrival`, { token: otherProviderToken, method: 'PATCH' })).status, 403);
  const notificationWait = waitForEvent(customerSocket, 'notification:new');
  const confirmationWait = waitForEvent(customerSocket, 'booking_arrival_confirmed');
  const results = await Promise.all([
    request(`/api/bookings/${bookingId}/confirm-arrival`, { token: providerToken, method: 'PATCH' }),
    request(`/api/bookings/${bookingId}/confirm-arrival`, { token: providerToken, method: 'PATCH' })
  ]);
  const [notificationEvent, confirmationEvent] = await Promise.all([notificationWait, confirmationWait]);
  const stored = await Booking.findById(bookingId);
  assert.ok(results.every((result) => result.status === 200));
  assert.ok(results.some((result) => result.body.booking.status === 'provider_on_the_way'), 'arrival does not change the booking status state machine');
  assert.ok(stored.arrivalConfirmedAt);
  assert.equal(String(notificationEvent.bookingId), bookingId);
  assert.equal(String(confirmationEvent.bookingId), bookingId);
  assert.equal(await Notification.countDocuments({ bookingId, type: 'provider_arrived', recipientId: customer._id }), 1);
  console.log('[PASS] Authorized arrival confirmation is atomic, persisted, and notifies the customer.');

  const duplicate = await request(`/api/bookings/${bookingId}/confirm-arrival`, { token: providerToken, method: 'PATCH' });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.alreadyConfirmed, true);
  assert.equal(await Notification.countDocuments({ bookingId, type: 'provider_arrived', recipientId: customer._id }), 1);
  console.log('[PASS] Repeated arrival confirmation is idempotent and does not duplicate notifications.');

  const badGpsBooking = await Booking.create({
    customer: customer._id, provider: provider._id, serviceCategory: 'plumber',
    problemDescription: 'Inspect a dripping pipe connection.', status: 'provider_on_the_way', hourlyRate: 600,
    customerLocation: { type: 'Point', coordinates: customerLocation }, trackingStatus: 'active', providerConsent: true,
    latestProviderLocation: { type: 'Point', coordinates: customerLocation, accuracyMeters: 80, updatedAt: new Date() }
  });
  const rejected = await request(`/api/bookings/${badGpsBooking._id}/confirm-arrival`, { token: providerToken, method: 'PATCH' });
  assert.equal(rejected.status, 409);
  assert.equal((await Booking.findById(badGpsBooking._id)).arrivalConfirmedAt, null);
  console.log('[PASS] Confirmation rejects poor GPS accuracy without changing the booking.');
};

run().catch((error) => {
  console.error('[FAIL] Arrival integration suite failed:', error.message);
  process.exitCode = 1;
}).finally(async () => {
  sockets.forEach((socket) => socket.disconnect());
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});
