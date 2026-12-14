const SMS_SETUP = 'Configure SMS_PROVIDER=mock for development, or provide credentials for the selected SMS provider.';
const { getSmsProvider, getEmailProvider } = require('../config/otpProviders');
const { saveDevPhoneOtp, saveDevEmailOtp } = require('./devOtpStore');
const { sendTransactionalEmail, classifyResendRejection } = require('./emailService');
const { otpEmail } = require('./emailTemplates');

const configError = (message) => Object.assign(new Error(message), { statusCode: 503 });

const sendEmailOtp = async ({ to, otp, pendingId, expiresAt }) => {
  const message = otpEmail({ otp, expiresMinutes: 10 });
  const provider = getEmailProvider();
  if (provider === 'mock') {
    saveDevEmailOtp(pendingId, otp, expiresAt || new Date(Date.now() + 10 * 60 * 1000));
    console.log('[OTP] Development email OTP prepared for protected local retrieval.');
    return { sent: true, channel: 'email' };
  }

  await sendTransactionalEmail({ to, ...message });
  console.log(`[OTP] Email verification code sent through ${provider}.`);
  return { sent: true, channel: 'email' };
};

const sendWithTwilio = async ({ to, body }) => {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_FROM || process.env.TWILIO_PHONE_NUMBER;
  const auth = Buffer.from(`${sid}:${token}`).toString('base64');
  const payload = new URLSearchParams({ To: to, From: from, Body: body });

  const response = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      body: payload
    }
  );

  if (!response.ok) {
    console.error(`[OTP] SMS provider rejected the message (status ${response.status}).`);
    throw Object.assign(
      new Error('The SMS provider rejected the verification message. Check the Twilio credentials and sender number.'),
      { statusCode: 502 }
    );
  }
};

const sendWithMsg91 = async ({ phone, otp }) => {
  const response = await fetch('https://control.msg91.com/api/v5/otp', {
    method: 'POST',
    headers: {
      authkey: process.env.MSG91_AUTH_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      template_id: process.env.MSG91_TEMPLATE_ID,
      mobile: `91${phone}`,
      otp
    })
  });

  if (!response.ok) {
    console.error(`[OTP] SMS provider rejected the message (status ${response.status}).`);
    throw Object.assign(
      new Error('The SMS provider rejected the verification message. Check MSG91_AUTH_KEY and MSG91_TEMPLATE_ID.'),
      { statusCode: 502 }
    );
  }
};

const sendSmsOtp = async ({ phone, otp, pendingId, expiresAt }) => {
  const provider = getSmsProvider();

  if (provider === 'mock') {
    // Expiry is also enforced by the hashed OTP stored in MongoDB. The local
    // encrypted copy expires with the DB record's verification code.
    saveDevPhoneOtp(pendingId, otp, expiresAt);
    return { sent: true, channel: 'phone' };
  }

  if (provider === 'msg91') {
    await sendWithMsg91({ phone, otp });
  } else if (provider === 'twilio') {
    await sendWithTwilio({
      to: `+91${phone}`,
      body: `Your FixNear verification code is ${otp}. It expires in 10 minutes.`
    });
  } else {
    console.error('[OTP] SMS OTP was not sent because no SMS provider is configured.');
    throw configError(`SMS verification is not configured. ${SMS_SETUP}`);
  }

  console.log(`[OTP] SMS verification code sent through ${provider}.`);
  return { sent: true, channel: 'phone' };
};

module.exports = {
  sendEmailOtp,
  sendSmsOtp,
  classifyResendRejection
};
