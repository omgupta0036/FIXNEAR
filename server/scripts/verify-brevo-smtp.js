const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const { getEmailProvider } = require('../src/config/otpProviders');
const { verifyBrevoSmtp, closeEmailTransports } = require('../src/services/emailService');

const main = async () => {
  if (getEmailProvider() !== 'brevo_smtp') {
    throw new Error('Set EMAIL_PROVIDER=brevo_smtp in the backend environment before running this diagnostic.');
  }

  try {
    await verifyBrevoSmtp();
    console.log('[Email diagnostic] Brevo SMTP connection and authentication verified. No email was sent.');
  } catch (error) {
    // verifyBrevoSmtp already logs the sanitized SMTP fields. Keep this line free of raw errors.
    console.error('[Email diagnostic] Brevo SMTP verification failed; see the sanitized diagnostic above.');
    process.exitCode = 1;
  } finally {
    closeEmailTransports();
  }
};

main().catch((error) => {
  console.error(`[Email diagnostic] ${error.message}`);
  process.exitCode = 1;
});
