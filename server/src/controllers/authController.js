const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Booking = require('../models/Booking');
const PendingRegistration = require('../models/PendingRegistration');
const { validateRegistration, EMAIL_PATTERN, PHONE_PATTERN, passwordError } = require('../utils/authValidation');
const {
  PENDING_TTL_MS,
  OTP_TTL_MS,
  MAX_ATTEMPTS,
  MAX_RESENDS,
  generateOtp,
  hashOtp,
  hashesMatch,
  channelFields,
  cooldownRemaining,
  assignOtp,
  checkOtp
} = require('../services/otpService');
const { sendEmailOtp, sendSmsOtp } = require('../services/notificationService');
const { getPhoneVerificationMode } = require('../config/otpProviders');

const getJwtSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  const error = new Error('JWT_SECRET is not configured.');
  error.statusCode = 500;
  throw error;
};

const signToken = (id) => jwt.sign({ id }, getJwtSecret(), { expiresIn: '7d' });

const hasRealCoordinates = (coordinates) => Array.isArray(coordinates) && coordinates.length === 2 &&
  !(coordinates[0] === 77.2090 && coordinates[1] === 28.6139);

const sendSuccess = (res, status, message, data) => {
  const body = { success: true, message };
  if (data !== undefined) body.data = data;
  // Existing booking and socket tests read token and user from the top level.
  if (data?.token) body.token = data.token;
  if (data?.user) body.user = data.user;
  return res.status(status).json(body);
};

const sendFailure = (res, status, message) =>
  res.status(status).json({ success: false, message });

const findPending = async (pendingId) => {
  if (!pendingId || typeof pendingId !== 'string') return null;
  return PendingRegistration.findOne({ pendingId });
};

const buildLocation = ({ address, latitude, longitude }) => {
  const location = {
    address
  };
  if (latitude !== undefined && longitude !== undefined) {
    location.type = 'Point';
    location.coordinates = [longitude, latitude];
  }
  return location;
};

const issueChannelOtp = async (pending, channel) => {
  const otp = generateOtp();
  assignOtp(pending, channel, otp);
  await pending.save();

  if (channel === 'email') {
    await sendEmailOtp({ to: pending.email, otp, pendingId: pending.pendingId, expiresAt: pending.emailOtpExpiresAt });
  } else {
    await sendSmsOtp({
      phone: pending.phone,
      otp,
      pendingId: pending.pendingId,
      expiresAt: pending.phoneOtpExpiresAt
    });
  }
};

const assertResendAllowed = (pending, channel) => {
  const fields = channelFields(channel);
  if (pending[fields.verified]) {
    return `${channel === 'email' ? 'Email' : 'Phone'} is already verified.`;
  }
  if (pending[fields.resends] >= MAX_RESENDS) {
    return 'The resend limit for this registration has been reached. Start registration again.';
  }
  const wait = cooldownRemaining(pending, channel);
  if (wait > 0) {
    return `Please wait ${wait} seconds before requesting another code.`;
  }
  return '';
};

