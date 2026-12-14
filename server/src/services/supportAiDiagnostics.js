const sanitize = (value) => {
  let message = String(value || '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const secrets = [
    process.env.SUPPORT_AI_API_KEY,
    process.env.GROQ_API_KEY,
    process.env.OPENAI_API_KEY
  ].filter((secret) => typeof secret === 'string' && secret.trim());
  for (const secret of secrets) message = message.split(secret.trim()).join('[redacted]');
  return message.slice(0, 300);
};

const classifyFailure = ({ stage, status, code }) => {
  if (stage === 'configuration') return 'configuration';
  if (stage === 'connection') return 'connection';
  if (Number(status) === 401 || Number(status) === 403 || /auth|api.?key|credential/i.test(String(code || ''))) return 'authentication';
  if (Number(status) === 429 || /rate.?limit|quota/i.test(String(code || ''))) return 'rate_limiting';
  return 'generation';
};

const logSupportAiFailure = ({ provider, keyConfigured, status = null, code = '', message = '', stage }) => {
  const diagnostic = {
    provider: sanitize(provider || 'unknown'),
    apiKeyConfigured: Boolean(keyConfigured),
    status: status != null && Number.isFinite(Number(status)) ? Number(status) : null,
    code: sanitize(code || 'unknown'),
    message: sanitize(message || 'No provider error message.'),
    failure: classifyFailure({ stage, status, code })
  };
  console.error(`[Support AI] ${JSON.stringify(diagnostic)}`);
  return diagnostic;
};

module.exports = { classifyFailure, logSupportAiFailure, sanitize };
