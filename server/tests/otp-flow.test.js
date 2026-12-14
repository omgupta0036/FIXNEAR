const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const http = require('node:http');

process.env.NODE_ENV = 'development';
process.env.SMS_PROVIDER = 'mock';
process.env.DEV_OTP_ACCESS_KEY = crypto.randomBytes(32).toString('hex');
process.env.OTP_PEPPER = crypto.randomBytes(32).toString('hex');
process.env.JWT_SECRET = crypto.randomBytes(48).toString('hex');
process.env.EMAIL_PROVIDER = 'resend';
process.env.EMAIL_FROM = 'FixNear Test <otp@example.test>';
process.env.RESEND_API_KEY = 'test-resend-key';
process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';

const mongoose = require('mongoose');
const express = require('express');
const bcrypt = require('bcryptjs');
const { MongoMemoryServer } = require('mongodb-memory-server');
const nodemailer = require('nodemailer');
const { validateOtpProviderConfig } = require('../src/config/otpProviders');
const { validateRegistration } = require('../src/utils/authValidation');
const { sendEmailOtp } = require('../src/services/notificationService');
const PendingRegistration = require('../src/models/PendingRegistration');
const User = require('../src/models/User');
const authRoutes = require('../src/routes/authRoutes');
const { register } = require('../src/controllers/authController');
const devOtpRoutes = require('../src/routes/devOtpRoutes');
const errorHandler = require('../src/middlewares/errorHandler');
const { checkOtp, assignOtp, generateOtp } = require('../src/services/otpService');
const { saveDevEmailOtp } = require('../src/services/devOtpStore');
const { isLoopbackAddress } = require('../src/middlewares/localDevOtpAccess');
const { isCurrentAccountAllowed } = require('../src/sockets/socketHandler');

const originalFetch = global.fetch;
const originalCreateTransport = nodemailer.createTransport;
const deliveredEmails = [];
const resendRejectedRecipients = new Set();
let resendRequestCount = 0;
let mongod;
let server;
let baseUrl;
let passed = 0;
let total = 0;

const check = (label, condition) => {
  total += 1;
  assert.ok(condition, label);
  passed += 1;
  console.log(`[PASS] ${label}`);
};

const request = async (path, { method = 'GET', body, headers = {} } = {}) => {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...headers
    },
    body: body ? JSON.stringify(body) : undefined
  });
  return { status: response.status, body: await response.json() };
};

const validRegistration = (overrides = {}) => ({
  name: 'OTP Flow Customer',
  email: `otp-${crypto.randomUUID()}@example.test`,
  phone: `9${String(crypto.randomInt(100000000, 999999999))}`,
  password: 'Password1!',
  confirmPassword: 'Password1!',
  role: 'customer',
  address: 'Test Street, New Delhi',
  ...overrides
});

const startRegistration = async (payload) => {
  const response = await request('/api/auth/register', { method: 'POST', body: payload });
  assert.equal(response.status, 201, response.body.message);
  assert.equal(response.body.success, true);
  assert.equal(typeof response.body.data?.pendingId, 'string');
  assert.equal(typeof response.body.data?.phoneVerificationRequired, 'boolean');
  assert.equal(response.body.pendingId, undefined);
  assert.equal(JSON.stringify(response.body).includes('otp'), false);
  return {
    pendingId: response.body.data.pendingId,
    phoneVerificationRequired: response.body.data.phoneVerificationRequired
  };
};

const getLocalPhoneOtp = async (pendingId, key = process.env.DEV_OTP_ACCESS_KEY) => {
  const response = await request(`/api/dev/otp/phone?pendingId=${encodeURIComponent(pendingId)}`, {
    headers: key ? { 'x-dev-otp-key': key } : {}
  });
  return response;
};

const getLocalEmailOtp = async (pendingId, key = process.env.DEV_OTP_ACCESS_KEY) => request(`/api/dev/otp/email?pendingId=${encodeURIComponent(pendingId)}`, {
  headers: key ? { 'x-dev-otp-key': key } : {}
});

const emailCodeFor = (address) => {
  const email = deliveredEmails.findLast((message) => message.to[0] === address);
  assert.ok(email, `No mocked Resend message captured for ${address}`);
  const match = email.text.match(/code is (\d{6})/);
  assert.ok(match, 'Resend email body should contain a six-digit OTP.');
  return match[1];
};

