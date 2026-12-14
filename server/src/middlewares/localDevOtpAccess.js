const crypto = require('crypto');
const { getSmsProvider, getEmailProvider } = require('../config/otpProviders');

const isLoopbackAddress = (address = '') => {
  const normalized = address.toLowerCase().replace(/^::ffff:/, '');
  return normalized === '127.0.0.1' || normalized === '::1' || normalized === '::ffff:127.0.0.1';
};

const protectedLocalDevOtpAccess = (req, res, next) => {
  const env = process.env;
  if (env.NODE_ENV !== 'development' || (getSmsProvider(env) !== 'mock' && getEmailProvider(env) !== 'mock')) {
    return res.status(404).json({ success: false, message: 'Resource not found.' });
  }

  const remoteAddress = req.socket?.remoteAddress || req.connection?.remoteAddress;
  const accessKey = req.get('x-dev-otp-key') || '';
  const configuredKey = env.DEV_OTP_ACCESS_KEY || '';

  const candidateHash = crypto.createHash('sha256').update(accessKey).digest();
  const configuredHash = crypto.createHash('sha256').update(configuredKey).digest();
  const keyMatches = Boolean(configuredKey) && crypto.timingSafeEqual(candidateHash, configuredHash);

  if (!isLoopbackAddress(remoteAddress) || !keyMatches) {
    return res.status(404).json({ success: false, message: 'Resource not found.' });
  }

  return next();
};

module.exports = { isLoopbackAddress, protectedLocalDevOtpAccess };
