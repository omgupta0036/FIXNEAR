process.env.NODE_ENV = 'test';
process.env.DISABLE_AUTH_RATE_LIMIT = '1';
process.env.JWT_SECRET = 'dashboard-flow-test-secret-32-characters';

const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const { Server: SocketServer } = require('socket.io');
const { io: socketClient } = require('socket.io-client');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const authRoutes = require('../src/routes/authRoutes');
const bookingRoutes = require('../src/routes/bookingRoutes');
const providerRoutes = require('../src/routes/providerRoutes');
const serviceRoutes = require('../src/routes/serviceRoutes');
const errorHandler = require('../src/middlewares/errorHandler');
const User = require('../src/models/User');
const { setupSocket } = require('../src/sockets/socketHandler');

let mongod, server, ioServer, baseUrl;
let passed = 0;
let total = 0;

const check = (label, condition) => {
  total += 1;
  assert.ok(condition, label);
  passed += 1;
  console.log(`[PASS] ${label}`);
};

const request = async (path, { method = 'GET', token, body } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
};

const login = async (email) => {
  const response = await request('/api/auth/login', { method: 'POST', body: { email, password: 'TestPass123!' } });
  assert.equal(response.status, 200, `login failed for ${email}`);
  return response.body.data.token;
};

const run = async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([User.init(), require('../src/models/Booking').init(), require('../src/models/Service').init()]);
  const password = 'TestPass123!';
  const customer = await User.create({ name: 'Aarav Sharma', email: 'customer@test.fixnear', password, role: 'customer', phone: '9876500101', emailVerified: true, phoneVerified: true, isActive: true, location: { type: 'Point', coordinates: [77.209, 28.614], address: 'Connaught Place, New Delhi' } });
  const provider = await User.create({ name: 'Riya Verma', email: 'provider@test.fixnear', password, role: 'provider', phone: '9876500102', emailVerified: true, phoneVerified: true, isActive: true, isAvailable: true, serviceCategory: 'plumber', hourlyRate: 650, location: { type: 'Point', coordinates: [77.215, 28.618], address: 'Central Delhi' } });
  const other = await User.create({ name: 'Kabir Mehta', email: 'other@test.fixnear', password, role: 'customer', phone: '9876500103', emailVerified: true, phoneVerified: true, isActive: true });

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/providers', providerRoutes);
  app.use('/api/bookings', bookingRoutes);
  app.use('/api/services', serviceRoutes);
  app.use(errorHandler);
  server = http.createServer(app);
  ioServer = new SocketServer(server);
  setupSocket(ioServer);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  const customerToken = await login(customer.email);
  const providerToken = await login(provider.email);
  const otherToken = await login(other.email);

  const serviceResult = await request('/api/services', { method: 'POST', token: providerToken, body: { name: 'Kitchen pipe repair', category: 'plumber', description: 'Repair leaking kitchen supply and drain pipes.', startingPrice: 899, serviceArea: 'Central Delhi' } });
  check('Provider creates a service owned by their authenticated account', serviceResult.status === 201 && String(serviceResult.body.data.service.provider) === String(provider._id));
  const serviceId = serviceResult.body.data.service._id;
  check('Customer cannot create provider services', (await request('/api/services', { method: 'POST', token: customerToken, body: {} })).status === 403);
  check('Other provider cannot edit this service', (await request(`/api/services/${serviceId}`, { method: 'PATCH', token: await login(await User.create({ name: 'Dev Patel', email: 'second-provider@test.fixnear', password, role: 'provider', phone: '9876500104', emailVerified: true, phoneVerified: true, isActive: true }).then(u => u.email)), body: { startingPrice: 2 } })).status === 404);

  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const bookingBody = { providerId: String(provider._id), serviceId, serviceCategory: 'plumber', problemDescription: 'Kitchen sink pipe is leaking under the cabinet.', address: 'Connaught Place, New Delhi', latitude: 28.614, longitude: 77.209, scheduledDate: tomorrow, timeSlot: '09:00 AM - 11:00 AM', emergency: false, price: 1 };
  await request('/api/auth/availability', { method: 'PATCH', token: providerToken, body: { isAvailable: false } });
  check('Offline provider cannot receive a new booking', (await request('/api/bookings', { method: 'POST', token: customerToken, body: bookingBody })).status === 409);
  await request('/api/auth/availability', { method: 'PATCH', token: providerToken, body: { isAvailable: true } });
  const booking = await request('/api/bookings', { method: 'POST', token: customerToken, body: bookingBody });
  check('Customer creates a booking with a provider service and receives its saved description and service area', booking.status === 201 && booking.body.booking.status === 'pending' && booking.body.booking.serviceDescription === serviceResult.body.data.service.description && booking.body.booking.serviceArea === serviceResult.body.data.service.serviceArea);
  const bookingDoc = booking.body.booking;
  check('Booking uses the provider service price, not client price', bookingDoc.hourlyRate === 899 && bookingDoc.serviceName === 'Kitchen pipe repair');
  check('Pending booking creation does not disclose participant phone numbers to the customer', !bookingDoc.customer.phone && !bookingDoc.provider.phone);
  const providerPendingBooking = await request('/api/bookings/my-bookings?limit=10', { token: providerToken });
  check('Assigned provider sees only the verified customer phone needed for a new request call action', providerPendingBooking.body.bookings[0]?.customer?.phone === customer.phone && providerPendingBooking.body.bookings[0]?.customer?.phoneVerified === true);
  check('Customer and provider see only their own bookings', (await request('/api/bookings/my-bookings', { token: customerToken })).body.bookings.length === 1 && (await request('/api/bookings/my-bookings', { token: providerToken })).body.bookings.length === 1);
  check('Unrelated user cannot read this booking', (await request(`/api/bookings/${bookingDoc._id}`, { token: otherToken })).status === 403);
  const customerSocket = socketClient(baseUrl, { auth: { token: customerToken }, transports: ['websocket'] });
  const otherSocket = socketClient(baseUrl, { auth: { token: otherToken }, transports: ['websocket'] });
  await Promise.all([new Promise((resolve, reject) => { customerSocket.once('connect', resolve); customerSocket.once('connect_error', reject); }), new Promise((resolve, reject) => { otherSocket.once('connect', resolve); otherSocket.once('connect_error', reject); })]);
  let customerRoomReceived = false, otherRoomReceived = false;
  customerSocket.on('private_test', () => { customerRoomReceived = true; });
  otherSocket.on('private_test', () => { otherRoomReceived = true; });
  customerSocket.emit('join_booking', bookingDoc._id);
  otherSocket.emit('join_booking', bookingDoc._id);
  otherSocket.emit('join_user', customer._id.toString());
  await new Promise(resolve => setTimeout(resolve, 150));
  ioServer.to(`booking_${bookingDoc._id}`).emit('private_test');
  ioServer.to(`user_${customer._id}`).emit('private_test');
  await new Promise(resolve => setTimeout(resolve, 150));
  check('Socket booking rooms admit participants and reject unrelated users', customerRoomReceived && !otherRoomReceived);
  customerSocket.disconnect(); otherSocket.disconnect();
  check('Unauthenticated users cannot create bookings', (await request('/api/bookings', { method: 'POST', body: {} })).status === 401);
  check('Invalid time windows are rejected', (await request('/api/bookings', { method: 'POST', token: customerToken, body: { providerId: String(provider._id), serviceCategory: 'plumber', problemDescription: 'Pipe leakage needs an inspection today.', address: 'Central Delhi', latitude: 28.614, longitude: 77.209, scheduledDate: tomorrow, timeSlot: 'Any time', emergency: false } })).status === 400);

  check('Customer cannot accept their booking', (await request(`/api/bookings/${bookingDoc._id}/status`, { method: 'PATCH', token: customerToken, body: { status: 'accepted' } })).status === 403);
  const accepted = await request(`/api/bookings/${bookingDoc._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'accepted' } });
  check('Provider accepts the pending request and participants receive contact details afterward', accepted.body.booking.status === 'accepted' && accepted.body.booking.customer.phone === customer.phone && accepted.body.booking.provider.phone === provider.phone);
  check('Provider booking DTO exposes backend-authorized next status after acceptance', JSON.stringify(accepted.body.booking.allowedProviderStatuses) === JSON.stringify(['provider_on_the_way']));
  check('Provider cannot skip the on-the-way state', (await request(`/api/bookings/${bookingDoc._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'in_progress' } })).status === 400);
  const onTheWay = await request(`/api/bookings/${bookingDoc._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'provider_on_the_way' } });
  check('On-the-way transition returns only the backend-authorized in-progress status', onTheWay.body.booking.status === 'provider_on_the_way' && JSON.stringify(onTheWay.body.booking.allowedProviderStatuses) === JSON.stringify(['in_progress']));
  const inProgress = await request(`/api/bookings/${bookingDoc._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'in_progress' } });
  check('Work-start transition returns only the backend-authorized completed status', inProgress.body.booking.status === 'in_progress' && JSON.stringify(inProgress.body.booking.allowedProviderStatuses) === JSON.stringify(['completed']));
  const completed = await request(`/api/bookings/${bookingDoc._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'completed' } });
  check('Completed booking returns no further provider status actions', completed.body.booking.status === 'completed' && completed.body.booking.allowedProviderStatuses.length === 0);
  const rejectable = await request('/api/bookings', { method: 'POST', token: customerToken, body: { providerId: String(provider._id), serviceCategory: 'plumber', problemDescription: 'Please inspect the bathroom faucet and repair it.', address: 'Connaught Place, New Delhi', latitude: 28.614, longitude: 77.209, scheduledDate: tomorrow, timeSlot: '11:00 AM - 01:00 PM', emergency: false } });
  const missingReason = await request(`/api/bookings/${rejectable.body.booking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'rejected' } });
  const rejected = await request(`/api/bookings/${rejectable.body.booking._id}/status`, { method: 'PATCH', token: providerToken, body: { status: 'rejected', rejectionReason: 'Fully booked on this date.' } });
  check('Provider must provide a reason to reject a request', rejectable.status === 201 && missingReason.status === 400 && rejected.body.booking.status === 'rejected');

  await request('/api/auth/availability', { method: 'PATCH', token: providerToken, body: { isAvailable: true } });
  const nearby = await request('/api/providers/nearby?lng=77.209&lat=28.614&category=plumber&page=1&limit=5');
  check('Nearby search returns explicitly available providers using [longitude, latitude]', nearby.status === 200 && nearby.body.providers.some(p => String(p._id) === String(provider._id) && p.isAvailable === true && p.location.coordinates[0] === 77.215 && p.location.coordinates[1] === 28.618));
  check('Nearby provider results are paginated and omit private contact fields', nearby.status === 200 && nearby.body.pagination.page === 1 && nearby.body.providers.every(p => !p.email && !p.phone && !p.password && p.rating === undefined));
  const unavailableQuery = await request('/api/providers/nearby?lng=77.209&lat=28.614&isAvailable=false');
  check('Nearby search never returns unavailable providers even when asked for them', unavailableQuery.status === 200 && unavailableQuery.body.providers.every(p => p.isAvailable === true));
  check('Unavailable ratings cannot be used as a filter', (await request('/api/providers/nearby?lng=77.209&lat=28.614&minRating=4.5')).status === 400);

  console.log(`Dashboard integration summary: ${passed}/${total} passed.`);
};

run().catch((error) => { console.error('[FAIL]', error.stack || error.message); process.exitCode = 1; }).finally(async () => {
  if (ioServer) await new Promise(resolve => ioServer.close(resolve));
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});

