const express = require('express');
const { protect } = require('../middlewares/authMiddleware');
const rateLimit = require('../middlewares/rateLimit');
const { generateInvoice, listInvoices, getInvoice, downloadInvoicePdf } = require('../controllers/invoiceController');

const router = express.Router();
const invoiceLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 40, name: 'invoices' });

router.get('/', protect, invoiceLimit, listInvoices);
router.post('/payments/:paymentId/generate', protect, invoiceLimit, generateInvoice);
router.get('/:id/pdf', protect, invoiceLimit, downloadInvoicePdf);
router.get('/:id', protect, invoiceLimit, getInvoice);

module.exports = router;
