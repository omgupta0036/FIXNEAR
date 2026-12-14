const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Please provide a name'],
      trim: true,
      maxlength: [50, 'Name cannot exceed 50 characters']
    },
    email: {
      type: String,
      required: [true, 'Please provide an email'],
      unique: true,
      lowercase: true,
      trim: true,
      match: [/^\S+@\S+\.\S+$/, 'Please provide a valid email address']
    },
    password: {
      type: String,
      required: [true, 'Please provide a password'],
      minlength: [6, 'Password must be at least 6 characters'],
      select: false // Exclude from queries by default
    },
    role: {
      type: String,
      enum: ['customer', 'provider'],
      default: 'customer'
    },
    phone: {
      type: String,
      trim: true,
      default: ''
    },
    pendingPhone: { type: String, trim: true, default: '', select: false },
    phoneOtpHash: { type: String, default: '', select: false },
    phoneOtpExpiresAt: { type: Date, select: false },
    phoneOtpAttempts: { type: Number, default: 0, select: false },
    phoneResendCount: { type: Number, default: 0, select: false },
    phoneOtpSentAt: { type: Date, select: false },
    // User documents are created after the configured verification steps.
    // Email is always verified; development email-only signup may leave phone false.
    emailVerified: {
      type: Boolean,
      default: true
    },
    phoneVerified: {
      type: Boolean,
      default: true
    },
    isActive: {
      type: Boolean,
      default: true
    },
    dashboardDataVersion: { type: Number, default: 1, select: false },
    location: {
      type: {
        type: String,
        enum: ['Point']
      },
      // Coordinates: [longitude, latitude]
      coordinates: {
        type: [Number],
        default: undefined
      },
      address: {
        type: String,
        default: ''
      }
    },
    // Service Provider specific details
    serviceCategory: {
      type: String,
      enum: ['plumber', 'electrician', 'carpenter', 'painter', 'cleaning', 'appliance_repair', 'ac_repair', 'pest_control', 'other'],
      default: 'plumber'
    },
    hourlyRate: {
      type: Number,
      default: 0,
      min: [0, 'Hourly rate cannot be negative']
    },
    rating: {
      type: Number,
      default: 0,
      min: 0,
      max: 5
    },
    ratingCount: {
      type: Number,
      default: 0
    },
    isAvailable: {
      type: Boolean,
      default: false
    },
    autoLocationSharingConsent: { type: Boolean, default: false },
    autoLocationSharingConsentAt: { type: Date, default: null },
    bio: {
      type: String,
      maxlength: [300, 'Bio cannot exceed 300 characters'],
      default: 'Professional and dependable home-service provider.'
    },
    experienceYears: {
      type: Number,
      default: 2,
      min: 0
    }
  },
  {
    timestamps: true
  }
);

// 2dsphere index for location-based distance queries
userSchema.index({ 'location.coordinates': '2dsphere' });

// Pre-save hook to hash password if modified
userSchema.pre('save', async function (next) {
  if (!this.isModified('password') || this.$locals.passwordAlreadyHashed) {
    return next();
  }
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  next();
});

// Compare entered password with hashed password in database
userSchema.methods.comparePassword = async function (enteredPassword) {
  return await bcrypt.compare(enteredPassword, this.password);
};

// Safe JSON serialization (strip password)
userSchema.methods.toSafeObject = function () {
  const obj = this.toObject();
  delete obj.password;
  delete obj.dashboardDataVersion;
    delete obj.pendingPhone;
    delete obj.phoneOtpHash;
    delete obj.phoneOtpExpiresAt;
    delete obj.phoneOtpAttempts;
    delete obj.phoneResendCount;
    delete obj.phoneOtpSentAt;
  return obj;
};

module.exports = mongoose.model('User', userSchema);
