const mongoose = require('mongoose');
const crypto = require('crypto');
const Booking = require('../models/Booking');
const User = require('../models/User');
const Service = require('../models/Service');
const { createAndEmitBookingNotification, queueBookingEmail } = require('../services/bookingNotificationService');
const { getArrivalEligibility } = require('../services/arrivalService');

// Safe populate fields — never expose password or private auth fields
const CONTACT_FIELDS = new Set(['accepted', 'provider_on_the_way', 'in_progress', 'completed']);
const TRACKING_ACTIVE_STATUSES = new Set(['accepted', 'provider_on_the_way', 'in_progress']);
const BOOKING_NOTIFICATION_COPY = {
  accepted: (service) => ({ type: 'booking_accepted', title: 'Booking accepted', message: `Your ${service} request was accepted.` }),
  rejected: (service) => ({ type: 'booking_rejected', title: 'Booking declined', message: `Your ${service} request was declined by the provider.` }),
  provider_on_the_way: (service) => ({ type: 'provider_on_the_way', title: 'Provider on the way', message: `Your provider is on the way for ${service}.` }),
  in_progress: (service) => ({ type: 'work_started', title: 'Work started', message: `Work has started on your ${service} booking.` }),
  completed: (service) => ({ type: 'work_completed', title: 'Work completed', message: `Your ${service} booking has been completed.` })
};

const PROVIDER_TRANSITIONS = {
  pending: ['accepted', 'rejected'],
  accepted: ['provider_on_the_way'],
  provider_on_the_way: ['in_progress'],
  in_progress: ['completed']
};

const populateParticipants = async (query, viewerId) => {
  const booking = await query;
  if (!booking) return null;
  await booking.populate([
    { path: 'customer', select: 'name role' },
      { path: 'provider', select: 'name serviceCategory hourlyRate experienceYears bio role' }
  ]);
  if (booking && CONTACT_FIELDS.has(booking.status)) {
    await booking.populate([
      { path: 'customer', select: 'name phone role' },
      { path: 'provider', select: 'name phone phoneVerified serviceCategory hourlyRate experienceYears bio role' }
    ]);
  }
  if (booking?.status === 'pending' && String(booking.provider?._id || booking.provider) === String(viewerId)) {
    await booking.populate([{ path: 'customer', select: 'name phone phoneVerified role' }]);
  }
  return booking;
};

// Booking DTO policy: profile locations are never returned. The customer may
// see the service coordinates they supplied for their own booking. Providers
// receive the service address after acceptance, but no customer coordinates.
// Live provider coordinates are disclosed only during a consented active share.
const toBookingResponse = (booking, viewerId) => {
  const response = booking.toObject();
  const viewerIsCustomer = String(booking.customer?._id || booking.customer) === String(viewerId);
  const viewerIsProvider = String(booking.provider?._id || booking.provider) === String(viewerId);
  response.allowedProviderStatuses = viewerIsProvider ? [...(PROVIDER_TRANSITIONS[booking.status] || [])] : [];
  if (viewerIsProvider) {
    const arrival = getArrivalEligibility(booking);
    response.arrivalEligible = arrival.eligible && !booking.arrivalConfirmedAt;
    response.arrivalDistanceMeters = arrival.distanceMeters;
    response.arrivalAccuracyMeters = arrival.accuracyMeters;
    response.arrivalRadiusMeters = arrival.radiusMeters;
  }
  const providerMaySeeAddress = viewerIsProvider && CONTACT_FIELDS.has(booking.status);
  if (viewerIsProvider && booking.status === 'pending' && response.customer?.phoneVerified !== true) delete response.customer.phone;
  delete response.customer?.location;
  delete response.provider?.location;
  if (response.customerLocation) {
    if (!viewerIsCustomer) delete response.customerLocation.coordinates;
    if (!viewerIsCustomer && !providerMaySeeAddress) response.customerLocation.address = '';
  }
  response.statusHistory = (response.statusHistory || []).map(({ status, at, actorRole, note }) => ({ status, at, actorRole, note }));
  response.rescheduleRequests = (response.rescheduleRequests || []).map(({ requestId, requestedByRole, requestedDate, requestedTimeSlot, status, requestedAt, decidedByRole, decidedAt, decisionReason }) => ({
    requestId, requestedByRole, requestedDate, requestedTimeSlot, status, requestedAt, decidedByRole, decidedAt, decisionReason
  }));
  response.priceProposals = (booking.priceProposals || []).map(({ version, laborPaise, materialPaise, additionalPaise, discountPaise, totalPaise, additionalDescription, submittedAt, customerResponse, revisionReason, respondedAt }) => ({
    version, laborPaise, materialPaise, additionalPaise, discountPaise, totalPaise, additionalDescription, submittedAt, customerResponse, revisionReason, respondedAt
  }));
  response.acceptedPrice = booking.acceptedPrice ? {
    amountPaise: booking.acceptedPrice.amountPaise,
    customerId: String(booking.acceptedPrice.customerId),
    acceptedAt: booking.acceptedPrice.acceptedAt,
    proposalVersion: booking.acceptedPrice.proposalVersion
  } : null;
  const locationAgeMs = booking.latestProviderLocation?.updatedAt ? Date.now() - new Date(booking.latestProviderLocation.updatedAt).getTime() : null;
  const locationIsFresh = Number.isFinite(locationAgeMs) && locationAgeMs >= 0 && locationAgeMs <= 120000;
  if (!TRACKING_ACTIVE_STATUSES.has(booking.status) || booking.trackingStatus !== 'active' || booking.providerConsent !== true || !locationIsFresh || !(viewerIsCustomer || viewerIsProvider)) {
    delete response.latestProviderLocation;
  }
  if (!booking.arrivalConfirmedAt) response.arrivalConfirmedAt = null;
  return response;
};

