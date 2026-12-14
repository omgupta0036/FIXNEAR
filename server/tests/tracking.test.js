process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'tracking-test-only-access-key-32-chars';
process.env.JWT_SECRET = 'tracking-test-only-jwt-secret-32-chars';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
process.env.PORT = '0';

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { io: socketClient } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');

let mongod;
let server;
let ioServer;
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
    autoConnect: false, reconnection: false, transports: ['websocket'], auth: { token }
  });
  sockets.push(socket);
  const connected = new Promise((resolve) => {
    socket.once('connect', () => resolve(true));
    socket.once('connect_error', () => resolve(false));
  });
  socket.connect();
  return { socket, connected: await connected };
};

const emitAck = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));
const wait = (duration = 1100) => new Promise((resolve) => setTimeout(resolve, duration));

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_tracking_test');
  const serverModule = require('../server');
  server = serverModule.server;
  ioServer = serverModule.io;
  await serverModule.startServer();
  await Promise.all([User.init(), Booking.init()]);

  const customer = await User.create({ name: 'Tracking Customer', email: 'tracking-customer@test.fixnear', password: 'TrackingPass123!', phone: '9876503101', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const provider = await User.create({ name: 'Tracking Provider', email: 'tracking-provider@test.fixnear', password: 'TrackingPass123!', phone: '9876503102', role: 'provider', serviceCategory: 'plumber', hourlyRate: 800, emailVerified: true, phoneVerified: true, isActive: true });
  const otherProvider = await User.create({ name: 'Other Provider', email: 'tracking-other@test.fixnear', password: 'TrackingPass123!', phone: '9876503103', role: 'provider', serviceCategory: 'plumber', hourlyRate: 800, emailVerified: true, phoneVerified: true, isActive: true });
  const outsider = await User.create({ name: 'Tracking Outsider', email: 'tracking-outsider@test.fixnear', password: 'TrackingPass123!', phone: '9876503104', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const login = async (email) => {
    const result = await request('/api/auth/login', { method: 'POST', body: { email, password: 'TrackingPass123!' } });
    assert.equal(result.status, 200);
    return result.body.data.token;
  };
  const customerToken = await login(customer.email);
  const providerToken = await login(provider.email);
  const otherProviderToken = await login(otherProvider.email);
  const outsiderToken = await login(outsider.email);
  const customerSocket = await connect(customerToken);
  const providerSocket = await connect(providerToken);
  const otherProviderSocket = await connect(otherProviderToken);
  const outsiderSocket = await connect(outsiderToken);
  check('Customer, assigned provider and unrelated users authenticate over Socket.IO', customerSocket.connected && providerSocket.connected && otherProviderSocket.connected && outsiderSocket.connected);

  const booking = await Booking.create({
    customer: customer._id, provider: provider._id, serviceCategory: 'plumber',
    problemDescription: 'Repair a leaking kitchen pipe.', status: 'accepted', hourlyRate: 800,
    customerLocation: { type: 'Point', coordinates: [77.209, 28.614], address: 'Customer service address' },
    scheduledDate: new Date(Date.now() + 86400000), timeSlot: '09:00 AM - 11:00 AM',
    trackingStatus: 'awaiting_consent', providerConsent: false
  });
  const bookingId = String(booking._id);
  customerSocket.socket.emit('join_booking', bookingId);
  outsiderSocket.socket.emit('join_booking', bookingId);
  await wait(100);
  check('Customer can subscribe to assigned booking while outsider cannot', ioServer.sockets.sockets.get(customerSocket.socket.id)?.rooms.has(`booking_${bookingId}`) && !ioServer.sockets.sockets.get(outsiderSocket.socket.id)?.rooms.has(`booking_${bookingId}`));

  const beforeConsent = await request(`/api/bookings/${bookingId}`, { token: customerToken });
  check('No provider coordinates are exposed before consent', beforeConsent.status === 200 && !beforeConsent.body.booking.latestProviderLocation && beforeConsent.body.booking.customerLocation.coordinates[0] === 77.209);

  let customerLocationUpdates = 0;
  let outsiderLocationUpdates = 0;
  customerSocket.socket.on('tracking:location:update', (event) => { if (event.bookingId === bookingId) customerLocationUpdates += 1; });
  outsiderSocket.socket.on('tracking:location:update', () => { outsiderLocationUpdates += 1; });

  const unassignedStart = await emitAck(otherProviderSocket.socket, 'tracking:start', { bookingId });
  const unassignedUpdate = await emitAck(otherProviderSocket.socket, 'tracking:location', { bookingId, latitude: 28.615, longitude: 77.21 });
  check('Unassigned provider cannot start or publish location', !unassignedStart.success && !unassignedUpdate.success);

  const pendingBooking = await Booking.create({
    customer: customer._id, provider: provider._id, serviceCategory: 'plumber',
    problemDescription: 'Inspect a blocked bathroom drain.', status: 'pending', hourlyRate: 800,
    customerLocation: { type: 'Point', coordinates: [77.209, 28.614], address: 'Customer service address' },
    scheduledDate: new Date(Date.now() + 86400000), timeSlot: '09:00 AM - 11:00 AM'
  });
  const pendingStart = await emitAck(providerSocket.socket, 'tracking:start', { bookingId: String(pendingBooking._id) });
  check('Tracking cannot start before the booking is accepted', !pendingStart.success && !(await Booking.findById(pendingBooking._id)).providerConsent);
  const acceptedResponse = await request(`/api/bookings/${pendingBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'accepted' } });
  const acceptedState = await Booking.findById(pendingBooking._id);
  const acceptedUnconsentedStart = await emitAck(providerSocket.socket, 'tracking:start', { bookingId: String(pendingBooking._id) });
  check('Acceptance records awaiting consent and tracking remains blocked until explicit provider consent', acceptedResponse.status === 200 && acceptedState.status === 'accepted' && acceptedState.trackingStatus === 'awaiting_consent' && !acceptedState.providerConsent && !acceptedUnconsentedStart.success);

  const missingPreferenceStart = await emitAck(providerSocket.socket, 'tracking:start', { bookingId });
  check('Tracking cannot start without the provider profile consent preference', !missingPreferenceStart.success && !(await Booking.findById(bookingId)).providerConsent);
  const customerConsent = await request('/api/auth/profile', { method: 'PATCH', token: customerToken, body: { autoLocationSharingConsent: true } });
  check('Customers cannot enable provider location-sharing consent', customerConsent.status === 400);
  const savedConsent = await request('/api/auth/profile', { method: 'PATCH', token: providerToken, body: { autoLocationSharingConsent: true } });
  check('Provider can explicitly save the manual-tracking consent preference', savedConsent.status === 200 && savedConsent.body.data.user.autoLocationSharingConsent === true && Boolean(savedConsent.body.data.user.autoLocationSharingConsentAt));
  const persistedConsent = await request('/api/auth/me', { token: providerToken });
  check('Saved provider consent is returned after a fresh authenticated profile load', persistedConsent.status === 200 && persistedConsent.body.data.user.autoLocationSharingConsent === true);

  const unconsentedUpdate = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 28.615, longitude: 77.21 });
  check('Location publishing is rejected until server consent is active', !unconsentedUpdate.success && !(await Booking.findById(bookingId)).latestProviderLocation?.coordinates);

  const start = await emitAck(providerSocket.socket, 'tracking:start', { bookingId });
  check('Assigned provider can explicitly start location sharing for an accepted booking', start.success && (await Booking.findById(bookingId)).providerConsent === true);
  const invalidCoordinates = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 91, longitude: 77.21 });
  check('Out-of-range coordinates are rejected', !invalidCoordinates.success);
  const coercedCoordinates = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: '28.615', longitude: '77.21' });
  check('Coordinate strings are rejected instead of coerced into valid coordinates', !coercedCoordinates.success);
  const firstUpdate = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 28.615, longitude: 77.21 });
  await wait(120);
  const customerDetails = await request(`/api/bookings/${bookingId}`, { token: customerToken });
  const providerDetails = await request(`/api/bookings/${bookingId}`, { token: otherProviderToken });
  check('Customer receives the live point, while an unrelated user cannot read the booking', firstUpdate.success && customerLocationUpdates === 1 && customerDetails.body.booking.latestProviderLocation.coordinates[0] === 77.21 && providerDetails.status === 403 && outsiderLocationUpdates === 0);
  check('Provider coordinate is stored only as the latest point, not a route history', (await Booking.findById(bookingId)).latestProviderLocation.coordinates[1] === 28.615);

  const limited = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 28.616, longitude: 77.212 });
  check('Location updates are rate-limited to approximately one per second', !limited.success && /rate limited/i.test(limited.message));
  await wait(1100);
  const stopped = await emitAck(providerSocket.socket, 'tracking:stop', { bookingId });
  const afterStop = await Booking.findById(bookingId);
  const afterStopUpdate = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 28.617, longitude: 77.213 });
  check('Stop sharing revokes consent, clears the latest point and blocks further updates', stopped.success && afterStop.trackingStatus === 'stopped' && afterStop.providerConsent === false && !afterStop.latestProviderLocation?.coordinates && !afterStopUpdate.success);

  const terminalBooking = await Booking.create({
    customer: customer._id, provider: provider._id, serviceCategory: 'plumber',
    problemDescription: 'Repair another leaking kitchen pipe.', status: 'in_progress', hourlyRate: 800,
    customerLocation: { type: 'Point', coordinates: [77.209, 28.614], address: 'Customer service address' },
    scheduledDate: new Date(Date.now() + 86400000), timeSlot: '09:00 AM - 11:00 AM',
    trackingStatus: 'active', providerConsent: true, providerConsentAt: new Date(), trackingStartedAt: new Date(),
    latestProviderLocation: { type: 'Point', coordinates: [77.21, 28.615], updatedAt: new Date() }
  });
  const complete = await request(`/api/bookings/${terminalBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'completed' } });
  const afterCompletion = await Booking.findById(terminalBooking._id);
  const terminalUpdate = await emitAck(providerSocket.socket, 'tracking:location', { bookingId: String(terminalBooking._id), latitude: 28.616, longitude: 77.211 });
  check('Terminal booking status stops tracking and clears the stored point', complete.status === 200 && afterCompletion.trackingStatus === 'stopped' && !afterCompletion.providerConsent && !afterCompletion.latestProviderLocation?.coordinates && !terminalUpdate.success);

  providerSocket.socket.disconnect();
  const reconnect = new Promise((resolve) => {
    providerSocket.socket.once('connect', () => resolve(true));
    providerSocket.socket.once('connect_error', () => resolve(false));
  });
  providerSocket.socket.connect();
  check('Socket reconnect authenticates the provider again with the existing JWT', await reconnect);
  const rejoinedStart = await emitAck(providerSocket.socket, 'tracking:start', { bookingId });
  const reconnectedUpdate = await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 28.618, longitude: 77.214 });
  check('Reconnected provider must reauthorize and can resume live publishing', rejoinedStart.success && reconnectedUpdate.success);

  const revoked = await request('/api/auth/profile', { method: 'PATCH', token: providerToken, body: { autoLocationSharingConsent: false } });
  const afterRevocation = await Booking.findById(bookingId);
  check('Revoking profile consent stops active tracking and clears the last point', revoked.status === 200 && revoked.body.data.user.autoLocationSharingConsent === false && afterRevocation.trackingStatus === 'stopped' && afterRevocation.providerConsent === false && !afterRevocation.latestProviderLocation?.coordinates);
  await request('/api/auth/profile', { method: 'PATCH', token: providerToken, body: { autoLocationSharingConsent: true } });
  const restartSession = await emitAck(providerSocket.socket, 'tracking:start', { bookingId });
  await emitAck(providerSocket.socket, 'tracking:location', { bookingId, latitude: 28.619, longitude: 77.215 });
  const logoutStop = await request('/api/bookings/tracking/stop-all', { method: 'POST', token: providerToken });
  const afterLogoutStop = await Booking.findById(bookingId);
  check('Provider logout endpoint stops all owned active sessions and clears coordinates', restartSession.success && logoutStop.status === 200 && logoutStop.body.stoppedCount >= 1 && afterLogoutStop.trackingStatus === 'stopped' && !afterLogoutStop.latestProviderLocation?.coordinates);

  console.log(`Tracking integration summary: ${passed}/${checks} checks passed.`);
};

run().catch((error) => {
  const detail = String(error.message || '').replace(/mongodb(?:\+srv)?:\/\/\S+/gi, '[redacted database URI]').split('\n')[0];
  console.error('[FAIL] Tracking integration suite failed:', error.name, error.code || '', error.causeCode || '', detail);
  process.exitCode = 1;
}).finally(async () => {
  sockets.forEach((socket) => socket.disconnect());
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});
