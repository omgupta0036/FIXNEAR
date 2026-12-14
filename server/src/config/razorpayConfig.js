const validateRazorpayConfig = () => {
  const mode = String(process.env.RAZORPAY_MODE || 'test').trim().toLowerCase();
  if (mode !== 'test') throw new Error('RAZORPAY_MODE must be test. Live Razorpay mode is not enabled by this application.');
  const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();
  const webhookSecret = String(process.env.RAZORPAY_WEBHOOK_SECRET || '').trim();
  const count = [keyId, keySecret, webhookSecret].filter(Boolean).length;
  if (count !== 0 && count !== 3) throw new Error('Razorpay test configuration requires RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET together.');
  if (keyId && !/^rzp_test_[A-Za-z0-9]+$/.test(keyId)) throw new Error('RAZORPAY_KEY_ID must be a Razorpay test-mode key.');
  return { mode, configured: count === 3, keyId, keySecret, webhookSecret };
};

module.exports = { validateRazorpayConfig };