const testProviderConfiguration = () => {
  assert.throws(
    () => validateOtpProviderConfig({
      NODE_ENV: 'production',
      SMS_PROVIDER: 'mock',
      DEV_OTP_ACCESS_KEY: 'a'.repeat(64),
      EMAIL_PROVIDER: 'resend', RESEND_API_KEY: 'resend',
      EMAIL_FROM: 'otp@example.test'
    }),
    /only when NODE_ENV=development/
  );
  check('Production rejects SMS_PROVIDER=mock', true);

  assert.throws(() => validateOtpProviderConfig({
    NODE_ENV: 'production', EMAIL_PROVIDER: 'mock', SMS_PROVIDER: 'msg91',
    MSG91_AUTH_KEY: 'msg91-key', MSG91_TEMPLATE_ID: 'template',
    DEV_OTP_ACCESS_KEY: 'a'.repeat(64), RESEND_API_KEY: 'resend', EMAIL_FROM: 'otp@example.test'
  }), /EMAIL_PROVIDER=mock is allowed only when NODE_ENV=development/);
  check('Production rejects mock email delivery', true);

  check('Development mock email config does not require Resend delivery credentials',
    validateOtpProviderConfig({ NODE_ENV: 'development', EMAIL_PROVIDER: 'mock', SMS_PROVIDER: 'mock', DEV_OTP_ACCESS_KEY: 'a'.repeat(64) }).emailProvider === 'mock');

  const acceptedBrevo = validateOtpProviderConfig({
    NODE_ENV: 'production', PHONE_VERIFICATION_MODE: 'email_only', EMAIL_PROVIDER: 'brevo_smtp',
    BREVO_SMTP_HOST: 'smtp-relay.brevo.com', BREVO_SMTP_PORT: '587',
    BREVO_SMTP_USER: 'smtp-user@example.test', BREVO_SMTP_KEY: 'mock-smtp-key',
    BREVO_SENDER_EMAIL: 'verified@example.test', BREVO_SENDER_NAME: 'FixNear'
  });
  check('Production accepts brevo_smtp with valid SMTP settings and no SMS configuration',
    acceptedBrevo.emailProvider === 'brevo_smtp' && acceptedBrevo.smsProvider === '' && acceptedBrevo.phoneVerificationMode === 'email_only');

  const productionEmailOnly = validateOtpProviderConfig({
    NODE_ENV: 'production',
    PHONE_VERIFICATION_MODE: 'email_only',
    EMAIL_PROVIDER: 'resend',
    RESEND_API_KEY: 'test-resend-key',
    EMAIL_FROM: 'FixNear Test <otp@example.test>'
  });
  check('Production email-only configuration needs Resend but no SMS provider or credentials',
    productionEmailOnly.emailProvider === 'resend' &&
    productionEmailOnly.phoneVerificationMode === 'email_only' &&
    productionEmailOnly.smsProvider === '');

  assert.throws(() => validateOtpProviderConfig({
    NODE_ENV: 'production',
    PHONE_VERIFICATION_MODE: 'email_only',
    EMAIL_PROVIDER: 'resend'
  }), /RESEND_API_KEY and EMAIL_FROM are required/);
  check('Production email-only configuration still requires Resend credentials and sender', true);

  assert.throws(() => validateOtpProviderConfig({ NODE_ENV: 'production', EMAIL_PROVIDER: 'unsupported_mailer' }), /Unsupported EMAIL_PROVIDER 'unsupported_mailer'. Use resend, brevo_smtp, or mock/);
  check('Unsupported email providers are rejected with the supported values listed', true);

  check('Development allows email-only registration mode', validateOtpProviderConfig({
    NODE_ENV: 'development',
    PHONE_VERIFICATION_MODE: 'email_only',
    SMS_PROVIDER: 'mock',
    DEV_OTP_ACCESS_KEY: 'a'.repeat(64),
    RESEND_API_KEY: 'resend',
    EMAIL_FROM: 'otp@example.test'
  }).phoneVerificationMode === 'email_only');

  assert.throws(
    () => validateOtpProviderConfig({
      NODE_ENV: 'development',
      SMS_PROVIDER: 'mock',
      DEV_OTP_ACCESS_KEY: 'short',
      RESEND_API_KEY: 'resend',
      EMAIL_FROM: 'otp@example.test'
    }),
    /at least 32 characters/
  );
  check('Mock OTP access requires a long local access key', true);

  check('MSG91 configuration remains available', validateOtpProviderConfig({
    NODE_ENV: 'production',
    SMS_PROVIDER: 'msg91',
    MSG91_AUTH_KEY: 'msg91-key',
    MSG91_TEMPLATE_ID: 'template',
    RESEND_API_KEY: 'resend',
    EMAIL_FROM: 'otp@example.test'
  }).smsProvider === 'msg91');

  check('Twilio accepts the existing TWILIO_PHONE_NUMBER setting', validateOtpProviderConfig({
    NODE_ENV: 'production',
    SMS_PROVIDER: 'twilio',
    TWILIO_ACCOUNT_SID: 'sid',
    TWILIO_AUTH_TOKEN: 'token',
    TWILIO_PHONE_NUMBER: '+15005550006',
    RESEND_API_KEY: 'resend',
    EMAIL_FROM: 'otp@example.test'
  }).smsProvider === 'twilio');
};

