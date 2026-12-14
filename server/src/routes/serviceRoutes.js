const express = require('express');
const { protect, authorize } = require('../middlewares/authMiddleware');
const controller = require('../controllers/serviceController');
const router = express.Router();
const rateLimit = require('../middlewares/rateLimit');
router.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 90, name: 'service-api' }));

router.get('/', controller.listServices);
router.get('/mine', protect, authorize('provider'), controller.listMine);
router.post('/', protect, authorize('provider'), controller.createService);
router.patch('/:id', protect, authorize('provider'), controller.updateService);
router.delete('/:id', protect, authorize('provider'), controller.deleteService);
module.exports = router;