const emitBookingRefresh = (io, booking) => {
  if (!io) return;
  io.to(`user_${booking.customer?._id || booking.customer}`).emit('booking_status_updated', toBookingResponse(booking, booking.customer?._id || booking.customer));
  io.to(`user_${booking.provider?._id || booking.provider}`).emit('booking_status_updated', toBookingResponse(booking, booking.provider?._id || booking.provider));
};

// Allowed status transitions per role
const CUSTOMER_TRANSITIONS = {
  pending: ['cancelled']
};

// Terminal statuses — cannot be modified
const TERMINAL_STATUSES = new Set(['completed', 'rejected', 'cancelled']);
const CANCELLABLE_STATUSES = new Set(['pending', 'accepted', 'provider_on_the_way', 'in_progress']);
const TIME_SLOTS = [
  '09:00 AM - 11:00 AM', '11:00 AM - 01:00 PM', '02:00 PM - 04:00 PM',
  '04:00 PM - 06:00 PM', '06:00 PM - 08:00 PM'
];
const SLOT_START_HOUR = {
  '09:00 AM - 11:00 AM': 9,
  '11:00 AM - 01:00 PM': 11,
  '02:00 PM - 04:00 PM': 14,
  '04:00 PM - 06:00 PM': 16,
  '06:00 PM - 08:00 PM': 18
};

const parseFutureSchedule = (dateValue, timeSlot, now = new Date()) => {
  if (typeof dateValue !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue) || !TIME_SLOTS.includes(timeSlot)) return null;
  const day = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== dateValue) return null;
  const hour = String(SLOT_START_HOUR[timeSlot]).padStart(2, '0');
  if (new Date(`${dateValue}T${hour}:00:00+05:30`) <= now) return null;
  return day;
};

const hasProviderScheduleConflict = async (booking, date, timeSlot) => Booking.exists({
  _id: { $ne: booking._id },
  provider: booking.provider,
  status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] },
  scheduledDate: date,
  timeSlot
});