const testOtpPrimitives = () => {
  const pending = {
    emailOtpAttempts: 0,
    emailResendCount: 0,
    phoneOtpAttempts: 0,
    phoneResendCount: 0
  };
  const otp = generateOtp();
  check('OTP generation returns a cryptographically generated six-digit code', /^[0-9]{6}$/.test(otp));
  assignOtp(pending, 'phone', otp);
  check('OTP is stored only as a hash in the pending record', pending.phoneOtpHash !== otp && /^[a-f\d]{64}$/.test(pending.phoneOtpHash));

  const wrong = otp === '000000' ? '000001' : '000000';
  check('Incorrect OTP is rejected and increments the attempt count', !checkOtp(pending, 'phone', wrong).ok && pending.phoneOtpAttempts === 1);
  check('Correct OTP passes the existing hash verification', checkOtp(pending, 'phone', otp).ok);

  pending.phoneOtpExpiresAt = new Date(Date.now() - 1);
  check('Expired OTP is rejected', /expired/i.test(checkOtp(pending, 'phone', otp).message));
  check('Loopback helper rejects non-local clients', !isLoopbackAddress('192.0.2.1') && isLoopbackAddress('::ffff:127.0.0.1'));
};

const testCustomerFlow = async () => {
  const registration = validRegistration();
  const { pendingId, phoneVerificationRequired } = await startRegistration(registration);
  check('Customer response reports the required phone verification step', phoneVerificationRequired === true);

  check('Email OTP is sent through the configured Resend integration', deliveredEmails.some((message) => message.to[0] === registration.email));
  const storedBeforeEmailVerification = await PendingRegistration.findOne({ pendingId });
  check('Email OTP is hashed in MongoDB', storedBeforeEmailVerification.emailOtpHash !== emailCodeFor(registration.email));
  check('No User account exists before verification', !(await User.exists({ email: registration.email })));

  const noKey = await getLocalPhoneOtp(pendingId, '');
  check('Local OTP retrieval is protected by the development access key', noKey.status === 404);

  const prematureActivation = await request('/api/auth/complete-registration', {
    method: 'POST', body: { pendingId }
  });
  check('Account activation is rejected before either verification', prematureActivation.status === 400);

  const emailOtp = emailCodeFor(registration.email);
  const emailWrong = emailOtp === '000000' ? '000001' : '000000';
  const wrongEmail = await request('/api/auth/verify/email', {
    method: 'POST', body: { pendingId, otp: emailWrong }
  });
  check('Incorrect email OTP is rejected', wrongEmail.status === 400);

  const emailCooldown = await request('/api/auth/resend/email', {
    method: 'POST', body: { pendingId }
  });
  check('Email OTP resend cooldown remains enforced', emailCooldown.status === 429);

  await PendingRegistration.updateOne(
    { pendingId },
    { $set: { emailOtpExpiresAt: new Date(Date.now() - 1000) } }
  );
  const expiredEmail = await request('/api/auth/verify/email', {
    method: 'POST', body: { pendingId, otp: emailOtp }
  });
  check('Expired email OTP remains rejected', expiredEmail.status === 400 && /expired/i.test(expiredEmail.body.message));

  await PendingRegistration.updateOne(
    { pendingId },
    { $set: { emailOtpSentAt: new Date(Date.now() - 61000) } }
  );
  const emailResend = await request('/api/auth/resend/email', {
    method: 'POST', body: { pendingId }
  });
  check('Email OTP can be resent after its cooldown', emailResend.status === 200);
  const resentEmailOtp = emailCodeFor(registration.email);

  const emailVerified = await request('/api/auth/verify/email', {
    method: 'POST', body: { pendingId, otp: resentEmailOtp }
  });
  check('Correct email OTP verifies email and sends mock SMS without returning the code',
    emailVerified.status === 200 && emailVerified.body.data.phoneOtpSent === true && !JSON.stringify(emailVerified.body).includes(emailOtp));

  const beforePhone = await request('/api/auth/complete-registration', {
    method: 'POST', body: { pendingId }
  });
  check('Account activation is rejected until phone verification succeeds', beforePhone.status === 400);

  const firstPhoneOtpResponse = await getLocalPhoneOtp(pendingId);
  check('Development phone OTP is available only from the protected local mechanism',
    firstPhoneOtpResponse.status === 200 && /^[0-9]{6}$/.test(firstPhoneOtpResponse.body.data.otp));
  const firstPhoneOtp = firstPhoneOtpResponse.body.data.otp;

  const cooldown = await request('/api/auth/resend/phone', { method: 'POST', body: { pendingId } });
  check('Phone OTP resend cooldown is enforced', cooldown.status === 429);

  await PendingRegistration.updateOne(
    { pendingId },
    { $set: { phoneOtpExpiresAt: new Date(Date.now() - 1000) } }
  );
  const expired = await request('/api/auth/verify/phone', {
    method: 'POST', body: { pendingId, otp: firstPhoneOtp }
  });
  check('Expired phone OTP is rejected', expired.status === 400 && /expired/i.test(expired.body.message));

  await PendingRegistration.updateOne(
    { pendingId },
    { $set: { phoneOtpSentAt: new Date(Date.now() - 61000) } }
  );
  const resend = await request('/api/auth/resend/phone', { method: 'POST', body: { pendingId } });
  check('Phone OTP can be resent after the cooldown', resend.status === 200);

  const secondOtpResponse = await getLocalPhoneOtp(pendingId);
  assert.equal(secondOtpResponse.status, 200);
  const secondPhoneOtp = secondOtpResponse.body.data.otp;
  const wrongPhone = secondPhoneOtp === '000000' ? '000001' : '000000';

  let lastWrong;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    lastWrong = await request('/api/auth/verify/phone', {
      method: 'POST', body: { pendingId, otp: wrongPhone }
    });
  }
  check('Phone OTP attempt limit rejects repeated incorrect codes', lastWrong.status === 400 && /attempt/i.test(lastWrong.body.message));

  const correctAfterLimit = await request('/api/auth/verify/phone', {
    method: 'POST', body: { pendingId, otp: secondPhoneOtp }
  });
  check('Attempt limit prevents bypass with the correct OTP', correctAfterLimit.status === 400);

  await PendingRegistration.updateOne(
    { pendingId },
    { $set: { phoneOtpSentAt: new Date(Date.now() - 61000) } }
  );
  const finalResend = await request('/api/auth/resend/phone', { method: 'POST', body: { pendingId } });
  assert.equal(finalResend.status, 200);
  const finalOtp = (await getLocalPhoneOtp(pendingId)).body.data.otp;
  const phoneVerified = await request('/api/auth/verify/phone', {
    method: 'POST', body: { pendingId, otp: finalOtp }
  });
  check('Correct phone OTP verifies the phone after resend', phoneVerified.status === 200);

  const completed = await request('/api/auth/complete-registration', {
    method: 'POST', body: { pendingId }
  });
  check('Account activates only after both verifications and returns the existing session contract',
    completed.status === 201 && completed.body.data.user.email === registration.email && Boolean(completed.body.data.token));
  check('Activated account stores both verification flags',
    completed.body.data.user.emailVerified === true && completed.body.data.user.phoneVerified === true && completed.body.data.user.isActive === true);
  check('Pending record and its OTP hashes are removed after activation', !(await PendingRegistration.exists({ pendingId })));
};

