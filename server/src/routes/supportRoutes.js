const express = require('express');
const { protect } = require('../middlewares/authMiddleware');
const rateLimit = require('../middlewares/rateLimit');
const { supportStatus, chat, listTickets, getTicket, createTicket } = require('../controllers/supportController');

const router = express.Router();
const chatLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 30, name: 'support-ai-chat' });
const ticketLimit = rateLimit({ windowMs: 60 * 60 * 1000, max: 10, name: 'support-ticket-create' });
router.use(protect);
router.get('/status', supportStatus);
router.post('/chat', chatLimit, chat);
router.get('/tickets', listTickets);
router.post('/tickets', ticketLimit, createTicket);
router.get('/tickets/:id', getTicket);

module.exports = router;