// ─────────────────────────────────────────────────────────────
// A. Create Booking
// POST /api/bookings
// Access: Authenticated Customer only
// ─────────────────────────────────────────────────────────────
const createBooking = async (req, res, next) => {
  try {
    const {
      providerId,
      serviceCategory,
      problemDescription,
      latitude,
      longitude,
      address,
      scheduledDate,
      timeSlot,
      emergency = false,
      serviceId
    } = req.body;

    // 1. Required field validation
    if (!providerId || !serviceCategory || !problemDescription) {
      return res.status(400).json({
        success: false,
        message: 'providerId, serviceCategory, and problemDescription are required.'
      });
    }

    // 2. Validate providerId is a valid ObjectId
    if (!mongoose.Types.ObjectId.isValid(providerId)) {
      return res.status(400).json({ success: false, message: 'Invalid provider ID format.' });
    }

    // 3. Verify provider exists with provider role
    const provider = await User.findOne({ _id: providerId, role: 'provider' });
    if (!provider) {
      return res.status(404).json({
        success: false,
        message: 'Selected service provider was not found or is invalid.'
      });
    }
    if (!provider.isAvailable) return res.status(409).json({ success: false, message: 'This provider is not accepting booking requests right now.' });

    // 4. Validate coordinates if supplied (server-side, never trust client)
    if (typeof address !== 'string' || !address.trim() || address.trim().length > 300) return res.status(400).json({ success: false, message: 'Enter a service address between 1 and 300 characters.' });
    const allowedSlots = ['09:00 AM - 11:00 AM', '11:00 AM - 01:00 PM', '02:00 PM - 04:00 PM', '04:00 PM - 06:00 PM', '06:00 PM - 08:00 PM'];
    if (!allowedSlots.includes(timeSlot)) return res.status(400).json({ success: false, message: 'Select a valid service time window.' });
    if (typeof emergency !== 'boolean') return res.status(400).json({ success: false, message: 'Emergency must be a boolean value.' });
    let coords;
    let resolvedAddress = address.trim();
    if (!resolvedAddress) return res.status(400).json({ success: false, message: 'A service address is required.' });

    if (longitude !== undefined && latitude !== undefined) {
      const lng = Number(longitude);
      const lat = Number(latitude);
      if (isNaN(lng) || isNaN(lat) || lng < -180 || lng > 180 || lat < -90 || lat > 90) {
        return res.status(400).json({
          success: false,
          message: 'Invalid coordinates. Longitude must be -180..180, latitude -90..90.'
        });
      }
      coords = [lng, lat];
    }
    if (!Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isFinite)) return res.status(400).json({ success: false, message: 'Add a valid service location to your profile or booking.' });

    if (!scheduledDate) return res.status(400).json({ success: false, message: 'scheduledDate is required.' });
    const bookingDate = new Date(scheduledDate);
    const todayInIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const selectedDay = String(scheduledDate).slice(0, 10);
    if (isNaN(bookingDate.getTime()) || selectedDay < todayInIndia) return res.status(400).json({ success: false, message: 'Choose today or a future service date.' });
    if (selectedDay === todayInIndia) {
      const [hour, minute] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number);
      const slotStart = { '09:00 AM - 11:00 AM': 9, '11:00 AM - 01:00 PM': 11, '02:00 PM - 04:00 PM': 14, '04:00 PM - 06:00 PM': 16, '06:00 PM - 08:00 PM': 18 }[timeSlot];
      if (slotStart * 60 <= hour * 60 + minute) return res.status(400).json({ success: false, message: 'Choose a future service time window.' });
    }
    if (typeof problemDescription !== 'string' || problemDescription.trim().length < 10 || problemDescription.trim().length > 1000) return res.status(400).json({ success: false, message: 'Describe the issue in 10 to 1000 characters.' });
    let category = String(serviceCategory).toLowerCase();
    let serviceName = '';
    let serviceDescription = '';
    let serviceArea = '';
    let snapshotRate = provider.hourlyRate;
    if (serviceId) {
      if (!mongoose.Types.ObjectId.isValid(serviceId)) return res.status(400).json({ success: false, message: 'Invalid service ID.' });
      const service = await Service.findOne({ _id: serviceId, provider: provider._id, isActive: true });
      if (!service) return res.status(404).json({ success: false, message: 'Selected provider service is unavailable.' });
      category = service.category;
      serviceName = service.name;
      serviceDescription = service.description;
      serviceArea = service.serviceArea;
      snapshotRate = service.startingPrice;
    } else if (category !== provider.serviceCategory) return res.status(400).json({ success: false, message: 'The selected service category does not match this provider.' });

    // 6. Price snapshot — read from provider record, NEVER from client payload
    if (typeof snapshotRate !== 'number' || snapshotRate <= 0) return res.status(400).json({ success: false, message: 'This provider has not configured a service rate.' });

    // 7. Create booking in MongoDB
    const booking = await Booking.create({
      customer: req.user._id,
      provider: provider._id,
      serviceCategory: category,
      problemDescription: problemDescription.trim(),
      hourlyRate: snapshotRate,
      serviceName,
      serviceDescription,
      serviceArea,
      customerLocation: {
        type: 'Point',
        coordinates: coords,
        address: resolvedAddress
      },
      scheduledDate: bookingDate,
      timeSlot: String(timeSlot).trim(),
      emergency: Boolean(emergency),
      status: 'pending',
      statusHistory: [{ status: 'pending', at: new Date(), actorId: req.user._id, actorRole: req.user.role }]
    });

    // 8. Populate for response
    const populatedBooking = await populateParticipants(Booking.findById(booking._id), req.user._id);
    const customerResponse = toBookingResponse(populatedBooking, req.user._id);

    // 9. Emit to provider via Socket.IO (only after successful DB save)
    const io = req.app.get('io');
    await createAndEmitBookingNotification({
      recipientId: provider._id,
      bookingId: booking._id,
      type: 'new_booking_request',
      title: 'New booking request',
      message: `You received a new ${booking.serviceName || booking.serviceCategory.replaceAll('_', ' ')} request.`,
      io
    });
    queueBookingEmail({
      recipientId: req.user._id,
      bookingId: booking._id,
      type: 'booking_created',
      title: 'Your booking request was sent',
      message: 'Your request has been sent to the service professional. FixNear will update you when they respond.'
    });
    if (io) {
      io.to(`user_${provider._id}`).emit('new_booking_request', toBookingResponse(populatedBooking, provider._id));
    }

    return res.status(201).json({
      success: true,
      message: 'Booking request sent successfully.',
      booking: customerResponse
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// B. Get My Bookings
// GET /api/bookings/my-bookings
// Access: Authenticated Customer or Provider
// Supports: ?page=1&limit=20&status=pending
// ─────────────────────────────────────────────────────────────
const getMyBookings = async (req, res, next) => {
  try {
    const isCustomer = req.user.role === 'customer';
    const query = isCustomer ? { customer: req.user._id } : { provider: req.user._id };

    // Optional status filter
    if (req.query.status) {
      const validStatuses = ['pending', 'accepted', 'rejected', 'provider_on_the_way', 'in_progress', 'completed', 'cancelled'];
      if (!validStatuses.includes(req.query.status)) {
        return res.status(400).json({ success: false, message: 'Invalid status filter.' });
      }
      query.status = req.query.status;
    }

    // Pagination
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 50);
    const skip  = (page - 1) * limit;

    const [documents, total] = await Promise.all([
      Booking.find(query).sort({ createdAt: -1 }).skip(skip).limit(limit),
      Booking.countDocuments(query)
    ]);
    const bookings = await Promise.all(documents.map(async (doc) => toBookingResponse(await populateParticipants(doc, req.user._id), req.user._id)));

    return res.status(200).json({
      success: true,
      count: bookings.length,
      total,
      page,
      pages: Math.ceil(total / limit),
      bookings
    });
  } catch (error) {
    next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// C. Get Single Booking
// GET /api/bookings/:id
// Access: Booking's customer or provider only
// ─────────────────────────────────────────────────────────────
const getBookingById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID format.' });
    }

    const booking = await populateParticipants(Booking.findById(req.params.id), req.user._id);

    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const isParticipant =
      booking.customer._id.toString() === req.user._id.toString() ||
      booking.provider._id.toString() === req.user._id.toString();

    if (!isParticipant) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to view this booking.'
      });
    }

    return res.status(200).json({ success: true, booking: toBookingResponse(booking, req.user._id) });
  } catch (error) {
    next(error);
  }
};

