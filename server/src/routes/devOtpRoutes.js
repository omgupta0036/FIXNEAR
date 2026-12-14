const express = require('express');
const { getDevelopmentPhoneOtp, getDevelopmentEmailOtp } = require('../controllers/devOtpController');
const { protectedLocalDevOtpAccess } = require('../middlewares/localDevOtpAccess');

const router = express.Router();

router.get('/phone', protectedLocalDevOtpAccess, getDevelopmentPhoneOtp);
router.get('/email', protectedLocalDevOtpAccess, getDevelopmentEmailOtp);

module.exports = router;
