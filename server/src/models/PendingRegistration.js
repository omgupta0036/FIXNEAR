const mongoose = require('mongoose');

const CATEGORIES = [
  'plumber',
  'electrician',
  'carpenter',
  'painter',
  'cleaning',
  'appliance_repair',
  'ac_repair',
  'pest_control',
  'other'
];

const pendingRegistrationSchema = new mongoose.Schema(
  {
    pendingId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 50
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true
    },
    phone: {
      type: String,
      required: true,
      index: true
    },
    passwordHash: {
      type: String,
      required: true
    },
    role: {
      type: String,
      enum: ['customer', 'provider'],
      required: true
    },
    location: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number],
        default: undefined
      },
      address: {
        type: String,
        required: true,
        maxlength: 200
      }
    },
    serviceCategory: {
      type: String,
      enum: CATEGORIES
    },
    hourlyRate: {
      type: Number,
      min: 0
    },
    experienceYears: {
      type: Number,
      min: 0
    },
    bio: {
      type: String,
      maxlength: 300,
      default: ''
    },
    emailOtpHash: { type: String, default: '' },
    emailOtpExpiresAt: { type: Date },
    emailOtpAttempts: { type: Number, default: 0 },
    emailResendCount: { type: Number, default: 0 },
    emailOtpSentAt: { type: Date },
    emailVerified: { type: Boolean, default: false },
    phoneOtpHash: { type: String, default: '' },
    phoneOtpExpiresAt: { type: Date },
    phoneOtpAttempts: { type: Number, default: 0 },
    phoneResendCount: { type: Number, default: 0 },
    phoneOtpSentAt: { type: Date },
    phoneVerified: { type: Boolean, default: false },
    phoneVerificationRequired: { type: Boolean, default: true },
    expiresAt: {
      type: Date,
      required: true
    }
  },
  { timestamps: true }
);

pendingRegistrationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

pendingRegistrationSchema.set('toJSON', {
  transform(_doc, ret) {
    delete ret.passwordHash;
    delete ret.emailOtpHash;
    delete ret.phoneOtpHash;
    return ret;
  }
});

module.exports = mongoose.model('PendingRegistration', pendingRegistrationSchema);
module.exports.SERVICE_CATEGORIES = CATEGORIES;
