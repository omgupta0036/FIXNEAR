process.env.NODE_ENV = 'development';
process.env.PLATFORM_COMMISSION_RATE_BPS = '1000';
process.env.SMS_PROVIDER = 'mock';
process.env.EMAIL_PROVIDER = 'mock';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.DEV_OTP_ACCESS_KEY = 'customer-profile-test-key-minimum-32-characters';
process.env.JWT_SECRET = 'customer-profile-test-jwt-secret';
process.env.PORT = '0';
process.env.MONGO_SERVER_SELECTION_TIMEOUT_MS = '5000';

const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const User = require('../src/models/User');

let mongod;
let server;
let serverModule;
let checks = 0;
let passed = 0;

const check = (label, condition) => {
  checks += 1;
  assert.ok(condition, label);
  passed += 1;
  console.log(`[PASS] ${label}`);
};

const request = async (path, { method = 'GET', token, body, otpKey } = {}) => {
  const response = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...(otpKey ? { 'x-dev-otp-key': otpKey } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  return { status: response.status, body: await response.json() };
};

const run = async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGO_URI = mongod.getUri('fixnear_customer_profile_test');
  serverModule = require('../server');
  server = serverModule.server;
  await serverModule.startServer();
  await User.init();

  const user = await User.create({ name: 'Profile Customer', email: 'profile-customer@test.fixnear', password: 'ProfilePass123!', phone: '9876543301', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true, location: { type: 'Point', address: 'Existing address', coordinates: [77.2, 28.6] } });
  const another = await User.create({ name: 'Other Customer', email: 'profile-other@test.fixnear', password: 'ProfilePass123!', phone: '9876543302', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const login = await request('/api/auth/login', { method: 'POST', body: { email: user.email, password: 'ProfilePass123!' } });
  const token = login.body?.data?.token;
  check('Customer profile test account authenticates', login.status === 200 && Boolean(token));

  const me = await request('/api/auth/me', { token });
  check('Authenticated profile includes saved location and verification flags, but no password or pending OTP fields', me.status === 200 && me.body.data.user.location.address === 'Existing address' && me.body.data.user.emailVerified && me.body.data.user.phoneVerified && !('password' in me.body.data.user) && !('phoneOtpHash' in me.body.data.user));

  const profile = await request('/api/auth/profile', { method: 'PATCH', token, body: { name: 'Updated Profile Customer', address: 'New saved address', longitude: 77.21, latitude: 28.61 } });
  check('Customer can save name and address through the existing profile API', profile.status === 200 && profile.body.data.user.name === 'Updated Profile Customer' && profile.body.data.user.location.address === 'New saved address');
  const directPhone = await request('/api/auth/profile', { method: 'PATCH', token, body: { phone: '9876543399' } });
  check('Unverified direct phone changes are rejected', directPhone.status === 400);

  const duplicatePhone = await request('/api/auth/profile/phone/request', { method: 'POST', token, body: { phone: another.phone } });
  check('Phone change rejects a number already registered to another account', duplicatePhone.status === 409);
  const phoneRequest = await request('/api/auth/profile/phone/request', { method: 'POST', token, body: { phone: '9876543399' } });
  check('Phone change sends an OTP through the configured mock SMS provider without returning the OTP', phoneRequest.status === 200 && phoneRequest.body.data.phoneOtpSent && !JSON.stringify(phoneRequest.body).match(/\b\d{6}\b/));
  const devOtp = await request(`/api/dev/otp/phone?pendingId=phone_change_${user._id}`, { otpKey: process.env.DEV_OTP_ACCESS_KEY });
  const incorrectCode = devOtp.body?.data?.otp === '000000' ? '000001' : '000000';
  const wrongOtp = await request('/api/auth/profile/phone/verify', { method: 'POST', token, body: { otp: incorrectCode } });
  const cooldown = await request('/api/auth/profile/phone/request', { method: 'POST', token, body: { phone: '9876543399' } });
  check('Incorrect phone OTP is rejected and resend cooldown is enforced', wrongOtp.status === 400 && cooldown.status === 429);
  const verified = await request('/api/auth/profile/phone/verify', { method: 'POST', token, body: { otp: devOtp.body?.data?.otp } });
  check('Correct protected development OTP changes and verifies the mobile number', devOtp.status === 200 && verified.status === 200 && verified.body.data.user.phone === '9876543399' && verified.body.data.user.phoneVerified === true);
  await request('/api/auth/profile/phone/request', { method: 'POST', token, body: { phone: '9876543395' } });
  const cancelledCode = await request(`/api/dev/otp/phone?pendingId=phone_change_${user._id}`, { otpKey: process.env.DEV_OTP_ACCESS_KEY });
  const cancelledChange = await request('/api/auth/profile/phone', { method: 'DELETE', token });
  const cancelledVerify = await request('/api/auth/profile/phone/verify', { method: 'POST', token, body: { otp: cancelledCode.body.data.otp } });
  check('Cancelling a phone change clears the pending OTP and prevents later verification', cancelledChange.status === 200 && cancelledVerify.status === 400);

  const wrongPassword = await request('/api/auth/password', { method: 'PATCH', token, body: { currentPassword: 'WrongCurrent123!', newPassword: 'NewProfilePass456!' } });
  check('Password change requires the correct current password', wrongPassword.status === 401);
  const changedPassword = await request('/api/auth/password', { method: 'PATCH', token, body: { currentPassword: 'ProfilePass123!', newPassword: 'NewProfilePass456!' } });
  const oldLogin = await request('/api/auth/login', { method: 'POST', body: { email: user.email, password: 'ProfilePass123!' } });
  const newLogin = await request('/api/auth/login', { method: 'POST', body: { email: user.email, password: 'NewProfilePass456!' } });
  check('Password change hashes the new password and changes subsequent login', changedPassword.status === 200 && oldLogin.status === 401 && newLogin.status === 200);

  const expiryAccount = await User.create({ name: 'Expiry Customer', email: 'profile-expiry@test.fixnear', password: 'ProfilePass123!', phone: '9876543303', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const expiryLogin = await request('/api/auth/login', { method: 'POST', body: { email: expiryAccount.email, password: 'ProfilePass123!' } });
  const expiryToken = expiryLogin.body.data.token;
  await request('/api/auth/profile/phone/request', { method: 'POST', token: expiryToken, body: { phone: '9876543398' } });
  const expiredOtp = await request(`/api/dev/otp/phone?pendingId=phone_change_${expiryAccount._id}`, { otpKey: process.env.DEV_OTP_ACCESS_KEY });
  await User.findByIdAndUpdate(expiryAccount._id, { $set: { phoneOtpExpiresAt: new Date(Date.now() - 1000) } });
  const expiredVerification = await request('/api/auth/profile/phone/verify', { method: 'POST', token: expiryToken, body: { otp: expiredOtp.body.data.otp } });
  check('Expired phone-change OTP is rejected', expiredVerification.status === 400 && /expired/i.test(expiredVerification.body.message));

  const attemptsAccount = await User.create({ name: 'Attempts Customer', email: 'profile-attempts@test.fixnear', password: 'ProfilePass123!', phone: '9876543304', role: 'customer', emailVerified: true, phoneVerified: true, isActive: true });
  const attemptsLogin = await request('/api/auth/login', { method: 'POST', body: { email: attemptsAccount.email, password: 'ProfilePass123!' } });
  const attemptsToken = attemptsLogin.body.data.token;
  await request('/api/auth/profile/phone/request', { method: 'POST', token: attemptsToken, body: { phone: '9876543397' } });
  const attemptsOtp = await request(`/api/dev/otp/phone?pendingId=phone_change_${attemptsAccount._id}`, { otpKey: process.env.DEV_OTP_ACCESS_KEY });
  const wrongAttemptCode = attemptsOtp.body.data.otp === '000000' ? '000001' : '000000';
  let finalWrongAttempt;
  for (let attempt = 0; attempt < 5; attempt += 1) finalWrongAttempt = await request('/api/auth/profile/phone/verify', { method: 'POST', token: attemptsToken, body: { otp: wrongAttemptCode } });
  const lockedAttempt = await request('/api/auth/profile/phone/verify', { method: 'POST', token: attemptsToken, body: { otp: wrongAttemptCode } });
  check('Phone-change OTP enforces the incorrect-attempt limit', finalWrongAttempt.status === 400 && lockedAttempt.status === 429);

  console.log(`Customer profile integration summary: ${passed}/${checks} passed.`);
};

run().catch((error) => {
  console.error('[FAIL] Customer profile integration suite failed:', error.name);
  process.exitCode = 1;
}).finally(async () => {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  await mongoose.disconnect().catch(() => {});
  if (mongod) await mongod.stop().catch(() => {});
});
