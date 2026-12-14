const VPA_PATTERN = /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

const validatePaymentConfig = () => {
  const merchantVpa = String(process.env.UPI_MERCHANT_VPA || '').trim();
  const merchantName = String(process.env.UPI_MERCHANT_NAME || '').trim();
  if (Boolean(merchantVpa) !== Boolean(merchantName)) {
    throw new Error('UPI_MERCHANT_VPA and UPI_MERCHANT_NAME must be configured together.');
  }
  if (merchantVpa && !VPA_PATTERN.test(merchantVpa)) throw new Error('UPI_MERCHANT_VPA has an invalid format.');
  if (merchantName.length > 100) throw new Error('UPI_MERCHANT_NAME cannot exceed 100 characters.');

  const verifierIds = String(process.env.PAYMENT_VERIFIER_USER_IDS || '')
    .split(',').map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (verifierIds.some((id) => !OBJECT_ID_PATTERN.test(id))) {
    throw new Error('PAYMENT_VERIFIER_USER_IDS must contain comma-separated MongoDB user IDs.');
  }
  return { merchantVpa, merchantName, verifierIds };
};

module.exports = { validatePaymentConfig };
