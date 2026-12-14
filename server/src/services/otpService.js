const crypto = require('crypto');

const OTP_TTL_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 30 * 60 * 1000;
const MAX_ATTEMPTS = 5;
const MAX_RESENDS = 5;

const resendCooldownMs = () => {
  const seconds = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60);
  if (!Number.isFinite(seconds) || seconds < 0) return 60 * 1000;
  return seconds * 1000;
};

const getPepper = () => {
  const pepper = process.env.OTP_PEPPER || process.env.JWT_SECRET;
  if (!pepper) {
    const error = new Error('OTP_PEPPER or JWT_SECRET must be configured before verification codes can be issued.');
    error.statusCode = 500;
    throw error;
  }
  return pepper;
};

const generateOtp = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');

const hashOtp = (otp) =>
  crypto.createHmac('sha256', getPepper()).update(String(otp)).digest('hex');

const hashesMatch = (otp, storedHash) => {
  if (!storedHash) return false;
  const next = Buffer.from(hashOtp(otp));
  const current = Buffer.from(String(storedHash));
  if (next.length !== current.length) return false;
  return crypto.timingSafeEqual(next, current);
};

const channelFields = (channel) => {
  if (channel === 'email') {
    return {
      hash: 'emailOtpHash',
      expires: 'emailOtpExpiresAt',
      attempts: 'emailOtpAttempts',
      resends: 'emailResendCount',
      sentAt: 'emailOtpSentAt',
      verified: 'emailVerified'
    };
  }
  return {
    hash: 'phoneOtpHash',
    expires: 'phoneOtpExpiresAt',
    attempts: 'phoneOtpAttempts',
    resends: 'phoneResendCount',
    sentAt: 'phoneOtpSentAt',
    verified: 'phoneVerified'
  };
};

const cooldownRemaining = (pending, channel) => {
  const { sentAt } = channelFields(channel);
  const last = pending[sentAt];
  if (!last) return 0;
  const elapsed = Date.now() - new Date(last).getTime();
  const wait = resendCooldownMs() - elapsed;
  return wait > 0 ? Math.ceil(wait / 1000) : 0;
};

const assignOtp = (pending, channel, otp) => {
  const fields = channelFields(channel);
  pending[fields.hash] = hashOtp(otp);
  pending[fields.expires] = new Date(Date.now() + OTP_TTL_MS);
  pending[fields.attempts] = 0;
  pending[fields.sentAt] = new Date();
  pending.expiresAt = new Date(Date.now() + PENDING_TTL_MS);
};

const checkOtp = (pending, channel, otp) => {
  const fields = channelFields(channel);
  if (!pending[fields.hash]) {
    return { ok: false, message: `No ${channel} verification code has been sent yet.` };
  }
  if (pending[fields.attempts] >= MAX_ATTEMPTS) {
    return {
      ok: false,
      message: 'Too many incorrect attempts. Request a new verification code.'
    };
  }
  if (!pending[fields.expires] || pending[fields.expires].getTime() < Date.now()) {
    return { ok: false, message: 'This verification code has expired. Request a new one.' };
  }
  if (!hashesMatch(otp, pending[fields.hash])) {
    pending[fields.attempts] += 1;
    const remaining = MAX_ATTEMPTS - pending[fields.attempts];
    return {
      ok: false,
      dirty: true,
      message: remaining > 0
        ? `Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        : 'Too many incorrect attempts. Request a new verification code.'
    };
  }
  return { ok: true };
};

module.exports = {
  OTP_TTL_MS,
  PENDING_TTL_MS,
  MAX_ATTEMPTS,
  MAX_RESENDS,
  generateOtp,
  hashOtp,
  hashesMatch,
  channelFields,
  cooldownRemaining,
  assignOtp,
  checkOtp
};
