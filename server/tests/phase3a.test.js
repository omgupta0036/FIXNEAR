process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'phase3a-test-only-access-key-32-bytes';
process.env.JWT_SECRET = 'phase3a-test-only-jwt-secret-32-bytes';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '250';
process.env.PORT = '0';

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const { io: socketClient } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');

let mongod;
let appServer;
let phase3aApp;
let phase3aIo;
const sockets = [];
let checks = 0;
let passed = 0;

const check = (label, condition) => {
  checks += 1;
  assert.ok(condition, label);
  passed += 1;
  console.log(`[PASS] ${label}`);
};

const httpRequest = async (path, { method = 'GET', token, body } = {}) => {
  const response = await fetch(`http://127.0.0.1:${appServer.address().port}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
};

const connectSocket = async (token) => {
  const socket = socketClient(`http://127.0.0.1:${appServer.address().port}`, {
    autoConnect: false,
    reconnection: false,
    transports: ['websocket'],
    auth: token ? { token } : {}
  });
  sockets.push(socket);
  const outcome = new Promise((resolve) => {
    socket.once('connect', () => resolve(true));
    socket.once('connect_error', () => resolve(false));
  });
  socket.connect();
  return { socket, connected: await outcome };
};

const makeBooking = async (customer, provider, overrides = {}) => Booking.create({
  customer: customer._id,
  provider: provider._id,
  serviceCategory: 'plumber',
  problemDescription: 'Repair a leaking kitchen sink pipe.',
  hourlyRate: 700,
  scheduledDate: new Date(Date.now() + 86400000),
  timeSlot: '09:00 AM - 11:00 AM',
  customerLocation: { type: 'Point', coordinates: [77.209, 28.614], address: 'Private customer service address' },
  ...overrides
});

