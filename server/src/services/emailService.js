const nodemailer = require('nodemailer');
const { getEmailProvider } = require('../config/otpProviders');
const { bookingEmail } = require('./emailTemplates');

let brevoTransport;
let brevoTransportKey;

const configError = (message) => Object.assign(new Error(message), { statusCode: 503, code: 'EMAIL_PROVIDER_CONFIG' });

const sanitizeSmtpText = (value) => {
  let text = String(value || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const secrets = [
    process.env.BREVO_SMTP_KEY,
    process.env.BREVO_SMTP_USER,
    process.env.RESEND_API_KEY,
    process.env.JWT_SECRET,
    process.env.OTP_PEPPER,
    process.env.DEV_OTP_ACCESS_KEY
  ].filter((secret) => typeof secret === 'string' && secret.length > 0);
  for (const secret of secrets) text = text.split(secret).join('[redacted]');
  // SMTP replies may echo sender or recipient addresses; diagnostics do not need them.
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted-email]').slice(0, 240);
};

const getSmtpErrorDiagnostics = (error) => {
  const code = String(error?.code || 'UNKNOWN');
  const command = String(error?.command || 'unknown');
  const responseCode = error?.responseCode != null && Number.isFinite(Number(error.responseCode))
    ? Number(error.responseCode)
    : null;
  const authenticationFailure = code === 'EAUTH' || responseCode === 535;
  const connectionFailure = /^(ECONNECTION|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EDNS|ENOTFOUND|ESOCKET|ETLS|ECERT|EPIPE)$/.test(code) || /^CONNECT\b/i.test(command);
  return {
    name: sanitizeSmtpText(error?.name || 'Error'),
    code: sanitizeSmtpText(code),
    responseCode,
    command: sanitizeSmtpText(command),
    response: sanitizeSmtpText(error?.response),
    stage: authenticationFailure ? 'authentication' : connectionFailure ? 'connection' : 'sending'
  };
};

const logSmtpFailure = (operation, error) => {
  const diagnostics = getSmtpErrorDiagnostics(error);
  console.error(`[Email] Brevo SMTP ${operation} failed: ${JSON.stringify(diagnostics)}`);
  return diagnostics;
};

const classifyResendRejection = (status, providerError = {}) => {
  const code = String(providerError.name || providerError.code || '').toLowerCase();
  const detail = String(providerError.message || '').toLowerCase();
  if (status === 401 || /invalid_api_key|restricted_api_key|unauthorized/.test(code)) {
    return { category: 'credentials', message: 'Resend rejected the email API credentials. Check the configured RESEND_API_KEY.' };
  }
  if (/only send testing emails|test(?:ing)? recipient|recipient.*verified|verify a domain/.test(detail)) {
    return { category: 'test-recipient-restriction', message: 'Resend rejected this recipient under its test-sender restrictions. Verify a sending domain in Resend to send OTPs to other email addresses.' };
  }
  if (/domain.*verif|verified.*domain|from address|sender/.test(detail)) {
    return { category: 'sender-configuration', message: 'Resend rejected the configured sender. Verify the sending domain and sender address in Resend.' };
  }
  if (/recipient|email address/.test(detail)) {
    return { category: 'recipient', message: 'Resend rejected this recipient address. Check that it is a valid address allowed by your Resend account.' };
  }
  return { category: `http-${status}`, message: `Resend rejected OTP delivery (HTTP ${status}). Check the Resend account, sender verification and recipient restrictions.` };
};

const makeFrom = () => ({
  name: process.env.BREVO_SENDER_NAME?.trim(),
  address: process.env.BREVO_SENDER_EMAIL?.trim()
});

const getBrevoTransport = () => {
  const host = (process.env.BREVO_SMTP_HOST || 'smtp-relay.brevo.com').trim();
  const port = Number(process.env.BREVO_SMTP_PORT || 587);
  const user = process.env.BREVO_SMTP_USER?.trim();
  const pass = process.env.BREVO_SMTP_KEY?.trim();
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535 || !user || !pass || !process.env.BREVO_SENDER_EMAIL || !process.env.BREVO_SENDER_NAME) {
    throw configError('Brevo SMTP is not configured. Check the Brevo SMTP host, port, username, key, and sender settings.');
  }

  const key = JSON.stringify([host, port, user, pass]);
  if (!brevoTransport || brevoTransportKey !== key) {
    brevoTransport?.close();
    brevoTransport = nodemailer.createTransport({
      host,
      port,
      secure: false,
      requireTLS: true,
      tls: { minVersion: 'TLSv1.2' },
      auth: { user, pass }
    });
    brevoTransportKey = key;
  }
  return brevoTransport;
};

const sendWithResend = async ({ to, subject, text, html }) => {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], subject, text, html })
  });
  if (!response.ok) {
    const providerError = await response.json().catch(() => ({}));
    const classified = classifyResendRejection(response.status, providerError);
    console.error(`[Email] Resend rejected delivery (status ${response.status}, category ${classified.category}).`);
    throw Object.assign(new Error(classified.message), { statusCode: 502, code: 'RESEND_DELIVERY_REJECTED' });
  }
};

const sendTransactionalEmail = async ({ to, subject, text, html }) => {
  const provider = getEmailProvider();
  if (provider === 'resend') {
    if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
      throw configError('Resend email delivery is not configured. Set RESEND_API_KEY and EMAIL_FROM.');
    }
    return sendWithResend({ to, subject, text, html });
  }
  if (provider === 'brevo_smtp') {
    try {
      await getBrevoTransport().sendMail({ from: makeFrom(), to, subject, text, html });
    } catch (error) {
      const diagnostics = logSmtpFailure('delivery', error);
      const message = diagnostics.stage === 'authentication'
        ? 'Brevo SMTP authentication failed. Check the configured SMTP username and key.'
        : 'Brevo could not deliver this email. Check the SMTP configuration and try again.';
      throw Object.assign(new Error(message, { cause: error }), { statusCode: 502, code: 'BREVO_DELIVERY_FAILED' });
    }
    return;
  }
  if (provider === 'mock') return { skipped: true };
  throw configError(`Email provider '${provider}' cannot send transactional email.`);
};

const verifyBrevoSmtp = async () => {
  try {
    await getBrevoTransport().verify();
    return true;
  } catch (error) {
    logSmtpFailure('connectivity verification', error);
    throw error;
  }
};

const sendBookingEmail = async ({ to, title, message, bookingId, service, scheduledDate, timeSlot, amountPaise }) => {
  const content = bookingEmail({ title, message, bookingId, service, scheduledDate, timeSlot, amountPaise });
  return sendTransactionalEmail({ to, ...content });
};

const closeEmailTransports = () => {
  brevoTransport?.close();
  brevoTransport = undefined;
  brevoTransportKey = undefined;
};

module.exports = { sendTransactionalEmail, sendBookingEmail, verifyBrevoSmtp, closeEmailTransports, classifyResendRejection, getSmtpErrorDiagnostics, logSmtpFailure };
