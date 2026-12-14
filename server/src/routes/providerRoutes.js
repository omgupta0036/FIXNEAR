const express = require('express');
const router = express.Router();
const rateLimit = require('../middlewares/rateLimit');
const searchLimit = rateLimit({ windowMs: 15 * 60 * 1000, max: 90, name: 'provider-search' });
const {
  getNearbyProviders,
  getProviderById
} = require('../controllers/providerController');

// Public route to search nearby providers
router.get('/nearby', searchLimit, getNearbyProviders);

// Public route to fetch single provider profile
router.get('/:id', getProviderById);

module.exports = router;
