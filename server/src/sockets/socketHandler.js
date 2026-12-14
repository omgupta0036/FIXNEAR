const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Booking = require('../models/Booking');
const { getPhoneVerificationMode } = require('../config/otpProviders');
const { getArrivalEligibility } = require('../services/arrivalService');
const Conversation = require('../models/Conversation');
const { participantQuery, createMessage, messageDto } = require('../services/conversationService');

const isCurrentAccountAllowed = (user) => Boolean(
  user &&
  user.isActive === true &&
  user.emailVerified === true &&
  ['customer', 'provider'].includes(user.role) &&
  (user.phoneVerified === true || (
    getPhoneVerificationMode() === 'email_only' &&
    user.phoneVerified === false
  ))
);

const getCurrentAccount = async (userId) => {
  const user = await User.findById(userId).select('_id role isActive emailVerified phoneVerified autoLocationSharingConsent');
  return isCurrentAccountAllowed(user) ? user : null;
};

const setupSocket = (io) => {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string' || !token || !process.env.JWT_SECRET) {
        return next(new Error('Unauthorized'));
      }
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await getCurrentAccount(decoded.id);
      if (!user) return next(new Error('Unauthorized'));
      socket.data.user = user;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const ownUserRoom = `user_${socket.data.user._id}`;
    socket.join(ownUserRoom);

    // Re-check account state before every client event, so disabling or
    // un-verifying an account revokes its existing socket's privileges.
    socket.use((packet, next) => {
      getCurrentAccount(socket.data.user?._id)
        .then((user) => {
          if (!user) {
            socket.disconnect(true);
            return next(new Error('Unauthorized'));
          }
          socket.data.user = user;
          return next();
        })
        .catch(() => {
          socket.disconnect(true);
          next(new Error('Unauthorized'));
        });
    });

    socket.on('join_booking', async (bookingId) => {
      try {
        const user = socket.data.user;
        if (!/^[a-f\d]{24}$/i.test(String(bookingId))) return;
        const booking = await Booking.findOne({
          _id: bookingId,
          $or: [{ customer: user._id }, { provider: user._id }]
        }).select('_id');
        if (booking) socket.join(`booking_${booking._id}`);
      } catch {
        // Failed authorization checks never create room membership.
      }
    });

    socket.on('leave_booking', async (bookingId) => {
      try {
        const user = socket.data.user;
        if (!/^[a-f\d]{24}$/i.test(String(bookingId))) return;
        const booking = await Booking.findOne({
          _id: bookingId,
          $or: [{ customer: user._id }, { provider: user._id }]
        }).select('_id');
        if (booking) socket.leave(`booking_${booking._id}`);
      } catch {
        // A failed lookup leaves the socket in its current authorized rooms.
      }
    });

    socket.on('messages:join', async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      try {
        const conversationId = payload?.conversationId;
        if (!/^[a-f\d]{24}$/i.test(String(conversationId || ''))) return reply({ success: false, message: 'Invalid conversation.' });
        const conversation = await Conversation.findOne({ _id: conversationId, ...participantQuery(socket.data.user._id) }).select('_id');
        if (!conversation) return reply({ success: false, message: 'Conversation not found.' });
        await socket.join(`conversation_${conversation._id}`);
        return reply({ success: true });
      } catch { return reply({ success: false, message: 'Could not join conversation.' }); }
    });

    socket.on('messages:leave', async (payload) => {
      try {
        const conversationId = payload?.conversationId;
        if (!/^[a-f\d]{24}$/i.test(String(conversationId || ''))) return;
        const allowed = await Conversation.exists({ _id: conversationId, ...participantQuery(socket.data.user._id) });
        if (allowed) await socket.leave(`conversation_${conversationId}`);
      } catch { /* On lookup failure, keep room state unchanged. */ }
    });

    socket.on('messages:send', async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      try {
        const result = await createMessage({ conversationId: payload?.conversationId, user: socket.data.user, text: payload?.text, clientMessageId: payload?.clientMessageId, io });
        if (result.error) return reply({ success: false, message: result.error });
        return reply({ success: true, data: { message: messageDto(result.message), duplicate: result.duplicate } });
      } catch { return reply({ success: false, message: 'Message could not be sent.' }); }
    });

    const startTracking = async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      try {
        const user = socket.data.user;
        const { bookingId } = payload || {};
        if (user.role !== 'provider' || !/^[a-f\d]{24}$/i.test(String(bookingId))) {
          return reply({ success: false, message: 'Invalid tracking request.' });
        }
        const currentProvider = await getCurrentAccount(user._id);
        if (!currentProvider || currentProvider.role !== 'provider' || currentProvider.autoLocationSharingConsent !== true) {
          return reply({ success: false, message: 'Enable location-sharing consent in your provider profile first.' });
        }
        const now = new Date();
        let booking = await Booking.findOne({
          _id: bookingId,
          provider: user._id,
          status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] }
        }).select('_id customer status trackingStatus providerConsent trackingStartedAt');
        if (!booking) return reply({ success: false, message: 'Tracking is available only for your accepted active bookings.' });

        if (booking.trackingStatus !== 'active' || booking.providerConsent !== true) {
          booking = await Booking.findOneAndUpdate({
            _id: bookingId,
            provider: user._id,
            status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] },
            providerConsent: { $ne: true }
          }, {
            $set: {
              trackingStatus: 'active', providerConsent: true, providerConsentAt: now,
              trackingStartedAt: now, trackingStoppedAt: null, lastLocationUpdateAt: null
            },
            $unset: { latestProviderLocation: 1 }
          }, { new: true }).select('_id customer trackingStatus providerConsent');
          if (!booking) {
            booking = await Booking.findOne({ _id: bookingId, provider: user._id, status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] }, trackingStatus: 'active', providerConsent: true }).select('_id customer trackingStatus providerConsent');
          }
        }
        if (!booking) return reply({ success: false, message: 'Tracking could not be started. Refresh the booking and try again.' });

        io.to(`user_${booking.customer}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'active' });
        io.to(`user_${booking.provider}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'active' });
        return reply({ success: true, trackingStatus: 'active' });
      } catch {
        return reply({ success: false, message: 'Tracking could not be started.' });
      }
    };

    const stopTracking = async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      try {
        const user = socket.data.user;
        const { bookingId } = payload || {};
        if (user.role !== 'provider' || !/^[a-f\d]{24}$/i.test(String(bookingId))) {
          return reply({ success: false, message: 'Invalid tracking request.' });
        }
        const now = new Date();
        const booking = await Booking.findOneAndUpdate(
          { _id: bookingId, provider: user._id },
          { $set: { trackingStatus: 'stopped', providerConsent: false, trackingStoppedAt: now }, $unset: { latestProviderLocation: 1 } },
          { new: true }
        ).select('_id customer');
        if (!booking) return reply({ success: false, message: 'Booking not found.' });
        io.to(`user_${booking.customer}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'stopped' });
        io.to(`user_${booking.provider}`).emit('tracking_status_updated', { bookingId: String(booking._id), trackingStatus: 'stopped' });
        return reply({ success: true, trackingStatus: 'stopped' });
      } catch {
        return reply({ success: false, message: 'Tracking could not be stopped.' });
      }
    };

    const publishLocation = async (payload, acknowledge) => {
      const reply = typeof acknowledge === 'function' ? acknowledge : () => {};
      try {
        const user = socket.data.user;
        const { bookingId, latitude, longitude, accuracyMeters } = payload || {};
        const lat = latitude;
        const lng = longitude;
        if (user.role !== 'provider' || !/^[a-f\d]{24}$/i.test(String(bookingId)) ||
          typeof lat !== 'number' || !Number.isFinite(lat) || lat < -90 || lat > 90 ||
          typeof lng !== 'number' || !Number.isFinite(lng) || lng < -180 || lng > 180 ||
          (accuracyMeters !== undefined && (typeof accuracyMeters !== 'number' || !Number.isFinite(accuracyMeters) || accuracyMeters < 0 || accuracyMeters > 100000))) {
          return reply({ success: false, message: 'Invalid location update.' });
        }

        const now = new Date();
        const minimumIntervalMs = 1000;
        const booking = await Booking.findOneAndUpdate({
          _id: bookingId,
          provider: user._id,
          status: { $in: ['accepted', 'provider_on_the_way', 'in_progress'] },
          trackingStatus: 'active',
          providerConsent: true,
          $or: [
            { lastLocationUpdateAt: null },
            { lastLocationUpdateAt: { $lte: new Date(now.getTime() - minimumIntervalMs) } }
          ]
        }, {
          $set: {
            latestProviderLocation: { type: 'Point', coordinates: [lng, lat], accuracyMeters: accuracyMeters ?? null, updatedAt: now },
            lastLocationUpdateAt: now
          }
        }, { new: true }).select('_id customer provider status trackingStatus providerConsent latestProviderLocation customerLocation');

        if (!booking) return reply({ success: false, message: 'Tracking is not active or the update is rate limited.' });
        const update = {
          bookingId: String(booking._id),
          coordinates: [lng, lat],
          accuracyMeters: accuracyMeters ?? null,
          updatedAt: now.toISOString()
        };
        io.to(`user_${booking.customer}`).emit('tracking:location:update', update);
        io.to(`user_${booking.customer}`).emit('provider_location_updated', update);
        if (booking.status === 'provider_on_the_way') {
          const eligibility = getArrivalEligibility(booking, now.getTime());
          io.to(`user_${booking.provider}`).emit('tracking:arrival:eligibility', {
            bookingId: String(booking._id), eligible: eligibility.eligible,
            distanceMeters: eligibility.distanceMeters, accuracyMeters: eligibility.accuracyMeters,
            updatedAt: now.toISOString(), radiusMeters: eligibility.radiusMeters
          });
        }
        return reply({ success: true });
      } catch {
        return reply({ success: false, message: 'Location update could not be processed.' });
      }
    };

    socket.on('tracking:start', startTracking);
    socket.on('tracking:location', publishLocation);
    socket.on('tracking:stop', stopTracking);
    // Preserve the old event name for existing clients while enforcing the
    // same server-side consent, ownership and rate-limit rules.
    socket.on('update_provider_location', publishLocation);

    // Socket.IO removes all room memberships and handlers when the socket
    // disconnects. No client-supplied user ID is used for room management.
  });
};

module.exports = { setupSocket, isCurrentAccountAllowed };