const testProviderFlow = async () => {
  const registration = validRegistration({
    role: 'provider',
    serviceCategory: 'electrician',
    hourlyRate: 650,
    experienceYears: 4,
    bio: 'Residential electrical repairs.'
  });
  const { pendingId } = await startRegistration(registration);
  const emailOtp = emailCodeFor(registration.email);
  const emailVerified = await request('/api/auth/verify/email', {
    method: 'POST', body: { pendingId, otp: emailOtp }
  });
  assert.equal(emailVerified.status, 200);
  const phoneOtp = (await getLocalPhoneOtp(pendingId)).body.data.otp;
  assert.equal((await request('/api/auth/verify/phone', {
    method: 'POST', body: { pendingId, otp: phoneOtp }
  })).status, 200);
  const completed = await request('/api/auth/complete-registration', {
    method: 'POST', body: { pendingId }
  });
  check('Provider account activates after email and mock phone verification',
    completed.status === 201 && completed.body.data.user.role === 'provider' && completed.body.data.user.serviceCategory === 'electrician');
};

const testEmailOnlyRegistration = async (role) => {
  const previousNodeEnv = process.env.NODE_ENV;
  const previousEmailProvider = process.env.EMAIL_PROVIDER;
  const previousPhoneMode = process.env.PHONE_VERIFICATION_MODE;
  const previousSmsProvider = process.env.SMS_PROVIDER;
  const productionMode = true;
  process.env.NODE_ENV = productionMode ? 'production' : 'development';
  process.env.EMAIL_PROVIDER = 'resend';
  process.env.PHONE_VERIFICATION_MODE = 'email_only';
  if (productionMode) delete process.env.SMS_PROVIDER;

  try {
  const validatedConfig = validateOtpProviderConfig();
  assert.equal(validatedConfig.phoneVerificationMode, 'email_only');
  if (productionMode) {
    check('Production email-only registration starts with SMS_PROVIDER unset', validatedConfig.smsProvider === '');
  }

  const registration = validRegistration({
    role,
    ...(role === 'provider' ? {
      serviceCategory: 'electrician',
      hourlyRate: 700,
      experienceYears: 5,
      bio: 'Development bypass provider.'
    } : {})
  });
  const { pendingId, phoneVerificationRequired } = await startRegistration(registration);
  check(`${role} registration response reports phone verification is not required`, phoneVerificationRequired === false);
  const sentEmail = deliveredEmails.findLast((message) => message.to[0] === registration.email);
  check(`${role} registration uses the shared configured Resend sender and role-neutral OTP template`,
    sentEmail?.from === process.env.EMAIL_FROM &&
    sentEmail?.subject === 'Your FixNear verification code' &&
    sentEmail?.text.replace(/\b\d{6}\b/, '<OTP>') === 'Your FixNear email verification code is <OTP>. It expires in 10 minutes. Do not share this code with anyone. If you did not request this, ignore this message.');
  const pending = await PendingRegistration.findOne({ pendingId });
  check(`${role} registration declares phone verification is not required in ${productionMode ? 'production' : 'development'}`,
    pending.phoneVerificationRequired === false);
  check(`${role} pending password is bcrypt-hashed`,
    pending.passwordHash !== registration.password && await bcrypt.compare(registration.password, pending.passwordHash));

  const emailOtp = emailCodeFor(registration.email);
  const verified = await request('/api/auth/verify/email', {
    method: 'POST', body: { pendingId, otp: emailOtp }
  });
  check(`${role} email verification completes without sending or generating a phone OTP`,
    verified.status === 200 &&
    verified.body.data.phoneVerificationRequired === false &&
    verified.body.data.phoneOtpSent === undefined &&
    (await PendingRegistration.findOne({ pendingId })).phoneOtpHash === '');

  const unavailablePhoneVerify = await request('/api/auth/verify/phone', {
    method: 'POST', body: { pendingId, otp: '123456' }
  });
  check('Phone verification endpoint cannot interfere with email-only registrations', unavailablePhoneVerify.status === 400);

  const activated = await request('/api/auth/complete-registration', {
    method: 'POST', body: { pendingId, role: role === 'provider' ? 'customer' : 'provider' }
  });
  check(`${role} account activates after email verification and keeps phone unverified`,
    activated.status === 201 &&
    activated.body.data.user.role === role &&
    activated.body.data.user.phone === registration.phone &&
    activated.body.data.user.emailVerified === true &&
    activated.body.data.user.phoneVerified === false &&
    activated.body.data.user.isActive === true);

  const storedUser = await User.findOne({ email: registration.email }).select('+password');
  check(`${role} account password remains bcrypt-hashed`,
    storedUser.password !== registration.password && await storedUser.comparePassword(registration.password));

  const duplicateEmail = await request('/api/auth/register', {
    method: 'POST',
    body: validRegistration({ email: registration.email })
  });
  check(`${role} duplicate email remains rejected`, duplicateEmail.status === 409);

  const duplicatePhone = await request('/api/auth/register', {
    method: 'POST',
    body: validRegistration({ phone: registration.phone })
  });
  check(`${role} duplicate phone remains rejected (status ${duplicatePhone.status}: ${duplicatePhone.body.message})`, duplicatePhone.status === 409);

  const login = await request('/api/auth/login', {
    method: 'POST', body: { email: registration.email, password: registration.password, role: role === 'provider' ? 'customer' : 'provider' }
  });
  check(`${role} can log in with the email-only account in ${productionMode ? 'production' : 'development'}`,
    login.status === 200 && login.body.data.user.role === role && Boolean(login.body.data.token));

  if (productionMode) {
    check('Socket authentication accepts an active production email-verified account with phone unverified',
      isCurrentAccountAllowed({ ...activated.body.data.user, isActive: true, emailVerified: true, phoneVerified: false }));
    check('Socket authentication still rejects an unverified email account in email-only mode',
      !isCurrentAccountAllowed({ ...activated.body.data.user, isActive: true, emailVerified: false, phoneVerified: false }));
  }

  return activated.body.data.user;
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
    if (previousEmailProvider === undefined) delete process.env.EMAIL_PROVIDER;
    else process.env.EMAIL_PROVIDER = previousEmailProvider;
    if (previousPhoneMode === undefined) delete process.env.PHONE_VERIFICATION_MODE;
    else process.env.PHONE_VERIFICATION_MODE = previousPhoneMode;
    if (previousSmsProvider === undefined) delete process.env.SMS_PROVIDER;
    else process.env.SMS_PROVIDER = previousSmsProvider;
  }
};