const cancelBooking = async (req, res, next) => {
  try {
    const cancellationReason = typeof req.body.cancellationReason === 'string' ? req.body.cancellationReason.trim() : '';
    if (cancellationReason.length < 3 || cancellationReason.length > 500) {
      return res.status(400).json({ success: false, message: 'Enter a cancellation reason between 3 and 500 characters.' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID format.' });
    }

    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    const userId = String(req.user._id);
    const isCustomer = String(booking.customer) === userId;
    const isProvider = String(booking.provider) === userId;
    if (!isCustomer && !isProvider) return res.status(403).json({ success: false, message: 'You are not authorized to cancel this booking.' });
    if (!CANCELLABLE_STATUSES.has(booking.status)) {
      return res.status(409).json({ success: false, message: `A ${booking.status} booking cannot be cancelled.` });
    }

    const now = new Date();
    const ownerField = isCustomer ? 'customer' : 'provider';
    const cancelled = await Booking.findOneAndUpdate(
      { _id: booking._id, status: booking.status, [ownerField]: req.user._id },
      {
        $set: {
          status: 'cancelled', cancellationReason, cancelledBy: req.user._id, cancelledAt: now,
          trackingStatus: 'stopped', providerConsent: false, trackingStoppedAt: now
        },
        $push: { statusHistory: { status: 'cancelled', at: now, actorId: req.user._id, actorRole: req.user.role, note: cancellationReason } },
        $unset: { latestProviderLocation: 1 }
      },
      { new: true, runValidators: true }
    );
    if (!cancelled) return res.status(409).json({ success: false, message: 'Booking changed. Refresh and try again.' });

    const service = booking.serviceName || booking.serviceCategory.replaceAll('_', ' ');
    const io = req.app.get('io');
    await createAndEmitBookingNotification({
      recipientId: isCustomer ? booking.provider : booking.customer,
      bookingId: booking._id,
      type: 'booking_cancelled',
      title: 'Booking cancelled',
      message: `The ${service} booking was cancelled.`,
      io
    });
    const populated = await populateParticipants(Booking.findById(cancelled._id), req.user._id);
    if (io) {
      emitBookingRefresh(io, populated);
      io.to(`user_${booking.customer}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'stopped' });
      io.to(`user_${booking.provider}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'stopped' });
    }
    return res.status(200).json({ success: true, message: 'Booking cancelled.', booking: toBookingResponse(populated, req.user._id) });
  } catch (error) {
    return next(error);
  }
};

// ─────────────────────────────────────────────────────────────
// D. Update Booking Status
// PATCH /api/bookings/:id/status
// Access: Booking participant — role-gated transitions
// ─────────────────────────────────────────────────────────────
const updateBookingStatus = async (req, res, next) => {
  try {
    const { status, rejectionReason } = req.body;

    if (status === 'cancelled') return cancelBooking(req, res, next);

    if (!status) {
      return res.status(400).json({ success: false, message: 'Status field is required.' });
    }

    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID format.' });
    }

    const booking = await Booking.findById(req.params.id);
    if (!booking) {
      return res.status(404).json({ success: false, message: 'Booking not found.' });
    }

    const userId = req.user._id.toString();
    const isCustomer = booking.customer.toString() === userId;
    const isProvider = booking.provider.toString() === userId;

    // Only booking participants may update
    if (!isCustomer && !isProvider) {
      return res.status(403).json({
        success: false,
        message: 'You are not authorized to update this booking.'
      });
    }

    // Terminal status — no further changes allowed
    if (TERMINAL_STATUSES.has(booking.status)) {
      return res.status(400).json({
        success: false,
        message: `Booking is already ${booking.status} and cannot be modified.`
      });
    }

    // Validate transition for customer
    if (isCustomer) {
      const allowed = CUSTOMER_TRANSITIONS[booking.status] || [];
      if (!allowed.includes(status)) {
        return res.status(403).json({
          success: false,
          message: status === 'cancelled'
            ? `Cannot cancel a booking that is already ${booking.status}.`
            : `Customers may only cancel their own pending bookings.`
        });
      }
    }

    // Validate transition for provider
    if (isProvider) {
      const allowed = PROVIDER_TRANSITIONS[booking.status] || [];
      if (!allowed.includes(status)) {
        return res.status(400).json({
          success: false,
          message: `Invalid status transition: '${booking.status}' → '${status}'. Allowed: ${allowed.join(', ') || 'none'}.`
        });
      }
    }
    if (status === 'rejected' && (typeof rejectionReason !== 'string' || rejectionReason.trim().length < 3 || rejectionReason.trim().length > 500)) return res.status(400).json({ success: false, message: 'A rejection reason between 3 and 500 characters is required.' });

    const now = new Date();
    const updates = { status };
    const unset = {};
    if (status === 'rejected') updates.rejectionReason = rejectionReason.trim();
    if (status === 'completed') updates.completedAt = now;
    if (status === 'accepted') updates.trackingStatus = 'awaiting_consent';
    if (TERMINAL_STATUSES.has(status)) {
      updates.trackingStatus = 'stopped';
      updates.trackingStoppedAt = now;
      updates.providerConsent = false;
      unset.latestProviderLocation = 1;
    }

    // The prior state and owner are part of the update predicate. Only one
    // concurrent transition from a given status can succeed.
    const ownerField = isCustomer ? 'customer' : 'provider';
    const updatedBooking = await Booking.findOneAndUpdate(
      { _id: booking._id, status: booking.status, [ownerField]: req.user._id },
      {
        $set: updates,
        $push: { statusHistory: { status, at: now, actorId: req.user._id, actorRole: req.user.role, note: status === 'rejected' ? rejectionReason.trim() : '' } },
        ...(Object.keys(unset).length ? { $unset: unset } : {})
      },
      { new: true, runValidators: true }
    );
    if (!updatedBooking) {
      return res.status(409).json({ success: false, message: 'Booking status changed. Refresh and try again.' });
    }

    const populatedBooking = await populateParticipants(Booking.findById(updatedBooking._id), req.user._id);

    const io = req.app.get('io');
    const notificationCopy = BOOKING_NOTIFICATION_COPY[status];
    if (notificationCopy) {
      const service = booking.serviceName || booking.serviceCategory.replaceAll('_', ' ');
      const recipientId = status === 'cancelled'
        ? (isCustomer ? booking.provider : booking.customer)
        : booking.customer;
      await createAndEmitBookingNotification({
        recipientId,
        bookingId: booking._id,
        ...notificationCopy(service),
        io
      });
    }

    // Booking and notification events target user rooms only. A socket joining
    // a booking room therefore cannot receive the same notification twice.
    if (io) {
      io.to(`user_${booking.customer}`).emit('booking_status_updated', toBookingResponse(populatedBooking, booking.customer));
      io.to(`user_${booking.provider}`).emit('booking_status_updated', toBookingResponse(populatedBooking, booking.provider));
    }

    return res.status(200).json({
      success: true,
      message: `Booking status updated to '${status}'.`,
      booking: toBookingResponse(populatedBooking, req.user._id)
    });
  } catch (error) {
    next(error);
  }
};

