const getSupportAiConfig = (env = process.env) => {
  const provider = String(env.AI_PROVIDER || 'disabled').trim().toLowerCase();
  const apiKey = String(env.SUPPORT_AI_API_KEY || '').trim();
  const keyConfigured = Boolean(apiKey);
  if (provider === 'disabled') return { provider, available: false, keyConfigured, reason: 'disabled' };
  if (!['openai_compatible', 'groq'].includes(provider)) {
    return { provider, available: false, keyConfigured, reason: 'unsupported_provider' };
  }

  const baseUrl = String(env.SUPPORT_AI_BASE_URL || '').trim().replace(/\/+$/, '');
  const model = String(env.SUPPORT_AI_MODEL || '').trim();
  let url;
  try { url = new URL(baseUrl); } catch { return { provider, available: false, keyConfigured, reason: 'invalid_base_url' }; }
  const secureTransport = url.protocol === 'https:' || (env.NODE_ENV !== 'production' && url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(url.hostname));
  if (!secureTransport || !model || !apiKey) {
    const reason = !secureTransport ? 'insecure_base_url' : !model ? 'missing_model' : 'missing_api_key';
    return { provider, available: false, keyConfigured, reason };
  }
  return { provider, available: true, keyConfigured, baseUrl, model, apiKey };
};

module.exports = { getSupportAiConfig };