const testDevelopmentEmailMockProviderFlow = async () => {
  const previousEmailProvider = process.env.EMAIL_PROVIDER;
  const previousPhoneMode = process.env.PHONE_VERIFICATION_MODE;
  process.env.EMAIL_PROVIDER = 'mock';
  process.env.PHONE_VERIFICATION_MODE = 'email_only';
  try {
    const registration = validRegistration({
      name: 'Mock Email Provider',
      role: 'provider',
      serviceCategory: 'electrician',
      hourlyRate: 850,
      experienceYears: 6,
      bio: 'Provider registered through local email OTP delivery.'
    });
    const beforeDeliveryCount = deliveredEmails.length;
    const beforeResendRequestCount = resendRequestCount;
    let registrationResponse;
    let registrationStatus;
    await register({ body: registration }, {
      status(code) { registrationStatus = code; return this; },
      json(body) { registrationResponse = body; return this; }
    }, (error) => { throw error; });
    assert.equal(registrationStatus, 201, registrationResponse?.message);
    const pendingId = registrationResponse.data.pendingId;
    const phoneVerificationRequired = registrationResponse.data.phoneVerificationRequired;
    check('Mock email registration response does not contain an OTP', !JSON.stringify(registrationResponse).match(/\b\d{6}\b/));
    check('Mock email provider creates provider pending registration without returning OTP',
      phoneVerificationRequired === false && !(await User.exists({ email: registration.email })));
    check('Mock email delivery never invokes Resend', deliveredEmails.length === beforeDeliveryCount && resendRequestCount === beforeResendRequestCount);

    const pending = await PendingRegistration.findOne({ pendingId });
    const localOtp = await getLocalEmailOtp(pendingId);
    const noKey = await getLocalEmailOtp(pendingId, '');
    const wrongKey = await getLocalEmailOtp(pendingId, 'wrong-development-key');
    check('Email OTP retrieval requires the configured development access key',
      localOtp.status === 200 && /^[0-9]{6}$/.test(localOtp.body.data?.otp) && noKey.status === 404 && wrongKey.status === 404);
    check('Email OTP is hash-stored in MongoDB while local retrieval is available',
      pending.emailOtpHash !== localOtp.body.data.otp && /^[a-f\d]{64}$/.test(pending.emailOtpHash));

    saveDevEmailOtp('expired-email-otp-test', '123456', new Date(Date.now() - 1000));
    check('Local email endpoint refuses an expired OTP', (await getLocalEmailOtp('expired-email-otp-test')).status === 404);

    const verified = await request('/api/auth/verify/email', { method: 'POST', body: { pendingId, otp: localOtp.body.data.otp } });
    check('Provider email OTP remains mandatory and verifies through the standard endpoint',
      verified.status === 200 && verified.body.data.emailVerified === true && !(await User.exists({ email: registration.email })));
    const completed = await request('/api/auth/complete-registration', { method: 'POST', body: { pendingId } });
    const login = await request('/api/auth/login', { method: 'POST', body: { email: registration.email, password: registration.password } });
    check('Mock-email provider activates only after email verification and can log in with provider role',
      completed.status === 201 && completed.body.data.user.role === 'provider' && completed.body.data.user.phoneVerified === false &&
      login.status === 200 && login.body.data.user.role === 'provider');
    check('Verified email OTP is removed from the protected local retrieval store', (await getLocalEmailOtp(pendingId)).status === 404);

    const customerRegistration = validRegistration({ name: 'Mock Email Customer', role: 'customer' });
    let customerResponse;
    let customerStatus;
    await register({ body: customerRegistration }, {
      status(code) { customerStatus = code; return this; },
      json(body) { customerResponse = body; return this; }
    }, (error) => { throw error; });
    const customerPendingId = customerResponse?.data?.pendingId;
    const customerOtp = await getLocalEmailOtp(customerPendingId);
    const customerVerified = await request('/api/auth/verify/email', {
      method: 'POST', body: { pendingId: customerPendingId, otp: customerOtp.body.data.otp }
    });
    const customerCompleted = await request('/api/auth/complete-registration', { method: 'POST', body: { pendingId: customerPendingId } });
    check('Mock email delivery also supports customer registration and required email verification',
      customerStatus === 201 && customerResponse.success && customerVerified.status === 200 &&
      customerCompleted.status === 201 && customerCompleted.body.data.user.role === 'customer' && customerCompleted.body.data.user.emailVerified === true);
  } finally {
    if (previousEmailProvider === undefined) delete process.env.EMAIL_PROVIDER;
    else process.env.EMAIL_PROVIDER = previousEmailProvider;
    if (previousPhoneMode === undefined) delete process.env.PHONE_VERIFICATION_MODE;
    else process.env.PHONE_VERIFICATION_MODE = previousPhoneMode;
  }
};