const requestBookingReschedule = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ success: false, message: 'Invalid booking ID format.' });
    const requestedDate = parseFutureSchedule(req.body.requestedDate, req.body.requestedTimeSlot);
    if (!requestedDate) return res.status(400).json({ success: false, message: 'Choose a valid future date and service time window.' });

    const booking = await Booking.findOne({ _id: req.params.id, customer: req.user._id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (booking.status !== 'accepted') return res.status(409).json({ success: false, message: 'Rescheduling is available only after the provider accepts the booking and before travel begins.' });
    const currentDate = booking.scheduledDate?.toISOString().slice(0, 10);
    if (currentDate === req.body.requestedDate && booking.timeSlot === req.body.requestedTimeSlot) {
      return res.status(400).json({ success: false, message: 'Choose a different date or time window.' });
    }
    if (await hasProviderScheduleConflict(booking, requestedDate, req.body.requestedTimeSlot)) {
      return res.status(409).json({ success: false, message: 'The provider already has an active booking in that time window.' });
    }

    const requestId = crypto.randomBytes(12).toString('hex');
    const requestedAt = new Date();
    const updated = await Booking.findOneAndUpdate({
      _id: booking._id,
      customer: req.user._id,
      status: 'accepted',
      'rescheduleRequests.status': { $ne: 'pending' }
    }, {
      $push: { rescheduleRequests: {
        requestId,
        requestedBy: req.user._id,
        requestedByRole: req.user.role,
        requestedDate,
        requestedTimeSlot: req.body.requestedTimeSlot,
        status: 'pending',
        requestedAt
      } }
    }, { new: true, runValidators: true });
    if (!updated) return res.status(409).json({ success: false, message: 'A reschedule request is already waiting for the provider or the booking changed.' });

    const io = req.app.get('io');
    const service = booking.serviceName || booking.serviceCategory.replaceAll('_', ' ');
    await createAndEmitBookingNotification({
      recipientId: booking.provider,
      bookingId: booking._id,
      type: 'reschedule_requested',
      dedupeKey: `${booking._id}:reschedule_requested:${requestId}`,
      title: 'Schedule change requested',
      message: `The customer requested a new time for ${service}.`,
      io
    });
    const populated = await populateParticipants(Booking.findById(updated._id), req.user._id);
    emitBookingRefresh(io, populated);
    if (io) io.to(`user_${booking.customer}`).emit('booking_reschedule_updated', { bookingId: String(booking._id), requestId, status: 'pending' });
    return res.status(201).json({ success: true, message: 'Reschedule request sent to the provider.', booking: toBookingResponse(populated, req.user._id) });
  } catch (error) {
    return next(error);
  }
};

