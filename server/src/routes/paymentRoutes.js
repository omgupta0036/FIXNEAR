const express = require('express');
const { protect } = require('../middlewares/authMiddleware');
const rateLimit = require('../middlewares/rateLimit');
const { getPayment, selectPaymentMethod, confirmCashReceived, submitUpiReference, verifyPayment } = require('../controllers/paymentController');
const { createOrder, verifyCheckout, reconcilePayment, webhook } = require('../controllers/razorpayController');

const router = express.Router();
const paymentLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, name: 'payments' });

router.get('/bookings/:bookingId', protect, paymentLimit, getPayment);
router.post('/bookings/:bookingId/select', protect, paymentLimit, selectPaymentMethod);
router.patch('/:paymentId/cash/confirm', protect, paymentLimit, confirmCashReceived);
router.post('/:paymentId/upi/reference', protect, paymentLimit, submitUpiReference);
router.patch('/:paymentId/verify', protect, paymentLimit, verifyPayment);
router.post('/razorpay/webhook', webhook);
router.post('/bookings/:bookingId/razorpay/order', protect, paymentLimit, createOrder);
router.post('/:paymentId/razorpay/verify', protect, paymentLimit, verifyCheckout);
router.post('/:paymentId/razorpay/reconcile', protect, paymentLimit, reconcilePayment);

module.exports = router;