const testBrevoRegistrationFlow = async () => {
  const keys = ['EMAIL_PROVIDER', 'PHONE_VERIFICATION_MODE', 'BREVO_SMTP_HOST', 'BREVO_SMTP_PORT', 'BREVO_SMTP_USER', 'BREVO_SMTP_KEY', 'BREVO_SENDER_EMAIL', 'BREVO_SENDER_NAME'];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  const messages = [];
  let smtpShouldFail = false;
  process.env.EMAIL_PROVIDER = 'brevo_smtp';
  process.env.PHONE_VERIFICATION_MODE = 'email_only';
  process.env.BREVO_SMTP_HOST = 'smtp-relay.brevo.com';
  process.env.BREVO_SMTP_PORT = '587';
  process.env.BREVO_SMTP_USER = 'smtp-user@example.test';
  process.env.BREVO_SMTP_KEY = 'mock-smtp-key';
  process.env.BREVO_SENDER_EMAIL = 'verified-sender@example.test';
  process.env.BREVO_SENDER_NAME = 'FixNear';
  nodemailer.createTransport = (config) => ({
    async sendMail(message) {
      if (smtpShouldFail) throw Object.assign(new Error('Mock SMTP authentication failure'), { code: 'EAUTH' });
      messages.push({ config, ...message });
      return { accepted: [message.to], rejected: [] };
    },
    async verify() { return true; },
    close() {}
  });

  try {
    const registration = validRegistration({ name: 'Brevo OTP Customer' });
    let registrationResponse;
    let registrationStatus;
    await register({ body: registration }, {
      status(code) { registrationStatus = code; return this; },
      json(body) { registrationResponse = body; return this; }
    }, (error) => { throw error; });
    assert.equal(registrationStatus, 201, registrationResponse?.message);
    const pendingId = registrationResponse.data.pendingId;
    const sent = messages.find((message) => message.to === registration.email);
    check('Registration OTP uses mocked Brevo SMTP with STARTTLS configuration',
      sent?.config.host === 'smtp-relay.brevo.com' && sent.config.port === 587 && sent.config.secure === false && sent.config.requireTLS === true);
    check('Brevo delivery sends to the user supplied address with configured sender and branded HTML',
      sent?.from?.address === 'verified-sender@example.test' && sent.from.name === 'FixNear' && /FixNear/.test(sent.html) && /expires in 10 minutes/i.test(sent.text));
    const sentOtp = sent?.text.match(/code is (\d{6})/)?.[1];
    check('Brevo registration response does not expose the OTP', Boolean(sentOtp) && !JSON.stringify(registrationResponse).includes(sentOtp));
    const otp = sent.text.match(/code is (\d{6})/)[1];
    const verification = await request('/api/auth/verify/email', { method: 'POST', body: { pendingId, otp } });
    const completion = await request('/api/auth/complete-registration', { method: 'POST', body: { pendingId } });
    check(`Brevo-delivered OTP verifies the existing registration and activates the account (verify ${verification.status}: ${verification.body.message}; complete ${completion.status}: ${completion.body.message})`,
      verification.status === 200 && completion.status === 201 && completion.body.data.user.email === registration.email);

    smtpShouldFail = true;
    const failedRegistration = validRegistration({ name: 'Brevo SMTP Failure Customer' });
    let smtpFailure;
    let failedResponse;
    await register({ body: failedRegistration }, {
      status(code) { this.statusCode = code; return this; },
      json(body) { failedResponse = body; return this; }
    }, (error) => { smtpFailure = error; });
    check('Brevo SMTP failure rejects registration and leaves no active or pending account',
      smtpFailure?.statusCode === 502 && !failedResponse &&
      !(await User.exists({ email: failedRegistration.email })) &&
      !(await PendingRegistration.exists({ email: failedRegistration.email })));
  } finally {
    nodemailer.createTransport = originalCreateTransport;
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key];
    }
  }
};