const respondToReschedule = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id) || !/^[a-f\d]{24}$/i.test(String(req.params.requestId))) {
      return res.status(400).json({ success: false, message: 'Invalid booking or reschedule request ID.' });
    }
    const { decision } = req.body;
    if (!['accepted', 'rejected'].includes(decision)) return res.status(400).json({ success: false, message: 'Decision must be accepted or rejected.' });
    const decisionReason = typeof req.body.reason === 'string' ? req.body.reason.trim() : '';
    if (decisionReason.length > 500 || (decisionReason && decisionReason.length < 3)) {
      return res.status(400).json({ success: false, message: 'Decision reason must be between 3 and 500 characters.' });
    }

    const booking = await Booking.findOne({ _id: req.params.id, provider: req.user._id, status: 'accepted' });
    if (!booking) return res.status(404).json({ success: false, message: 'Accepted booking not found.' });
    const request = booking.rescheduleRequests.find((item) => item.requestId === req.params.requestId && item.status === 'pending');
    if (!request) return res.status(409).json({ success: false, message: 'This reschedule request is no longer pending.' });
    if (decision === 'accepted') {
      const requestedDate = request.requestedDate.toISOString().slice(0, 10);
      if (!parseFutureSchedule(requestedDate, request.requestedTimeSlot)) {
        return res.status(409).json({ success: false, message: 'The requested time has passed. Ask the customer to submit a new request.' });
      }
      if (await hasProviderScheduleConflict(booking, request.requestedDate, request.requestedTimeSlot)) {
        return res.status(409).json({ success: false, message: 'The provider already has an active booking in that time window.' });
      }
    }

    const now = new Date();
    const set = {
      'rescheduleRequests.$.status': decision,
      'rescheduleRequests.$.decidedBy': req.user._id,
      'rescheduleRequests.$.decidedByRole': req.user.role,
      'rescheduleRequests.$.decidedAt': now,
      'rescheduleRequests.$.decisionReason': decisionReason
    };
    if (decision === 'accepted') {
      set.scheduledDate = request.requestedDate;
      set.timeSlot = request.requestedTimeSlot;
      set.trackingStatus = 'stopped';
      set.providerConsent = false;
      set.trackingStoppedAt = now;
    }
    const updated = await Booking.findOneAndUpdate({
      _id: booking._id,
      provider: req.user._id,
      status: 'accepted',
      rescheduleRequests: { $elemMatch: { requestId: req.params.requestId, status: 'pending' } }
    }, {
      $set: set,
      ...(decision === 'accepted' ? { $unset: { latestProviderLocation: 1 } } : {})
    }, { new: true, runValidators: true });
    if (!updated) return res.status(409).json({ success: false, message: 'Reschedule request was already handled.' });

    const io = req.app.get('io');
    const service = booking.serviceName || booking.serviceCategory.replaceAll('_', ' ');
    await createAndEmitBookingNotification({
      recipientId: booking.customer,
      bookingId: booking._id,
      type: decision === 'accepted' ? 'reschedule_accepted' : 'reschedule_rejected',
      dedupeKey: `${booking._id}:reschedule_${decision}:${request.requestId}`,
      title: decision === 'accepted' ? 'Schedule change accepted' : 'Schedule change declined',
      message: decision === 'accepted'
        ? `The provider accepted your new ${service} appointment time.`
        : `The provider declined your requested ${service} appointment time.`,
      io
    });
    const populated = await populateParticipants(Booking.findById(updated._id), req.user._id);
    emitBookingRefresh(io, populated);
    if (io) {
      io.to(`user_${booking.customer}`).emit('booking_reschedule_updated', { bookingId: String(booking._id), requestId: request.requestId, status: decision });
      if (decision === 'accepted') {
        io.to(`user_${booking.customer}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'stopped' });
        io.to(`user_${booking.provider}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'stopped' });
      }
    }
    return res.status(200).json({ success: true, message: `Reschedule request ${decision}.`, booking: toBookingResponse(populated, req.user._id) });
  } catch (error) {
    return next(error);
  }
};

