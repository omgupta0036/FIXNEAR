const SMS_PROVIDERS = ['mock', 'msg91', 'twilio'];
const EMAIL_PROVIDERS = ['mock', 'resend', 'brevo_smtp'];

const isConfigured = (value) => typeof value === 'string' && value.trim().length > 0;

const getSmsProvider = (env = process.env) => {
  // Keep local development usable, while production still requires an explicit
  // real provider selection in its deployment environment.
  if (env.SMS_PROVIDER) return env.SMS_PROVIDER.trim().toLowerCase();
  return env.NODE_ENV === 'development' ? 'mock' : '';
};

const getPhoneVerificationMode = (env = process.env) =>
  (env.PHONE_VERIFICATION_MODE || 'required').trim().toLowerCase();

const getEmailProvider = (env = process.env) =>
  (env.EMAIL_PROVIDER || 'resend').trim().toLowerCase();

const validateOtpProviderConfig = (env = process.env) => {
  const errors = [];
  const emailProvider = getEmailProvider(env);
  const phoneVerificationMode = getPhoneVerificationMode(env);
  // Email-only registrations must not depend on SMS configuration at all.
  const smsProvider = phoneVerificationMode === 'email_only' ? '' : getSmsProvider(env);
  const hasResendKey = isConfigured(env.RESEND_API_KEY);
  const hasEmailFrom = isConfigured(env.EMAIL_FROM);
  const brevoPort = Number(env.BREVO_SMTP_PORT || 587);

  if (!EMAIL_PROVIDERS.includes(emailProvider)) {
    errors.push(`Unsupported EMAIL_PROVIDER '${emailProvider}'. Use resend, brevo_smtp, or mock.`);
  } else if (emailProvider === 'mock' && env.NODE_ENV !== 'development') {
    errors.push('EMAIL_PROVIDER=mock is allowed only when NODE_ENV=development.');
  } else if (emailProvider === 'resend' && (!hasResendKey || !hasEmailFrom)) {
    errors.push('RESEND_API_KEY and EMAIL_FROM are required for real email OTP delivery.');
  } else if (emailProvider === 'brevo_smtp') {
    if (
      !isConfigured(env.BREVO_SMTP_HOST) ||
      !Number.isInteger(brevoPort) || brevoPort < 1 || brevoPort > 65535 ||
      !isConfigured(env.BREVO_SMTP_USER) ||
      !isConfigured(env.BREVO_SMTP_KEY) ||
      !isConfigured(env.BREVO_SENDER_EMAIL) ||
      !isConfigured(env.BREVO_SENDER_NAME)
    ) {
      errors.push('BREVO_SMTP_HOST, BREVO_SMTP_USER, BREVO_SMTP_KEY, BREVO_SENDER_EMAIL, and BREVO_SENDER_NAME are required; BREVO_SMTP_PORT must be a valid port when set.');
    }
  }

  if (!['required', 'email_only'].includes(phoneVerificationMode)) {
    errors.push('PHONE_VERIFICATION_MODE must be required or email_only.');
  }

  if (phoneVerificationMode !== 'email_only') {
    if (!smsProvider) {
      errors.push('Set SMS_PROVIDER to mock (development only), msg91, or twilio.');
    } else if (!SMS_PROVIDERS.includes(smsProvider)) {
      errors.push(`Unsupported SMS_PROVIDER '${smsProvider}'. Use mock, msg91, or twilio.`);
    } else if (smsProvider === 'mock') {
      if (env.NODE_ENV !== 'development') {
        errors.push('SMS_PROVIDER=mock is allowed only when NODE_ENV=development.');
      }
    }

    if (smsProvider === 'msg91') {
      if (!isConfigured(env.MSG91_AUTH_KEY) || !isConfigured(env.MSG91_TEMPLATE_ID)) {
        errors.push('MSG91_AUTH_KEY and MSG91_TEMPLATE_ID are required when SMS_PROVIDER=msg91.');
      }
    } else if (smsProvider === 'twilio') {
      const sender = env.TWILIO_FROM || env.TWILIO_PHONE_NUMBER;
      if (
        !isConfigured(env.TWILIO_ACCOUNT_SID) ||
        !isConfigured(env.TWILIO_AUTH_TOKEN) ||
        !isConfigured(sender)
      ) {
        errors.push('TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM (or TWILIO_PHONE_NUMBER) are required when SMS_PROVIDER=twilio.');
      }
    }
  }

  if ((smsProvider === 'mock' || emailProvider === 'mock') &&
    (!isConfigured(env.DEV_OTP_ACCESS_KEY) || env.DEV_OTP_ACCESS_KEY.length < 32)) {
    errors.push('DEV_OTP_ACCESS_KEY must contain at least 32 characters when an OTP mock provider is enabled.');
  }

  if (errors.length) {
    const error = new Error(`Invalid OTP provider configuration: ${errors.join(' ')}`);
    error.code = 'INVALID_OTP_PROVIDER_CONFIG';
    throw error;
  }

  return { emailProvider, smsProvider, phoneVerificationMode };
};

module.exports = {
  SMS_PROVIDERS,
  getSmsProvider,
  getEmailProvider,
  getPhoneVerificationMode,
  validateOtpProviderConfig
};
