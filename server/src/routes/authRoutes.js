const express = require('express');
const router = express.Router();
const {
  register,
  verifyEmail,
  verifyPhone,
  resendEmail,
  resendPhone,
  completeRegistration,
  login,
  getMe,
  toggleAvailability,
  updateProfile,
  requestPhoneChangeOtp,
  verifyPhoneChangeOtp,
  cancelPhoneChange,
  changePassword
} = require('../controllers/authController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const rateLimit = require('../middlewares/rateLimit');

const registerLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, name: 'register' });
const verifyLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, name: 'verify' });
const resendLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 10, name: 'resend' });
const loginLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, name: 'login' });
const profileOtpLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, name: 'profile-phone-otp' });
const passwordLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 8, name: 'password-change' });

router.post('/register', registerLimit, register);
router.post('/verify/email', verifyLimit, verifyEmail);
router.post('/verify/phone', verifyLimit, verifyPhone);
router.post('/resend/email', resendLimit, resendEmail);
router.post('/resend/phone', resendLimit, resendPhone);
router.post('/complete-registration', verifyLimit, completeRegistration);
router.post('/login', loginLimit, login);
router.get('/me', protect, getMe);
router.patch('/profile', protect, updateProfile);
router.post('/profile/phone/request', protect, profileOtpLimit, requestPhoneChangeOtp);
router.post('/profile/phone/verify', protect, verifyLimit, verifyPhoneChangeOtp);
router.delete('/profile/phone', protect, verifyLimit, cancelPhoneChange);
router.patch('/password', protect, passwordLimit, changePassword);
router.patch('/availability', protect, authorize('provider'), toggleAvailability);

module.exports = router;