const setTrackingConsent = async (req, res, next) => {
  try {
    if (typeof req.body.providerConsent !== 'boolean') {
      return res.status(400).json({ success: false, message: 'providerConsent must be true or false.' });
    }
    if (req.body.providerConsent === true) {
      const provider = await User.findById(req.user._id).select('autoLocationSharingConsent').lean();
      if (provider?.autoLocationSharingConsent !== true) return res.status(403).json({ success: false, message: 'Enable location-sharing consent in your provider profile first.' });
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID format.' });
    }

    const booking = await Booking.findOne({ _id: req.params.id, provider: req.user._id });
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (!['accepted', 'provider_on_the_way', 'in_progress'].includes(booking.status)) {
      return res.status(409).json({ success: false, message: 'Tracking consent is available only for an accepted, active booking.' });
    }
    if (req.body.providerConsent === booking.providerConsent &&
      (req.body.providerConsent ? booking.trackingStatus === 'active' : booking.trackingStatus === 'stopped')) {
      return res.status(200).json({ success: true, message: 'Tracking consent updated.', trackingStatus: booking.trackingStatus, providerConsent: booking.providerConsent });
    }

    const now = new Date();
    const updates = req.body.providerConsent
      ? { providerConsent: true, providerConsentAt: now, trackingStatus: 'active', trackingStartedAt: now, trackingStoppedAt: null, lastLocationUpdateAt: null }
      : { providerConsent: false, trackingStatus: 'stopped', trackingStoppedAt: now };
    const result = await Booking.findOneAndUpdate(
      {
        _id: booking._id,
        provider: req.user._id,
        status: booking.status,
        providerConsent: booking.providerConsent === true ? true : { $ne: true },
        trackingStatus: booking.trackingStatus === 'not_started' ? { $in: ['not_started', null] } : booking.trackingStatus
      },
      { $set: updates, $unset: { latestProviderLocation: 1 } },
      { new: true, runValidators: true }
    );
    if (!result) return res.status(409).json({ success: false, message: 'Booking status changed. Refresh and try again.' });

    const io = req.app.get('io');
    if (io) {
      io.to(`user_${booking.customer}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: result.trackingStatus });
      io.to(`user_${booking.provider}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: result.trackingStatus });
    }
    return res.status(200).json({ success: true, message: 'Tracking consent updated.', trackingStatus: result.trackingStatus, providerConsent: result.providerConsent });
  } catch (error) {
    next(error);
  }
};

