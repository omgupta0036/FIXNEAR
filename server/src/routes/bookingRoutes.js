const express = require('express');
const router = express.Router();
const {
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
} = require('../controllers/bookingController');
const { submitPriceProposal, respondToPriceProposal } = require('../controllers/priceProposalController');
const { protect, authorize } = require('../middlewares/authMiddleware');
const rateLimit = require('../middlewares/rateLimit');
const createLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 20, name: 'booking-create' });
const statusLimit = rateLimit({ windowMs: 15 *  60 * 1000, max: 40, name: 'booking-status' });
const priceLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, name: 'booking-price' });

// Customer creates booking
router.post('/', protect, authorize('customer'), createLimit, createBooking);

// Get bookings for logged-in user (Customer or Provider)
router.get('/my-bookings', protect, getMyBookings);
router.post('/tracking/stop-all', protect, authorize('provider'), statusLimit, stopProviderTrackingSessions);

// Get specific booking details
router.get('/:id', protect, getBookingById);

// Update status (Customer cancels, Provider accepts/rejects/starts/completes)
router.patch('/:id/status', protect, statusLimit, updateBookingStatus);
router.patch('/:id/cancel', protect, statusLimit, cancelBooking);
router.post('/:id/reschedule', protect, authorize('customer'), statusLimit, requestBookingReschedule);
router.patch('/:id/reschedule/:requestId', protect, authorize('provider'), statusLimit, respondToReschedule);
router.patch('/:id/tracking-consent', protect, authorize('provider'), statusLimit, setTrackingConsent);
router.patch('/:id/confirm-arrival', protect, authorize('provider'), statusLimit, confirmProviderArrival);
router.post('/:id/price-proposals', protect, authorize('provider'), priceLimit, submitPriceProposal);
router.patch('/:id/price-proposals/:version/:action', protect, authorize('customer'), priceLimit, respondToPriceProposal);

module.exports = router;
