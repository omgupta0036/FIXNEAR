const crypto = require('crypto');
const { getSmsProvider, getEmailProvider } = require('../config/otpProviders');

const encryptedOtps = new Map();
const encryptedEmailOtps = new Map();

const isMockMode = (env = process.env) =>
  env.NODE_ENV === 'development' && getSmsProvider(env) === 'mock';

const isEmailMockMode = (env = process.env) =>
  env.NODE_ENV === 'development' && getEmailProvider(env) === 'mock';

const getEncryptionKey = () => {
  if ((!isMockMode() && !isEmailMockMode()) || !process.env.DEV_OTP_ACCESS_KEY) {
    throw new Error('Development OTP retrieval is disabled.');
  }
  return crypto.createHash('sha256').update(process.env.DEV_OTP_ACCESS_KEY).digest();
};

const saveDevPhoneOtp = (pendingId, otp, expiresAt) => {
  if (!isMockMode()) throw new Error('Mock SMS OTPs are available only in development.');

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(otp), 'utf8'), cipher.final()]);

  encryptedOtps.set(String(pendingId), {
    iv,
    authTag: cipher.getAuthTag(),
    ciphertext,
    expiresAt: new Date(expiresAt).getTime()
  });
};

const readDevPhoneOtp = (pendingId) => {
  if (!isMockMode()) return null;

  const record = encryptedOtps.get(String(pendingId));
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    encryptedOtps.delete(String(pendingId));
    return null;
  }

  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), record.iv);
  decipher.setAuthTag(record.authTag);
  return Buffer.concat([decipher.update(record.ciphertext), decipher.final()]).toString('utf8');
};

const clearDevPhoneOtp = (pendingId) => encryptedOtps.delete(String(pendingId));

const saveDevEmailOtp = (pendingId, otp, expiresAt) => {
  if (!isEmailMockMode()) throw new Error('Mock email OTPs are available only in development.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(String(otp), 'utf8'), cipher.final()]);
  encryptedEmailOtps.set(String(pendingId), {
    iv,
    authTag: cipher.getAuthTag(),
    ciphertext,
    expiresAt: new Date(expiresAt).getTime()
  });
};

const readDevEmailOtp = (pendingId) => {
  if (!isEmailMockMode()) return null;
  const record = encryptedEmailOtps.get(String(pendingId));
  if (!record) return null;
  if (record.expiresAt <= Date.now()) {
    encryptedEmailOtps.delete(String(pendingId));
    return null;
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', getEncryptionKey(), record.iv);
  decipher.setAuthTag(record.authTag);
  return Buffer.concat([decipher.update(record.ciphertext), decipher.final()]).toString('utf8');
};

const clearDevEmailOtp = (pendingId) => encryptedEmailOtps.delete(String(pendingId));

module.exports = { isMockMode, isEmailMockMode, saveDevPhoneOtp, readDevPhoneOtp, clearDevPhoneOtp, saveDevEmailOtp, readDevEmailOtp, clearDevEmailOtp };