const stopProviderTrackingSessions = async (req, res, next) => {
  try {
    if (req.user.role !== 'provider') return res.status(403).json({ success: false, message: 'Only providers can stop provider tracking sessions.' });
    const sessions = await Booking.find({ provider: req.user._id, status: { $in: [...TRACKING_ACTIVE_STATUSES] }, providerConsent: true }).select('_id customer').lean();
    const stoppedAt = new Date();
    let stoppedCount = 0;
    for (const session of sessions) {
      const stopped = await Booking.findOneAndUpdate(
        { _id: session._id, provider: req.user._id, status: { $in: [...TRACKING_ACTIVE_STATUSES] }, providerConsent: true },
        { $set: { providerConsent: false, trackingStatus: 'stopped', trackingStoppedAt: stoppedAt }, $unset: { latestProviderLocation: 1 } },
        { new: true }
      ).select('_id customer');
      if (!stopped) continue;
      stoppedCount += 1;
      const event = { bookingId: String(stopped._id), trackingStatus: 'stopped' };
      const io = req.app.get('io');
      if (io) {
        io.to(`user_${stopped.customer}`).emit('tracking_status_updated', event);
        io.to(`user_${req.user._id}`).emit('tracking_status_updated', event);
      }
    }
    return res.status(200).json({ success: true, stoppedCount });
  } catch (error) { return next(error); }
};

const confirmProviderArrival = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid booking ID format.' });
    }
    const booking = await Booking.findById(req.params.id);
    if (!booking) return res.status(404).json({ success: false, message: 'Booking not found.' });
    if (String(booking.provider) !== String(req.user._id)) {
      return res.status(403).json({ success: false, message: 'Only the assigned provider can confirm arrival.' });
    }
    if (booking.status !== 'provider_on_the_way') {
      return res.status(409).json({ success: false, message: 'Arrival can only be confirmed while the provider is on the way.' });
    }

    const eligibility = getArrivalEligibility(booking);
    if (!eligibility.eligible && !booking.arrivalConfirmedAt) {
      return res.status(409).json({ success: false, message: 'Arrival requires active consented tracking and a fresh, accurate GPS point within the configured arrival radius.' });
    }

    let confirmed = booking;
    let wasJustConfirmed = false;
    if (!booking.arrivalConfirmedAt) {
      confirmed = await Booking.findOneAndUpdate({
        _id: booking._id,
        provider: req.user._id,
        status: 'provider_on_the_way',
        trackingStatus: 'active',
        providerConsent: true,
        arrivalConfirmedAt: null,
        'latestProviderLocation.coordinates': booking.latestProviderLocation.coordinates,
        'latestProviderLocation.updatedAt': booking.latestProviderLocation.updatedAt,
        'latestProviderLocation.accuracyMeters': booking.latestProviderLocation.accuracyMeters
      }, { $set: { arrivalConfirmedAt: new Date() } }, { new: true });
      wasJustConfirmed = Boolean(confirmed);
      if (!confirmed) {
        confirmed = await Booking.findOne({ _id: booking._id, provider: req.user._id, status: 'provider_on_the_way' });
        if (!confirmed?.arrivalConfirmedAt) return res.status(409).json({ success: false, message: 'Tracking changed before arrival could be confirmed. Refresh and try again.' });
      }
    }

    const io = req.app.get('io');
    await createAndEmitBookingNotification({
      recipientId: booking.customer,
      bookingId: booking._id,
      type: 'provider_arrived',
      title: 'Provider has arrived',
      message: `Your provider has arrived for ${booking.serviceName || booking.serviceCategory.replaceAll('_', ' ')}.`,
      dedupeKey: `${booking._id}:provider_arrived`,
      io
    });

    const populated = await populateParticipants(Booking.findById(confirmed._id), req.user._id);
    if (wasJustConfirmed && io) {
      const event = { bookingId: String(booking._id), arrivalConfirmedAt: confirmed.arrivalConfirmedAt };
      io.to(`user_${booking.customer}`).emit('booking_arrival_confirmed', event);
      io.to(`user_${booking.provider}`).emit('booking_arrival_confirmed', event);
      io.to(`user_${booking.customer}`).emit('booking_status_updated', toBookingResponse(populated, booking.customer));
      io.to(`user_${booking.provider}`).emit('booking_status_updated', toBookingResponse(populated, booking.provider));
    }
    return res.status(200).json({
      success: true,
      message: 'Arrival confirmed.',
      alreadyConfirmed: !wasJustConfirmed,
      arrivalConfirmedAt: confirmed.arrivalConfirmedAt,
      booking: toBookingResponse(populated, req.user._id)
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createBooking,
  getMyBookings,
  getBookingById,
  updateBookingStatus,
  cancelBooking,
  requestBookingReschedule,
  respondToReschedule,
  setTrackingConsent,
  stopProviderTrackingSessions,
  confirmProviderArrival
};
