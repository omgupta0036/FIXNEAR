const express = require('express');
const { protect, authorize } = require('../middlewares/authMiddleware');
const rateLimit = require('../middlewares/rateLimit');
const { getEarningsSummary, listEarnings, getEarning, recordSettlement } = require('../controllers/earningController');

const router = express.Router();
const earningsLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 60, name: 'provider-earnings' });

router.get('/summary', protect, authorize('provider'), earningsLimit, getEarningsSummary);
router.get('/', protect, authorize('provider'), earningsLimit, listEarnings);
router.patch('/:id/settle', protect, earningsLimit, recordSettlement);
router.get('/:id', protect, authorize('provider'), earningsLimit, getEarning);

module.exports = router;