// @desc    Start registration and send the email OTP
// @route   POST /api/auth/register
// @access  Public
const register = async (req, res, next) => {
  let pending = null;
  try {
    const { error, value } = validateRegistration(req.body);
    if (error) return sendFailure(res, 400, error);

    const existingUser = await User.findOne({
      $or: [{ email: value.email }, { phone: value.phone }]
    });
    if (existingUser) {
      const sameEmail = existingUser.email === value.email;
      return sendFailure(
        res,
        409,
        sameEmail
          ? 'An account with this email already exists.'
          : 'An account with this mobile number already exists.'
      );
    }

    await PendingRegistration.deleteMany({
      $or: [{ email: value.email }, { phone: value.phone }]
    });

    const passwordHash = await bcrypt.hash(value.password, 10);
    pending = await PendingRegistration.create({
      pendingId: crypto.randomBytes(16).toString('hex'),
      name: value.name,
      email: value.email,
      phone: value.phone,
      passwordHash,
      role: value.role,
      location: buildLocation(value),
      serviceCategory: value.serviceCategory,
      hourlyRate: value.hourlyRate,
      experienceYears: value.experienceYears,
      bio: value.bio || '',
      phoneVerificationRequired: getPhoneVerificationMode() !== 'email_only',
      expiresAt: new Date(Date.now() + PENDING_TTL_MS)
    });

    try {
      await issueChannelOtp(pending, 'email');
    } catch (deliveryError) {
      await PendingRegistration.deleteOne({ _id: pending._id });
      throw deliveryError;
    }

    return sendSuccess(res, 201, 'Registration started', {
      pendingId: pending.pendingId,
      phoneVerificationRequired: pending.phoneVerificationRequired !== false
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify the email OTP and send the phone OTP
// @route   POST /api/auth/verify/email
// @access  Public
const verifyEmail = async (req, res, next) => {
  try {
    const pending = await findPending(req.body.pendingId);
    if (!pending) {
      return sendFailure(res, 404, 'Registration session not found or expired. Please register again.');
    }
    if (pending.emailVerified) {
      return sendSuccess(res, 200, 'Email is already verified.', {
        pendingId: pending.pendingId,
        emailVerified: true,
        phoneVerificationRequired: pending.phoneVerificationRequired !== false,
        ...(pending.phoneVerificationRequired !== false && {
          phoneOtpSent: Boolean(pending.phoneOtpHash)
        })
      });
    }

    const otp = String(req.body.otp || '');
    if (!/^\d{6}$/.test(otp)) {
      return sendFailure(res, 400, 'Enter the complete six-digit email OTP.');
    }

    const result = checkOtp(pending, 'email', otp);
    if (!result.ok) {
      if (result.dirty) await pending.save();
      return sendFailure(res, 400, result.message);
    }

    pending.emailVerified = true;
    pending.emailOtpHash = '';
    await pending.save();
    require('../services/devOtpStore').clearDevEmailOtp(pending.pendingId);

    if (pending.phoneVerificationRequired === false) {
      return sendSuccess(res, 200, 'Email verified. Registration can now be completed.', {
        pendingId: pending.pendingId,
        emailVerified: true,
        phoneVerificationRequired: false
      });
    }

    try {
      await issueChannelOtp(pending, 'phone');
    } catch (deliveryError) {
      return sendSuccess(res, 200, deliveryError.message, {
        pendingId: pending.pendingId,
        emailVerified: true,
        phoneOtpSent: false
      });
    }

    return sendSuccess(res, 200, 'Email verified. A phone OTP has been sent.', {
      pendingId: pending.pendingId,
      emailVerified: true,
      phoneVerificationRequired: true,
      phoneOtpSent: true
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Verify the phone OTP. The account stays inactive until completion.
// @route   POST /api/auth/verify/phone
// @access  Public
const verifyPhone = async (req, res, next) => {
  try {
    const pending = await findPending(req.body.pendingId);
    if (!pending) {
      return sendFailure(res, 404, 'Registration session not found or expired. Please register again.');
    }
    if (!pending.emailVerified) {
      return sendFailure(res, 400, 'Verify your email before verifying your phone.');
    }
    if (pending.phoneVerificationRequired === false) {
      return sendFailure(res, 400, 'Phone verification is not required for this registration.');
    }
    if (pending.phoneVerified) {
      return sendSuccess(res, 200, 'Phone is already verified.', {
        pendingId: pending.pendingId,
        emailVerified: true,
        phoneVerified: true
      });
    }

    const otp = String(req.body.otp || '');
    if (!/^\d{6}$/.test(otp)) {
      return sendFailure(res, 400, 'Enter the complete six-digit phone OTP.');
    }

    const result = checkOtp(pending, 'phone', otp);
    if (!result.ok) {
      if (result.dirty) await pending.save();
      return sendFailure(res, 400, result.message);
    }

    pending.phoneVerified = true;
    pending.phoneOtpHash = '';
    await pending.save();
    require('../services/devOtpStore').clearDevPhoneOtp(pending.pendingId);

    return sendSuccess(res, 200, 'Phone verified.', {
      pendingId: pending.pendingId,
      emailVerified: true,
      phoneVerified: true
    });
  } catch (error) {
    next(error);
  }
};

const resendChannel = (channel) => async (req, res, next) => {
  try {
    const pending = await findPending(req.body.pendingId);
    if (!pending) {
      return sendFailure(res, 404, 'Registration session not found or expired. Please register again.');
    }
    if (channel === 'phone') {
      if (pending.phoneVerificationRequired === false) {
        return sendFailure(res, 400, 'Phone verification is not required for this registration.');
      }
      if (!pending.emailVerified) {
        return sendFailure(res, 400, 'Verify your email before requesting a phone OTP.');
      }
    }

    const blocked = assertResendAllowed(pending, channel);
    if (blocked) {
      const status = blocked.startsWith('Please wait') || blocked.includes('resend limit') ? 429 : 400;
      return sendFailure(res, status, blocked);
    }

    const fields = channelFields(channel);
    pending[fields.resends] += 1;
    await pending.save();
    await issueChannelOtp(pending, channel);

    return sendSuccess(res, 200, `A new ${channel} OTP has been sent.`, {
      pendingId: pending.pendingId,
      channel
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Create the user only after both verifications
// @route   POST /api/auth/complete-registration
// @access  Public
const completeRegistration = async (req, res, next) => {
  try {
    const pending = await findPending(req.body.pendingId);
    if (!pending) {
      return sendFailure(res, 404, 'Registration session not found or expired. Please register again.');
    }
    const phoneVerificationRequired = pending.phoneVerificationRequired !== false;
    if (!pending.emailVerified || (phoneVerificationRequired && !pending.phoneVerified)) {
      return sendFailure(res, 400, 'Complete the required verification steps before activating the account.');
    }
    if (
      !phoneVerificationRequired &&
      getPhoneVerificationMode() !== 'email_only'
    ) {
      return sendFailure(res, 403, 'Email-only registration is not enabled.');
    }

    const existingUser = await User.findOne({
      $or: [{ email: pending.email }, { phone: pending.phone }]
    });
    if (existingUser) {
      await PendingRegistration.deleteOne({ _id: pending._id });
      return sendFailure(res, 409, 'An account with these contact details already exists.');
    }

    const user = new User({
      name: pending.name,
      email: pending.email,
      phone: pending.phone,
      role: pending.role,
      location: {
        ...(hasRealCoordinates(pending.location.coordinates) ? { type: 'Point', coordinates: pending.location.coordinates } : {}),
        address: pending.location.address
      },
      emailVerified: true,
      phoneVerified: phoneVerificationRequired,
      isActive: true
    });
    user.password = pending.passwordHash;
    user.$locals.passwordAlreadyHashed = true;

    if (pending.role === 'provider') {
      user.serviceCategory = pending.serviceCategory;
      user.hourlyRate = pending.hourlyRate;
      user.experienceYears = pending.experienceYears;
      user.bio = pending.bio || 'Professional and dependable home-service provider.';
      user.isAvailable = false;
    }

    await user.save();
    await PendingRegistration.deleteOne({ _id: pending._id });

    return sendSuccess(res, 201, 'Account activated.', {
      token: signToken(user._id),
      user: user.toSafeObject()
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Authenticate with email and password
// @route   POST /api/auth/login
// @access  Public
const login = async (req, res, next) => {
  try {
    if (req.body.phone && !req.body.email) {
      return sendFailure(res, 400, 'Login requires an email address. Phone number login is not supported.');
    }

    const email = String(req.body.email || '').trim().toLowerCase();
    const password = req.body.password;

    if (!EMAIL_PATTERN.test(email) || typeof password !== 'string' || !password) {
      return sendFailure(res, 400, 'Please provide a valid email and password.');
    }

    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      return sendFailure(res, 401, 'Invalid email or password.');
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return sendFailure(res, 401, 'Invalid email or password.');
    }

    const allowUnverifiedPhoneForEmailOnly =
      getPhoneVerificationMode() === 'email_only' && user.phoneVerified === false;

    if (
      user.isActive === false ||
      user.emailVerified === false ||
      (user.phoneVerified === false && !allowUnverifiedPhoneForEmailOnly)
    ) {
      return sendFailure(
        res,
        403,
        'This account is not active. Verify your email and phone before signing in.'
      );
    }

    return sendSuccess(res, 200, 'Logged in successfully.', {
      token: signToken(user._id),
      user: user.toSafeObject()
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get currently logged-in user profile
// @route   GET /api/auth/me
// @access  Private
const getMe = async (req, res) => {
  return sendSuccess(res, 200, 'Profile loaded.', {
    user: req.user.toSafeObject()
  });
};

// @desc    Toggle provider availability or update profile
// @route   PATCH /api/auth/availability
// @access  Private (Provider)
const toggleAvailability = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return sendFailure(res, 404, 'User not found');
    }

    const { isAvailable } = req.body;
    if (isAvailable !== undefined && typeof isAvailable !== 'boolean') return sendFailure(res, 400, 'isAvailable must be true or false.');
    if (typeof isAvailable === 'boolean') {
      user.isAvailable = isAvailable;
    } else {
      user.isAvailable = !user.isAvailable;
    }

    await user.save();

    return res.status(200).json({
      success: true,
      message: `Availability updated to ${user.isAvailable ? 'Available' : 'Unavailable'}`,
      isAvailable: user.isAvailable,
      user: user.toSafeObject(),
      data: {
        isAvailable: user.isAvailable,
        user: user.toSafeObject()
      }
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Update user profile (Customer or Provider)
// @route   PATCH /api/auth/profile
// @access  Private
const updateProfile = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id);
    if (!user) {
      return sendFailure(res, 404, 'User not found');
    }

    const {
      name,
      phone,
      bio,
      hourlyRate,
      serviceCategory,
      experienceYears,
      address,
      latitude,
      longitude,
      autoLocationSharingConsent
    } = req.body;

    if (phone !== undefined) return sendFailure(res, 400, 'Use the verified phone change flow to update your mobile number.');

    if (autoLocationSharingConsent !== undefined) {
      if (req.user.role !== 'provider' || typeof autoLocationSharingConsent !== 'boolean') return sendFailure(res, 400, 'Location-sharing consent is available only as a provider preference.');
      user.autoLocationSharingConsent = autoLocationSharingConsent;
      user.autoLocationSharingConsentAt = autoLocationSharingConsent ? new Date() : null;
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 50) return sendFailure(res, 400, 'Enter a full name between 2 and 50 characters.');
      user.name = name.trim();
    }
    if (bio !== undefined) user.bio = bio.trim();
    if (hourlyRate !== undefined && !Number.isFinite(Number(hourlyRate))) return sendFailure(res, 400, 'Enter a valid provider rate.');
    if (hourlyRate !== undefined) {
      const rate = Number(hourlyRate);
      if (req.user.role === 'provider' && (rate < 1 || rate > 100000)) return sendFailure(res, 400, 'Enter a base rate between ₹1 and ₹100,000.');
      user.hourlyRate = Math.max(0, rate);
    }
    if (serviceCategory !== undefined && !['plumber', 'electrician', 'carpenter', 'painter', 'cleaning', 'appliance_repair', 'ac_repair', 'pest_control', 'other'].includes(serviceCategory)) return sendFailure(res, 400, 'Choose a valid service category.');
    if (serviceCategory !== undefined) {
      user.serviceCategory = serviceCategory;
    }
    if (experienceYears !== undefined && !isNaN(Number(experienceYears))) {
      const years = Number(experienceYears);
      if (!Number.isInteger(years) || years < 0 || years > 60) return sendFailure(res, 400, 'Experience must be a whole number from 0 to 60 years.');
      user.experienceYears = years;
    }

    if (!user.location) user.location = { type: 'Point', address: '' };

    if (address !== undefined) {
      if (typeof address !== 'string' || !address.trim() || address.trim().length > 200) return sendFailure(res, 400, 'Enter a service address of 1 to 200 characters.');
      user.location.address = address.trim();
    }
    if ((longitude !== undefined) !== (latitude !== undefined)) return sendFailure(res, 400, 'Send both latitude and longitude together.');
    if (longitude !== undefined) {
      const lng = Number(longitude), lat = Number(latitude);
      if (!Number.isFinite(lng) || !Number.isFinite(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) return sendFailure(res, 400, 'Enter valid latitude and longitude coordinates.');
      user.location.coordinates = [lng, lat];
      user.location.type = 'Point';
    }

    await user.save();

    if (autoLocationSharingConsent === false) {
      const activeBookings = await Booking.find({ provider: user._id, status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] }, providerConsent: true }).select('_id customer').lean();
      const stoppedAt = new Date();
      await Promise.all(activeBookings.map((booking) => Booking.findOneAndUpdate(
        { _id: booking._id, provider: user._id, status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] }, providerConsent: true },
        { $set: { providerConsent: false, trackingStatus: 'stopped', trackingStoppedAt: stoppedAt }, $unset: { latestProviderLocation: 1 } }
      )));
      const io = req.app.get('io');
      if (io) for (const booking of activeBookings) {
        const event = { bookingId: String(booking._id), trackingStatus: 'stopped' };
        io.to(`user_${booking.customer}`).emit('tracking_status_updated', event);
        io.to(`user_${user._id}`).emit('tracking_status_updated', event);
      }
    }

    return sendSuccess(res, 200, 'Profile updated successfully.', {
      user: user.toSafeObject()
    });
  } catch (error) {
    next(error);
  }
};

const requestPhoneChangeOtp = async (req, res, next) => {
  try {
    const phone = String(req.body.phone || '').replace(/\D/g, '');
    if (!PHONE_PATTERN.test(phone)) return sendFailure(res, 400, 'Enter a valid 10-digit Indian mobile number.');
    const user = await User.findById(req.user._id).select('+pendingPhone +phoneOtpHash +phoneOtpExpiresAt +phoneOtpAttempts +phoneResendCount +phoneOtpSentAt');
    if (!user) return sendFailure(res, 404, 'User not found.');
    if (phone === user.phone) return sendFailure(res, 400, 'That is already your current mobile number.');
    if (await User.exists({ _id: { $ne: user._id }, phone })) return sendFailure(res, 409, 'This phone number is already registered.');
    if (user.pendingPhone && user.pendingPhone !== phone && user.phoneOtpExpiresAt > new Date()) {
      return sendFailure(res, 409, 'Verify the pending number or wait for its code to expire before requesting another number.');
    }
    const configuredCooldownSeconds = Number(process.env.OTP_RESEND_COOLDOWN_SECONDS || 60);
    const cooldownSeconds = Number.isFinite(configuredCooldownSeconds) && configuredCooldownSeconds >= 0 ? configuredCooldownSeconds : 60;
    const elapsed = user.phoneOtpSentAt ? Date.now() - new Date(user.phoneOtpSentAt).getTime() : Infinity;
    if (user.phoneOtpHash && elapsed < cooldownSeconds * 1000) {
      return sendFailure(res, 429, `Please wait ${Math.ceil((cooldownSeconds * 1000 - elapsed) / 1000)} seconds before requesting another code.`);
    }
    const isResend = user.pendingPhone === phone && Boolean(user.phoneOtpHash);
    if (isResend && user.phoneResendCount >= MAX_RESENDS) return sendFailure(res, 429, 'The phone verification resend limit has been reached. Try again later.');

    const otp = generateOtp();
    user.pendingPhone = phone;
    user.phoneOtpHash = hashOtp(otp);
    user.phoneOtpExpiresAt = new Date(Date.now() + OTP_TTL_MS);
    user.phoneOtpAttempts = 0;
    user.phoneResendCount = isResend ? user.phoneResendCount + 1 : 0;
    user.phoneOtpSentAt = new Date();
    await user.save();
    await sendSmsOtp({ phone, otp, pendingId: `phone_change_${user._id}`, expiresAt: user.phoneOtpExpiresAt });
    return sendSuccess(res, 200, 'Verification code sent to the new mobile number.', { phoneOtpSent: true, resendAfterSeconds: Math.max(0, cooldownSeconds) });
  } catch (error) {
    next(error);
  }
};

const verifyPhoneChangeOtp = async (req, res, next) => {
  try {
    const otp = String(req.body.otp || '');
    if (!/^\d{6}$/.test(otp)) return sendFailure(res, 400, 'Enter the complete six-digit phone OTP.');
    const user = await User.findById(req.user._id).select('+pendingPhone +phoneOtpHash +phoneOtpExpiresAt +phoneOtpAttempts +phoneResendCount +phoneOtpSentAt');
    if (!user?.pendingPhone || !user.phoneOtpHash) return sendFailure(res, 400, 'Request a phone verification code first.');
    if (user.phoneOtpAttempts >= MAX_ATTEMPTS) return sendFailure(res, 429, 'Too many incorrect attempts. Request a new verification code.');
    if (!user.phoneOtpExpiresAt || user.phoneOtpExpiresAt.getTime() < Date.now()) return sendFailure(res, 400, 'This verification code has expired. Request a new one.');
    if (!hashesMatch(otp, user.phoneOtpHash)) {
      user.phoneOtpAttempts += 1;
      await user.save();
      const remaining = MAX_ATTEMPTS - user.phoneOtpAttempts;
      return sendFailure(res, 400, remaining > 0 ? `Incorrect verification code. ${remaining} attempts remaining.` : 'Too many incorrect attempts. Request a new verification code.');
    }
    if (await User.exists({ _id: { $ne: user._id }, phone: user.pendingPhone })) return sendFailure(res, 409, 'This phone number is already registered.');
    const updated = await User.findOneAndUpdate({
      _id: user._id,
      pendingPhone: user.pendingPhone,
      phoneOtpHash: user.phoneOtpHash,
      phoneOtpExpiresAt: { $gte: new Date() }
    }, {
      $set: { phone: user.pendingPhone, phoneVerified: true, phoneOtpAttempts: 0, phoneResendCount: 0 },
      $unset: { pendingPhone: 1, phoneOtpHash: 1, phoneOtpExpiresAt: 1, phoneOtpSentAt: 1 }
    }, { new: true, runValidators: true });
    if (!updated) return sendFailure(res, 409, 'The verification request changed or expired. Request a new code.');
    require('../services/devOtpStore').clearDevPhoneOtp(`phone_change_${user._id}`);
    return sendSuccess(res, 200, 'Mobile number verified and updated.', { user: updated.toSafeObject() });
  } catch (error) {
    next(error);
  }
};

const cancelPhoneChange = async (req, res, next) => {
  try {
    const user = await User.findById(req.user._id).select('+pendingPhone +phoneOtpHash');
    if (!user) return sendFailure(res, 404, 'User not found.');
    user.pendingPhone = '';
    user.phoneOtpHash = '';
    user.phoneOtpExpiresAt = undefined;
    user.phoneOtpAttempts = 0;
    user.phoneResendCount = 0;
    user.phoneOtpSentAt = undefined;
    await user.save();
    require('../services/devOtpStore').clearDevPhoneOtp(`phone_change_${user._id}`);
    return sendSuccess(res, 200, 'Pending mobile number change cancelled.');
  } catch (error) {
    next(error);
  }
};

const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword || typeof newPassword !== 'string') {
      return sendFailure(res, 400, 'Enter your current password and a new password.');
    }
    const passwordPolicy = passwordError(newPassword);
    if (passwordPolicy) return sendFailure(res, 400, passwordPolicy);
    const user = await User.findById(req.user._id).select('+password');
    if (!user || !(await user.comparePassword(currentPassword))) return sendFailure(res, 401, 'Current password is incorrect.');
    if (await user.comparePassword(newPassword)) return sendFailure(res, 400, 'Choose a new password different from your current password.');
    user.password = newPassword;
    await user.save();
    return sendSuccess(res, 200, 'Password updated successfully.');
  } catch (error) {
    next(error);
  }
};

module.exports = {
  register,
  verifyEmail,
  verifyPhone,
  resendEmail: resendChannel('email'),
  resendPhone: resendChannel('phone'),
  completeRegistration,
  login,
  getMe,
  toggleAvailability,
  updateProfile,
  requestPhoneChangeOtp,
  verifyPhoneChangeOtp,
  cancelPhoneChange,
  changePassword
};
