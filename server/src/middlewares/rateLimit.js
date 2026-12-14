const buckets = new Map();

const rateLimit = ({ windowMs, max, name }) => (req, res, next) => {
  if (process.env.NODE_ENV === 'test' && process.env.DISABLE_AUTH_RATE_LIMIT === '1') {
    return next();
  }

  const now = Date.now();
  const key = `${name}:${req.ip || req.socket?.remoteAddress || 'unknown'}`;
  const recent = (buckets.get(key) || []).filter((stamp) => now - stamp < windowMs);

  if (recent.length >= max) {
    return res.status(429).json({
      success: false,
      message: 'Too many requests. Please wait a few minutes and try again.'
    });
  }

  recent.push(now);
  buckets.set(key, recent);
  return next();
};

module.exports = rateLimit;
