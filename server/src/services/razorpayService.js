const crypto = require('node:crypto');
const { validateRazorpayConfig } = require('../config/razorpayConfig');

const razorpayRequest = async (path, { method = 'GET', body } = {}) => {
  const config = validateRazorpayConfig();
  if (!config.configured) throw Object.assign(new Error('Razorpay test mode is not configured.'), { status: 503 });
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    method,
    headers: {
      Authorization: `Basic ${Buffer.from(`${config.keyId}:${config.keySecret}`).toString('base64')}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(12000)
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(payload.error?.description || 'Razorpay request failed.'), { status: 502 });
  return payload;
};

const verifyHmac = (message, secret, supplied) => {
  if (typeof supplied !== 'string' || !/^[a-f\d]{64}$/i.test(supplied)) return false;
  const expected = crypto.createHmac('sha256', secret).update(message).digest();
  const actual = Buffer.from(supplied, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(expected, actual);
};

module.exports = { razorpayRequest, verifyHmac };