const run = async () => {
  testProviderConfiguration();
  testOtpPrimitives();
  const providerConfig = validateOtpProviderConfig();
  assert.equal(providerConfig.smsProvider, 'mock');

  global.fetch = async (url, options) => {
    if (String(url).startsWith('http://127.0.0.1:')) return originalFetch(url, options);
    resendRequestCount += 1;
    assert.equal(url, 'https://api.resend.com/emails');
    const message = JSON.parse(options.body);
    assert.equal(options.headers.Authorization, `Bearer ${process.env.RESEND_API_KEY}`);
    if (resendRejectedRecipients.has(message.to[0])) {
      return {
        ok: false,
        status: 403,
        json: async () => ({ name: 'validation_error', message: 'You can only send testing emails to your own email address. Verify a domain to send to other recipients.' })
      };
    }
    deliveredEmails.push(message);
    return { ok: true, status: 200 };
  };

  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await Promise.all([User.init(), PendingRegistration.init()]);

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/dev/otp', devOtpRoutes);
  app.use(errorHandler);
  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;

  await sendEmailOtp({ to: 'delivery-check@example.test', otp: '123456', pendingId: 'delivery-check' });
  check('Email OTP transport posts to Resend with configured authorization and sender',
    deliveredEmails.some((message) => message.to[0] === 'delivery-check@example.test' && message.text.includes('123456') && message.from === process.env.EMAIL_FROM));

  const rejectedProviderEmail = `restricted-provider-${crypto.randomUUID()}@example.test`;
  resendRejectedRecipients.add(rejectedProviderEmail);
  let deliveryError;
  let deliveryResponse;
  await register(
    { body: validRegistration({ email: rejectedProviderEmail, role: 'provider', serviceCategory: 'electrician', hourlyRate: 700, experienceYears: 3 }) },
    { status(code) { this.statusCode = code; return this; }, json(body) { deliveryResponse = body; return this; } },
    (error) => { deliveryError = error; }
  );
  check('Resend test-sender restriction returns a safe actionable error',
    deliveryError?.statusCode === 502 && /test-sender restrictions/i.test(deliveryError.message) &&
    /verify a sending domain/i.test(deliveryError.message) && !/RESEND_API_KEY/i.test(deliveryError.message) && !deliveryResponse);
  check('Pending provider registration is deleted when Resend rejects delivery',
    !(await PendingRegistration.exists({ email: rejectedProviderEmail })));
  resendRejectedRecipients.delete(rejectedProviderEmail);

  await testCustomerFlow();
  await testProviderFlow();
  await testDevelopmentEmailMockProviderFlow();
  await testEmailOnlyRegistration('customer');
  await testEmailOnlyRegistration('provider');
  await testBrevoRegistrationFlow();

  console.log(`\nOTP flow test summary: ${passed}/${total} checks passed.`);
};

run()
  .catch((error) => {
    console.error('[FAIL]', error.stack || error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    global.fetch = originalFetch;
    nodemailer.createTransport = originalCreateTransport;
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    await mongoose.disconnect().catch(() => {});
    if (mongod) await mongod.stop().catch(() => {});
  });