const run = async () => {
  process.env.MONGO_URI = 'mongodb://127.0.0.1:1/fixnear_startup_test';
  const { app, io, server, startServer } = require('../server');
  phase3aApp = app;
  phase3aIo = io;
  appServer = server;

  await assert.rejects(startServer(), (error) => error.code === 'MONGODB_CONNECTION_FAILED');
  check('Startup fails clearly when configured MongoDB is unavailable', mongoose.connection.readyState === 0 && !server.listening);
  check('Database failure does not start an in-memory fallback', mongoose.connection.readyState === 0);

  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_phase3a');
  process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';
  await startServer();
  check('Startup succeeds with a reachable isolated MongoDB instance', server.listening && mongoose.connection.readyState === 1);

  const health = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
  const healthyBody = await health.json();
  check('Health reports connected database readiness', health.status === 200 && healthyBody.database === 'connected');

  const customer = await User.create({ name: 'Test Customer', email: 'phase3a-customer@test.fixnear', password: 'TestPass123!', phone: '9876501101', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true, location: { type: 'Point', coordinates: [77.209, 28.614], address: 'Customer private profile location' } });
  const provider = await User.create({ name: 'Test Provider', email: 'phase3a-provider@test.fixnear', password: 'TestPass123!', phone: '9876501102', role: 'provider', serviceCategory: 'plumber', hourlyRate: 700, emailVerified: true, phoneVerified: true, isActive: true, isAvailable: true, location: { type: 'Point', coordinates: [77.215, 28.618], address: 'Provider private profile location' } });
  const outsider = await User.create({ name: 'Other Customer', email: 'phase3a-outsider@test.fixnear', password: 'TestPass123!', phone: '9876501103', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const customerLogin = await httpRequest('/api/auth/login', { method: 'POST', body: { email: customer.email, password: 'TestPass123!' } });
  const providerLogin = await httpRequest('/api/auth/login', { method: 'POST', body: { email: provider.email, password: 'TestPass123!' } });
  const outsiderLogin = await httpRequest('/api/auth/login', { method: 'POST', body: { email: outsider.email, password: 'TestPass123!' } });
  const customerToken = customerLogin.body.data.token;
  const providerToken = providerLogin.body.data.token;
  const outsiderToken = outsiderLogin.body.data.token;

  const guest = await connectSocket(null);
  check('Socket rejects a connection without JWT', !guest.connected);
  const unverified = await User.create({ name: 'Unverified', email: 'phase3a-unverified@test.fixnear', password: 'TestPass123!', phone: '9876501104', role: 'customer', emailVerified: false, phoneVerified: true, isActive: true });
  const unverifiedSocket = await connectSocket(jwt.sign({ id: unverified._id }, process.env.JWT_SECRET));
  check('Socket rejects a JWT belonging to an email-unverified account', !unverifiedSocket.connected);

  const customerSocket = await connectSocket(customerToken);
  const providerSocket = await connectSocket(providerToken);
  const outsiderSocket = await connectSocket(outsiderToken);
  check('Current active, email-verified accounts can authenticate sockets', customerSocket.connected && providerSocket.connected && outsiderSocket.connected);

  const pendingBooking = await makeBooking(customer, provider);
  outsiderSocket.socket.emit('join_booking', String(pendingBooking._id));
  await new Promise((resolve) => setTimeout(resolve, 100));
  const pendingRoom = `booking_${pendingBooking._id}`;
  const outsiderServerSocket = phase3aIo.sockets.sockets.get(outsiderSocket.socket.id);
  check('Authenticated non-participant cannot subscribe to booking room', !outsiderServerSocket?.rooms.has(pendingRoom));
  outsiderSocket.socket.emit('join_user', String(customer._id));
  await new Promise((resolve) => setTimeout(resolve, 50));
  check('Client-supplied user ID cannot join another user room', !outsiderServerSocket?.rooms.has(`user_${customer._id}`));

  let newBookingEvent;
  providerSocket.socket.on('new_booking_request', (event) => { newBookingEvent = event; });
  const created = await httpRequest('/api/bookings', {
    method: 'POST',
    token: customerToken,
    body: {
      providerId: String(provider._id), serviceCategory: 'plumber',
      problemDescription: 'Repair a leaking kitchen sink pipe.',
      address: 'Private customer service address', latitude: 28.614, longitude: 77.209,
      scheduledDate: new Date(Date.now() + 86400000).toISOString(),
      timeSlot: '09:00 AM - 11:00 AM', emergency: false
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  const bookingId = created.body.booking?._id;
  check('Booking response omits profile locations while returning the customer’s own service destination', created.status === 201 && !created.body.booking.customer?.location && !created.body.booking.provider?.location && created.body.booking.customerLocation?.coordinates?.[0] === 77.209 && !created.body.booking.customer?.password && !created.body.booking.provider?.password && !created.body.booking.customer?.emailVerified);
  check('Pending booking response and request event hide customer service address', created.body.booking.customerLocation.address === 'Private customer service address' && newBookingEvent?.customerLocation?.address === '' && !newBookingEvent?.customerLocation?.coordinates);

  const providerBookings = await httpRequest('/api/bookings/my-bookings', { token: providerToken });
  const pendingDto = providerBookings.body.bookings.find((booking) => booking._id === bookingId);
  check('Pending provider booking API response omits service address, customer coordinates and profile locations', pendingDto?.customerLocation?.address === '' && !pendingDto?.customerLocation?.coordinates && !pendingDto?.customer?.location && !pendingDto?.provider?.location);
  const outsiderRead = await httpRequest(`/api/bookings/${bookingId}`, { token: outsiderToken });
  check('Non-participant cannot read another booking', outsiderRead.status === 403);
  const outsiderUpdate = await httpRequest(`/api/bookings/${bookingId}/status`, { method: 'PATCH', token: outsiderToken, body: { status: 'accepted' } });
  check('Non-participant cannot update another booking', outsiderUpdate.status === 403);

  const pendingConsent = await httpRequest(`/api/bookings/${bookingId}/tracking-consent`, { method: 'PATCH', token: providerToken, body: { providerConsent: true } });
  check('Tracking consent cannot activate before provider accepts booking', pendingConsent.status === 409);
  const otherOwnerConsent = await httpRequest(`/api/bookings/${bookingId}/tracking-consent`, { method: 'PATCH', token: outsiderToken, body: { providerConsent: true } });
  check('Non-provider participant cannot grant provider tracking consent', otherOwnerConsent.status === 403);

  const accepted = await httpRequest(`/api/bookings/${bookingId}/status`, { method: 'PATCH', token: providerToken, body: { status: 'accepted' } });
  check('Provider acceptance reveals service address but still requires separate tracking consent', accepted.status === 200 && accepted.body.booking.customerLocation.address === 'Private customer service address' && accepted.body.booking.trackingStatus === 'awaiting_consent' && accepted.body.booking.providerConsent === false);
  let locationEvent;
  customerSocket.socket.on('provider_location_updated', (event) => { locationEvent = event; });
  providerSocket.socket.emit('update_provider_location', { bookingId, latitude: 28.62, longitude: 77.22 });
  await new Promise((resolve) => setTimeout(resolve, 100));
  check('Location update is not delivered before explicit tracking consent', !locationEvent);

  const consent = await httpRequest(`/api/bookings/${bookingId}/tracking-consent`, { method: 'PATCH', token: providerToken, body: { providerConsent: true } });
  check('Provider consent activates tracking for an accepted booking', consent.status === 200 && consent.body.trackingStatus === 'active' && consent.body.providerConsent === true);
  const outsiderActiveRead = await httpRequest(`/api/bookings/${bookingId}`, { token: outsiderToken });
  check('Non-participant cannot read an active tracking session', outsiderActiveRead.status === 403);
  const invalidLocationAck = await new Promise((resolve) => providerSocket.socket.emit('update_provider_location', { bookingId, latitude: 91, longitude: 77.22 }, resolve));
  check('Socket rejects out-of-range GPS coordinates', invalidLocationAck.success === false);
  let outsiderLocationEvent;
  outsiderSocket.socket.on('provider_location_updated', (event) => { outsiderLocationEvent = event; });
  const locationAck = new Promise((resolve) => providerSocket.socket.emit('update_provider_location', { bookingId, latitude: 28.62, longitude: 77.22 }, resolve));
  const ack = await locationAck;
  await new Promise((resolve) => setTimeout(resolve, 100));
  check('Consented location update reaches assigned customer as [longitude, latitude]', ack.success && locationEvent?.coordinates?.[0] === 77.22 && locationEvent?.coordinates?.[1] === 28.62);
  check('Live location event is not sent to an unrelated account', outsiderLocationEvent === undefined);
  const activeBooking = await httpRequest(`/api/bookings/${bookingId}`, { token: customerToken });
  check('Active tracking point is available only on the authenticated participant booking response', activeBooking.status === 200 && activeBooking.body.booking.latestProviderLocation?.coordinates?.[0] === 77.22 && !activeBooking.body.booking.provider?.location);
  const rateLimitedAck = await new Promise((resolve) => providerSocket.socket.emit('update_provider_location', { bookingId, latitude: 28.621, longitude: 77.221 }, resolve));
  check('Tracking update frequency is rate limited per booking', rateLimitedAck.success === false);

  const revoked = await httpRequest(`/api/bookings/${bookingId}/tracking-consent`, { method: 'PATCH', token: providerToken, body: { providerConsent: false } });
  const afterRevocation = await Booking.findById(bookingId).lean();
  check('Consent revocation stops tracking and clears latest coordinate', revoked.body.trackingStatus === 'stopped' && afterRevocation.latestProviderLocation === undefined);

  const cancelBooking = await makeBooking(customer, provider, { latestProviderLocation: { type: 'Point', coordinates: [77.22, 28.62], updatedAt: new Date() } });
  const cancelled = await httpRequest(`/api/bookings/${cancelBooking._id}/cancel`, { method: 'PATCH', token: customerToken, body: { cancellationReason: 'Customer no longer needs this service.' } });
  const cancelledDoc = await Booking.findById(cancelBooking._id).lean();
  check('Cancellation stops tracking and clears any latest coordinate', cancelled.status === 200 && cancelledDoc.trackingStatus === 'stopped' && cancelledDoc.latestProviderLocation === undefined);

  const rejectBooking = await makeBooking(customer, provider, { latestProviderLocation: { type: 'Point', coordinates: [77.22, 28.62], updatedAt: new Date() } });
  const rejectedNoReason = await httpRequest(`/api/bookings/${rejectBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'rejected' } });
  const rejected = await httpRequest(`/api/bookings/${rejectBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'rejected', rejectionReason: 'Cannot attend this request.' } });
  const rejectedDoc = await Booking.findById(rejectBooking._id).lean();
  check('Rejection requires a reason and stops tracking while clearing location', rejectedNoReason.status === 400 && rejected.status === 200 && rejectedDoc.trackingStatus === 'stopped' && rejectedDoc.latestProviderLocation === undefined);

  const completeBooking = await makeBooking(customer, provider, { status: 'in_progress', providerConsent: true, providerConsentAt: new Date(), trackingStatus: 'active', trackingStartedAt: new Date(), latestProviderLocation: { type: 'Point', coordinates: [77.22, 28.62], updatedAt: new Date() } });
  const completed = await httpRequest(`/api/bookings/${completeBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'completed' } });
  const completedDoc = await Booking.findById(completeBooking._id).lean();
  check('Completion stops tracking and clears latest coordinate', completed.status === 200 && completedDoc.trackingStatus === 'stopped' && completedDoc.latestProviderLocation === undefined);

  const raceBooking = await makeBooking(customer, provider);
  const race = await Promise.all([
    httpRequest(`/api/bookings/${raceBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'accepted' } }),
    httpRequest(`/api/bookings/${raceBooking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'rejected', rejectionReason: 'Conflicting request.' } })
  ]);
  check('Concurrent conflicting status transitions allow exactly one update', race.filter((response) => response.status === 200).length === 1 && race.filter((response) => [400, 409].includes(response.status)).length === 1);

  await User.updateOne({ _id: outsider._id }, { $set: { isActive: false } });
  outsiderSocket.socket.emit('join_booking', String(pendingBooking._id));
  await new Promise((resolve) => setTimeout(resolve, 100));
  check('Existing socket is disconnected after the account becomes inactive', !outsiderSocket.socket.connected);
  const revokedEmailUser = await User.create({ name: 'Email Revoked', email: 'phase3a-revoked@test.fixnear', password: 'TestPass123!', phone: '9876501105', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const revokedEmailSocket = await connectSocket(jwt.sign({ id: revokedEmailUser._id }, process.env.JWT_SECRET));
  await User.updateOne({ _id: revokedEmailUser._id }, { $set: { emailVerified: false } });
  revokedEmailSocket.socket.emit('join_booking', String(pendingBooking._id));
  await new Promise((resolve) => setTimeout(resolve, 100));
  check('Existing socket is disconnected after email verification is revoked', !revokedEmailSocket.socket.connected);

  const healthBeforeDisconnect = await httpRequest('/api/health');
  check('Health stays ready while MongoDB is connected', healthBeforeDisconnect.status === 200 && healthBeforeDisconnect.body.database === 'connected');
  await mongoose.disconnect();
  const healthDisconnected = await fetch(`http://127.0.0.1:${server.address().port}/api/health`);
  const disconnectedBody = await healthDisconnected.json();
  check('Health returns unhealthy HTTP status after MongoDB disconnects', healthDisconnected.status === 503 && disconnectedBody.database === 'disconnected');
  const apiDisconnected = await fetch(`http://127.0.0.1:${server.address().port}/api/auth/me`);
  check('API requests fail fast while database is disconnected', apiDisconnected.status === 503);

  console.log(`Phase 3A integration summary: ${passed}/${checks} passed.`);
};

run().catch((error) => {
  console.error('[FAIL] Phase 3A integration suite failed:', error.name);
  process.exitCode = 1;
}).finally(async () => {
  sockets.forEach((socket) => socket.disconnect());
  if (appServer?.listening) await new Promise((resolve) => appServer.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});
