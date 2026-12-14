const express = require('express');
const { protect, authorize } = require('../middlewares/authMiddleware');
const { listSavedProfessionals, saveProfessional, removeProfessional } = require('../controllers/savedProfessionalController');
const router = express.Router();
router.use(protect, authorize('customer'));
router.get('/', listSavedProfessionals);
router.post('/:providerId', saveProfessional);
router.delete('/:providerId', removeProfessional);
module.exports = router;
