const express = require('express');
const rateLimit = require('../middlewares/rateLimit');
const controller = require('../controllers/locationController');
const router = express.Router();

router.get('/reverse-geocode', rateLimit({ windowMs: 60 * 1000, max: 20, name: 'reverse-geocode' }), controller.reverseGeocode);
router.get('/search', rateLimit({ windowMs: 60 * 1000, max: 20, name: 'location-search' }), controller.searchPlaces);

module.exports = router;
