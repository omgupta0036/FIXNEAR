const { readDevPhoneOtp } = require('../services/devOtpStore');
const { readDevEmailOtp } = require('../services/devOtpStore');

const getDevelopmentPhoneOtp = (req, res) => {
  const pendingId = String(req.query.pendingId || '');
  const otp = readDevPhoneOtp(pendingId);
  if (!otp) {
    return res.status(404).json({
      success: false,
      message: 'No unexpired development phone OTP is available for this registration.'
    });
  }

  return res.status(200).json({
    success: true,
    message: 'Development phone OTP retrieved locally.',
    data: { otp }
  });
};

const getDevelopmentEmailOtp = (req, res) => {
  const pendingId = String(req.query.pendingId || '');
  const otp = readDevEmailOtp(pendingId);
  if (!otp) {
    return res.status(404).json({ success: false, message: 'No unexpired development email OTP is available for this registration.' });
  }
  return res.status(200).json({ success: true, message: 'Development email OTP retrieved locally.', data: { otp } });
};

module.exports = { getDevelopmentPhoneOtp, getDevelopmentEmailOtp };
