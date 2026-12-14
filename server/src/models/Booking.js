const mongoose = require('mongoose');

// Validate GeoJSON coordinates array [lng, lat]
const validateCoordinates = (coords) => {
  if (!Array.isArray(coords) || coords.length !== 2) return false;
  const [lng, lat] = coords;
  return (
    typeof lng === 'number' && lng >= -180 && lng <= 180 &&
    typeof lat === 'number' && lat >= -90  && lat <= 90
  );
};

const priceProposalSchema = new mongoose.Schema({
  version: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  laborPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  materialPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  additionalPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  discountPaise: { type: Number, required: true, min: 0, validate: Number.isSafeInteger },
  totalPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  additionalDescription: { type: String, trim: true, maxlength: 500, default: '' },
  submittedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  submittedAt: { type: Date, required: true },
  customerResponse: { type: String, enum: ['pending', 'revision_requested', 'accepted', 'superseded'], default: 'pending', required: true },
  revisionReason: { type: String, trim: true, maxlength: 500, default: '' },
  respondedAt: { type: Date, default: null }
}, { _id: false });

const acceptedPriceSchema = new mongoose.Schema({
  amountPaise: { type: Number, required: true, min: 1, validate: Number.isSafeInteger },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  acceptedAt: { type: Date, required: true },
  proposalVersion: { type: Number, required: true, min: 1, validate: Number.isSafeInteger }
}, { _id: false });

const bookingSchema = new mongoose.Schema(
  {
    customer: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Customer is required for a booking']
    },
    provider: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Provider is required for a booking']
    },
    serviceCategory: {
      type: String,
      enum: {
        values: ['plumber', 'electrician', 'carpenter', 'painter', 'cleaning', 'appliance_repair', 'ac_repair', 'pest_control', 'other'],
        message: 'Invalid service category: {VALUE}'
      },
      required: [true, 'Service category is required']
    },
    problemDescription: {
      type: String,
      required: [true, 'Please provide a brief problem description'],
      trim: true,
      minlength: [10, 'Problem description must be at least 10 characters'],
      maxlength: [1000, 'Problem description cannot exceed 1000 characters']
    },
    status: {
      type: String,
      enum: {
        values: ['pending', 'accepted', 'rejected', 'provider_on_the_way', 'in_progress', 'completed', 'cancelled'],
        message: 'Invalid booking status: {VALUE}'
      },
      default: 'pending',
      index: true
    },
    customerLocation: {
      type: {
        type: String,
        enum: ['Point'],
        default: 'Point'
      },
      coordinates: {
        type: [Number], // [longitude, latitude]
        validate: {
          validator: validateCoordinates,
          message: 'Coordinates must be [longitude (-180..180), latitude (-90..90)]'
        },
        default: undefined
      },
      address: {
        type: String,
        default: '',
        trim: true
      }
    },
    // Price snapshot — locked at booking creation from provider's hourlyRate.
    // Future provider price changes do NOT affect existing bookings.
    hourlyRate: {
      type: Number,
      required: [true, 'Hourly rate snapshot is required'],
      min: [0, 'Hourly rate cannot be negative']
    },
    priceProposals: { type: [priceProposalSchema], default: [] },
    acceptedPrice: { type: acceptedPriceSchema, default: undefined },
    serviceName: { type: String, trim: true, maxlength: 100, default: '' },
    serviceDescription: { type: String, trim: true, maxlength: 1000, default: '' },
    serviceArea: { type: String, trim: true, maxlength: 120, default: '' },
    timeSlot: { type: String, trim: true, maxlength: 50, default: '' },
    emergency: { type: Boolean, default: false },
    scheduledDate: {
      type: Date,
      default: Date.now
    },
    // Set automatically when status transitions to 'completed'
    completedAt: {
      type: Date,
      default: null
    },
    // Optional reason when provider rejects
    rejectionReason: {
      type: String,
      default: '',
      maxlength: [500, 'Rejection reason cannot exceed 500 characters'],
      trim: true
    },
    cancellationReason: { type: String, default: '', trim: true, maxlength: 500 },
    cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    cancelledAt: { type: Date, default: null },
    statusHistory: [{
      _id: false,
      status: { type: String, enum: ['pending', 'accepted', 'rejected', 'provider_on_the_way', 'in_progress', 'completed', 'cancelled'], required: true },
      at: { type: Date, required: true },
      actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      actorRole: { type: String, enum: ['customer', 'provider', 'system'], default: 'system' },
      note: { type: String, trim: true, maxlength: 500, default: '' }
    }],
    rescheduleRequests: [{
      _id: false,
      requestId: { type: String, required: true },
      requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
      requestedByRole: { type: String, enum: ['customer', 'provider'], required: true },
      requestedDate: { type: Date, required: true },
      requestedTimeSlot: { type: String, required: true, maxlength: 50 },
      status: { type: String, enum: ['pending', 'accepted', 'rejected'], default: 'pending', required: true },
      requestedAt: { type: Date, default: Date.now, required: true },
      decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      decidedByRole: { type: String, enum: ['customer', 'provider'], default: null },
      decidedAt: { type: Date, default: null },
      decisionReason: { type: String, trim: true, maxlength: 500, default: '' }
    }],
    trackingStatus: {
      type: String,
      enum: ['not_started', 'awaiting_consent', 'active', 'stopped'],
      default: 'not_started'
    },
    providerConsent: { type: Boolean, default: false },
    providerConsentAt: { type: Date, default: null },
    trackingStartedAt: { type: Date, default: null },
    trackingStoppedAt: { type: Date, default: null },
    lastLocationUpdateAt: { type: Date, default: null },
    // The latest point only. It is removed when tracking stops; no history is kept.
    latestProviderLocation: {
      type: {
        type: String,
        enum: ['Point'],
        default: undefined
      },
      coordinates: {
        type: [Number],
        validate: {
          validator: validateCoordinates,
          message: 'Coordinates must be [longitude (-180..180), latitude (-90..90)]'
        },
        default: undefined
      },
      accuracyMeters: { type: Number, min: 0, max: 100000, default: null },
      updatedAt: { type: Date, default: null }
    },
    // Arrival confirmation is distinct from the existing booking status machine.
    arrivalConfirmedAt: { type: Date, default: null }
  },
  {
    timestamps: true // adds createdAt and updatedAt
  }
);

// Compound indexes for efficient role-based queries
bookingSchema.index({ customer: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, status: 1, createdAt: -1 });
bookingSchema.index({ provider: 1, createdAt: -1 });

module.exports = mongoose.model('Booking', bookingSchema);
