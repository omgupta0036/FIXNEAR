const validateEarningsConfig = (env = process.env) => {
  const raw = env.PLATFORM_COMMISSION_RATE_BPS;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw.trim())) {
    throw new Error('PLATFORM_COMMISSION_RATE_BPS must be configured as a whole number from 0 to 10000.');
  }
  const commissionRateBps = Number(raw.trim());
  if (!Number.isSafeInteger(commissionRateBps) || commissionRateBps < 0 || commissionRateBps > 10000) {
    throw new Error('PLATFORM_COMMISSION_RATE_BPS must be configured as a whole number from 0 to 10000.');
  }
  return { commissionRateBps };
};

module.exports = { validateEarningsConfig };
