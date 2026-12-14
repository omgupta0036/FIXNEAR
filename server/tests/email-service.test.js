process.env.NODE_ENV = 'development';
process.env.PHONE_VERIFICATION_MODE = 'email_only';
process.env.EMAIL_PROVIDER = 'brevo_smtp';
process.env.BREVO_SMTP_HOST = 'smtp-relay.brevo.com';
process.env.BREVO_SMTP_PORT = '587';
process.env.BREVO_SMTP_USER = 'smtp-user@example.test';
process.env.BREVO_SMTP_KEY = 'mock-smtp-key';
process.env.BREVO_SENDER_EMAIL = 'verified-sender@example.test';
process.env.BREVO_SENDER_NAME = 'FixNear';
process.env.OTP_PEPPER = 'email-test-pepper';
process.env.DEV_OTP_ACCESS_KEY = 'email-test-access-key-at-least-32-chars';

const assert = require('node:assert/strict');
const test = require('node:test');
const nodemailer = require('nodemailer');
const { validateOtpProviderConfig } = require('../src/config/otpProviders');
const emailService = require('../src/services/emailService');
const { sendEmailOtp } = require('../src/services/notificationService');

const originalCreateTransport = nodemailer.createTransport;
const transports = [];
const sentMessages = [];
let failureRecipient = '';

nodemailer.createTransport = (configuration) => {
  const transport = {
    configuration,
    async verify() { return true; },
    async sendMail(message) {
      if (message.to === failureRecipient) {
        const error = new Error('Mock SMTP authentication failure');
        error.code = 'EAUTH';
        throw error;
      }
      sentMessages.push(message);
      return { accepted: [message.to], rejected: [] };
    },
    close() {}
  };
  transports.push(transport);
  return transport;
};

test('production Brevo email-only config requires SMTP credentials but no SMS provider', () => {
  const config = validateOtpProviderConfig({
    NODE_ENV: 'production',
    PHONE_VERIFICATION_MODE: 'email_only',
    EMAIL_PROVIDER: 'brevo_smtp',
    BREVO_SMTP_HOST: 'smtp-relay.brevo.com',
    BREVO_SMTP_PORT: '587',
    BREVO_SMTP_USER: 'smtp-user@example.test',
    BREVO_SMTP_KEY: 'placeholder-not-a-real-key',
    BREVO_SENDER_EMAIL: 'verified@example.test',
    BREVO_SENDER_NAME: 'FixNear'
  });
  assert.equal(config.emailProvider, 'brevo_smtp');
  assert.equal(config.smsProvider, '');
  assert.throws(() => validateOtpProviderConfig({
    NODE_ENV: 'production', PHONE_VERIFICATION_MODE: 'email_only', EMAIL_PROVIDER: 'brevo_smtp',
    BREVO_SMTP_HOST: 'smtp-relay.brevo.com', BREVO_SMTP_PORT: '587', BREVO_SMTP_USER: 'smtp-user',
    BREVO_SENDER_EMAIL: 'verified@example.test', BREVO_SENDER_NAME: 'FixNear'
  }), /BREVO_SMTP_KEY/);
});

test('OTP is sent to a user supplied address through mocked Brevo STARTTLS transport', async () => {
  await sendEmailOtp({ to: 'another-user@example.test', otp: '384921', pendingId: 'brevo-test' });
  const transport = transports.at(-1);
  const message = sentMessages.at(-1);
  assert.equal(transport.configuration.host, 'smtp-relay.brevo.com');
  assert.equal(transport.configuration.port, 587);
  assert.equal(transport.configuration.secure, false);
  assert.equal(transport.configuration.requireTLS, true);
  assert.equal(transport.configuration.auth.user, process.env.BREVO_SMTP_USER);
  assert.equal(transport.configuration.auth.pass, process.env.BREVO_SMTP_KEY);
  assert.deepEqual(message.from, { name: 'FixNear', address: 'verified-sender@example.test' });
  assert.equal(message.to, 'another-user@example.test');
  assert.match(message.subject, /FixNear verification code/);
  assert.match(message.text, /384921/);
  assert.match(message.html, /FixNear/);
  assert.match(message.html, /384921/);
  assert.match(message.html, /never share/i);
});

test('Brevo SMTP connectivity verification uses the configured transport', async () => {
  assert.equal(await emailService.verifyBrevoSmtp(), true);
});

test('SMTP delivery errors are sanitized and do not expose key or OTP', async () => {
  failureRecipient = 'smtp-failure@example.test';
  await assert.rejects(
    () => sendEmailOtp({ to: failureRecipient, otp: '992145', pendingId: 'failure-test' }),
    (error) => {
      assert.equal(error.statusCode, 502);
      assert.match(error.message, /authentication failed/i);
      assert.equal(error.message.includes(process.env.BREVO_SMTP_KEY), false);
      assert.equal(error.message.includes('992145'), false);
      assert.equal(error.cause?.code, 'EAUTH');
      return true;
    }
  );
});

test('SMTP diagnostics include safe protocol details and redact credentials and addresses', () => {
  const error = Object.assign(new Error('SMTP rejected smtp-user@example.test with mock-smtp-key'), {
    code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN',
    response: '535 Authentication failed for smtp-user@example.test using mock-smtp-key'
  });
  const diagnostic = emailService.getSmtpErrorDiagnostics(error);
  assert.deepEqual(diagnostic, {
    name: 'Error', code: 'EAUTH', responseCode: 535, command: 'AUTH PLAIN',
    response: '535 Authentication failed for [redacted] using [redacted]', stage: 'authentication'
  });
  assert.equal(JSON.stringify(diagnostic).includes(process.env.BREVO_SMTP_KEY), false);
  assert.equal(JSON.stringify(diagnostic).includes(process.env.BREVO_SMTP_USER), false);
});

test('SMTP diagnostic stage distinguishes a connection failure', () => {
  const diagnostic = emailService.getSmtpErrorDiagnostics(Object.assign(new Error('timeout'), {
    code: 'ETIMEDOUT', command: 'CONN'
  }));
  assert.equal(diagnostic.stage, 'connection');
});

test.after(() => {
  emailService.closeEmailTransports();
  nodemailer.createTransport = originalCreateTransport;
});
