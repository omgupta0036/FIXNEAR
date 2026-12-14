process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'saved-messaging-test-secret-at-least-32-characters';

const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const http = require('node:http');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const { Server } = require('socket.io');
const { io: connectSocket } = require('socket.io-client');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');
const Booking = require('../src/models/Booking');
const SavedProfessional = require('../src/models/SavedProfessional');
const Conversation = require('../src/models/Conversation');
const Message = require('../src/models/Message');
const Notification = require('../src/models/Notification');
const { setupSocket } = require('../src/sockets/socketHandler');

let mongod, server, io, app, customer, provider, outsider, booking, tokens;
const request = async (path, { method = 'GET', token, body } = {}) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
};
const connect = (token) => new Promise((resolve, reject) => {
  const client = connectSocket(`http://127.0.0.1:${server.address().port}`, { auth: { token }, reconnection: false, transports: ['websocket'] });
  const timer = setTimeout(() => reject(new Error('socket connection timeout')), 3000);
  client.once('connect', () => { clearTimeout(timer); resolve(client); });
  client.once('connect_error', (error) => { clearTimeout(timer); reject(error); });
});
const ack = (socket, event, payload) => new Promise((resolve) => socket.emit(event, payload, resolve));

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('fixnear_saved_messaging_test'));
  await Promise.all([User.init(), Booking.init(), SavedProfessional.init(), Conversation.init(), Message.init()]);
  await Notification.init();
  customer = await User.create({ name: 'Message Customer', email: 'message-customer@test.fixnear', password: 'TestPass123!', phone: '9876502101', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  provider = await User.create({ name: 'Message Provider', email: 'message-provider@test.fixnear', password: 'TestPass123!', phone: '9876502102', role: 'provider', serviceCategory: 'plumber', emailVerified: true, phoneVerified: true, isActive: true });
  outsider = await User.create({ name: 'Other Customer', email: 'message-outsider@test.fixnear', password: 'TestPass123!', phone: '9876502103', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  booking = await Booking.create({ customer: customer._id, provider: provider._id, serviceCategory: 'plumber', problemDescription: 'Test conversation on a real associated booking.', hourlyRate: 500, serviceName: 'Tap repair' });
  tokens = Object.fromEntries([customer, provider, outsider].map((user) => [String(user._id), jwt.sign({ id: String(user._id) }, process.env.JWT_SECRET)]));
  app = express(); app.use(express.json());
  app.use('/api/saved-professionals', require('../src/routes/savedProfessionalRoutes'));
  app.use('/api/conversations', require('../src/routes/conversationRoutes'));
  app.use('/api/notifications', require('../src/routes/notificationRoutes'));
  server = http.createServer(app); io = new Server(server); app.set('io', io); setupSocket(io);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
});

after(async () => {
  io?.close(); server?.closeAllConnections();
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect(); await mongod?.stop();
});

test('saved professionals persist, prevent duplicates, remove cleanly and isolate customer lists', async () => {
  const customerToken = tokens[String(customer._id)];
  const first = await request(`/api/saved-professionals/${provider._id}`, { method: 'POST', token: customerToken });
  const duplicate = await request(`/api/saved-professionals/${provider._id}`, { method: 'POST', token: customerToken });
  assert.equal(first.status, 201); assert.equal(duplicate.status, 200);
  const persisted = await request('/api/saved-professionals', { token: customerToken });
  assert.equal(persisted.body.data.professionals.length, 1);
  assert.equal(String(persisted.body.data.professionals[0].provider._id), String(provider._id));
  assert.equal(persisted.body.data.professionals[0].provider.password, undefined);
  const isolated = await request('/api/saved-professionals', { token: tokens[String(outsider._id)] });
  assert.equal(isolated.body.data.professionals.length, 0);
  const forbidden = await request(`/api/saved-professionals/${provider._id}`, { method: 'POST', token: tokens[String(provider._id)] });
  assert.equal(forbidden.status, 403);
  const removed = await request(`/api/saved-professionals/${provider._id}`, { method: 'DELETE', token: customerToken });
  assert.equal(removed.status, 200);
  assert.equal((await request('/api/saved-professionals', { token: customerToken })).body.data.professionals.length, 0);
});

test('booking participants can persist messages, receive live delivery, and update unread/read state', async () => {
  const customerToken = tokens[String(customer._id)];
  const providerToken = tokens[String(provider._id)];
  const opened = await request('/api/conversations', { method: 'POST', token: customerToken, body: { bookingId: String(booking._id) } });
  assert.equal(opened.status, 200);
  const conversationId = opened.body.data.conversation._id;
  const deniedOpen = await request('/api/conversations', { method: 'POST', token: tokens[String(outsider._id)], body: { bookingId: String(booking._id) } });
  assert.equal(deniedOpen.status, 404);
  const deniedRead = await request(`/api/conversations/${conversationId}/messages`, { token: tokens[String(outsider._id)] });
  assert.equal(deniedRead.status, 404);

  const customerSocket = await connect(customerToken);
  const providerSocket = await connect(providerToken);
  const outsiderSocket = await connect(tokens[String(outsider._id)]);
  const customerJoin = await ack(customerSocket, 'messages:join', { conversationId });
  const providerJoin = await ack(providerSocket, 'messages:join', { conversationId });
  const outsiderJoin = await ack(outsiderSocket, 'messages:join', { conversationId });
  assert.equal(customerJoin.success, true); assert.equal(providerJoin.success, true); assert.equal(outsiderJoin.success, false);
  let delivered;
  let deliveredNotification;
  providerSocket.once('messages:new', (event) => { delivered = event; });
  providerSocket.once('notification:new', (event) => { deliveredNotification = event; });
  const socketMessage = await ack(customerSocket, 'messages:send', { conversationId, clientMessageId: 'socket-message-0001', text: 'I will be available for the appointment.' });
  assert.equal(socketMessage.success, true);
  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(delivered?.message?.text, 'I will be available for the appointment.');
  await new Promise((resolve) => setTimeout(resolve, 50));
  const providerMessageNotification = await Notification.findOne({ recipientId: provider._id, bookingId: booking._id, type: 'message_received' });
  assert.equal(deliveredNotification?._id, String(providerMessageNotification?._id));
  assert.equal(await Notification.countDocuments({ recipientId: provider._id, type: 'message_received' }), 1);
  const notificationList = await request('/api/notifications', { token: providerToken });
  assert.equal(notificationList.body.data.unreadCount, 1);
  const marked = await request(`/api/notifications/${providerMessageNotification._id}/read`, { method: 'PATCH', token: providerToken });
  assert.equal(marked.body.data.unreadCount, 0);
  const markedAgain = await request(`/api/notifications/${providerMessageNotification._id}/read`, { method: 'PATCH', token: providerToken });
  assert.equal(markedAgain.body.data.changed, false);
  assert.equal(markedAgain.body.data.unreadCount, 0);
  const deniedNotification = await request(`/api/notifications/${providerMessageNotification._id}/read`, { method: 'PATCH', token: tokens[String(outsider._id)] });
  assert.equal(deniedNotification.status, 404);
  const providerConversations = await request('/api/conversations', { token: providerToken });
  assert.equal(providerConversations.body.data.conversations[0].unreadCount, 1);
  const history = await request(`/api/conversations/${conversationId}/messages`, { token: providerToken });
  assert.equal(history.body.data.messages.length, 1);
  assert.ok(history.body.data.messages[0].readAt);
  const afterRead = await request('/api/conversations', { token: providerToken });
  assert.equal(afterRead.body.data.conversations[0].unreadCount, 0);
  const secondMessage = await request(`/api/conversations/${conversationId}/messages`, { method: 'POST', token: customerToken, body: { text: 'A second update for the appointment.', clientMessageId: 'customer-message-0002' } });
  assert.equal(secondMessage.status, 201);
  assert.equal((await request('/api/notifications', { token: providerToken })).body.data.unreadCount, 1);
  await request(`/api/conversations/${conversationId}/messages`, { token: providerToken });
  assert.equal((await request('/api/notifications', { token: providerToken })).body.data.unreadCount, 0);
  const restSent = await request(`/api/conversations/${conversationId}/messages`, { method: 'POST', token: providerToken, body: { text: 'Thanks, confirmed.', clientMessageId: 'rest-message-00001' } });
  assert.equal(restSent.status, 201);
  const duplicate = await request(`/api/conversations/${conversationId}/messages`, { method: 'POST', token: providerToken, body: { text: 'Thanks, confirmed.', clientMessageId: 'rest-message-00001' } });
  assert.equal(duplicate.status, 200);
  assert.equal(await Message.countDocuments({ conversationId }), 2);
  customerSocket.disconnect(); providerSocket.disconnect(); outsiderSocket.disconnect();
});
