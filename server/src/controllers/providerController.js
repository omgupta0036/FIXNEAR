const User = require('../models/User');
const Service = require('../models/Service');
const mongoose = require('mongoose');

// @desc    Search nearby service providers using MongoDB $geoNear
// @route   GET /api/providers/nearby
// @access  Public
const getNearbyProviders = async (req, res, next) => {
  try {
    const {
      lng,
      lat,
      maxDistance = 10000, // default 10,000 meters = 10km
      category,
      maxPrice,
      maxServicePrice,
      includeUnavailable,
      minRating,
      sortBy = 'distance',
      page = '1',
      limit = '20'
    } = req.query;

    if (lng === undefined || lat === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Longitude (lng) and Latitude (lat) are required parameters.'
      });
    }
    if (minRating !== undefined || sortBy === 'rating') return res.status(400).json({ success: false, message: 'Provider ratings are not available yet.' });

    const longitude = parseFloat(lng);
    const latitude = parseFloat(lat);

    if (isNaN(longitude) || isNaN(latitude) || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
      return res.status(400).json({
        success: false,
        message: 'Coordinates must be valid numbers.'
      });
    }

    const maxDistMeters = Math.max(100, Math.min(100000, Number(maxDistance) || 10000));
    const pageNumber = Math.max(1, Number.parseInt(page, 10) || 1);
    const pageLimit = Math.min(50, Math.max(1, Number.parseInt(limit, 10) || 20));

    // Base query for geoNear filter
    // Nearby discovery only returns providers who have explicitly opted in.
    // $geoNear also excludes documents without valid indexed coordinates.
    const matchQuery = { role: 'provider', isActive: true, emailVerified: true };

    const requestedCategory = category && category !== 'all'
      ? String(category).trim().toLowerCase()
      : null;
    const activeServiceQuery = { isActive: true };
    if (requestedCategory) activeServiceQuery.category = requestedCategory;
    const parsedServicePrice = Number(maxServicePrice);
    if (maxServicePrice !== undefined && Number.isFinite(parsedServicePrice) && parsedServicePrice >= 0) {
      activeServiceQuery.startingPrice = { $lte: parsedServicePrice };
    }
    const providersWithActiveServices = await Service.distinct('provider', activeServiceQuery);
    matchQuery._id = { $in: providersWithActiveServices };
    if (includeUnavailable !== 'true') matchQuery.isAvailable = true;

    if (maxPrice !== undefined && !isNaN(parseFloat(maxPrice))) {
      matchQuery.hourlyRate = { $lte: parseFloat(maxPrice) };
    }

    if (minRating !== undefined && !isNaN(parseFloat(minRating))) {
      matchQuery.rating = { $gte: parseFloat(minRating) };
    }

    // MongoDB Aggregation Pipeline with $geoNear
    const serviceLookupMatch = {
      $expr: { $eq: ['$provider', '$$providerId'] },
      isActive: true,
      ...(requestedCategory ? { category: requestedCategory } : {}),
      ...(activeServiceQuery.startingPrice ? { startingPrice: activeServiceQuery.startingPrice } : {})
    };
    const pipeline = [
      {
        $geoNear: {
          key: 'location.coordinates',
          near: {
            type: 'Point',
            coordinates: [longitude, latitude]
          },
          distanceField: 'distanceMeters',
          maxDistance: maxDistMeters,
          spherical: true,
          query: matchQuery
        }
      },
      {
        $addFields: {
          ...(requestedCategory ? { category: requestedCategory } : {}),
          distanceKm: {
            $round: [{ $divide: ['$distanceMeters', 1000] }, 2]
          }
        }
      },
      {
        $lookup: {
          from: Service.collection.name,
          let: { providerId: '$_id' },
          pipeline: [
            { $match: serviceLookupMatch },
            { $project: { name: 1, category: 1, description: 1, startingPrice: 1, serviceArea: 1 } },
            { $sort: { startingPrice: 1, name: 1 } }
          ],
          as: 'services'
        }
      },
      { $addFields: { categoryStartingPrice: { $arrayElemAt: ['$services.startingPrice', 0] } } },
      {
        $project: { name: 1, role: 1, category: 1, serviceCategory: 1, hourlyRate: 1, location: 1, isAvailable: 1, experienceYears: 1, bio: 1, distanceMeters: 1, distanceKm: 1, services: 1, categoryStartingPrice: 1 }
      }
    ];

    // Additional sorting
    if (sortBy === 'price_low') {
      pipeline.push({ $sort: { categoryStartingPrice: 1, distanceMeters: 1 } });
    } else if (sortBy === 'price_high') {
      pipeline.push({ $sort: { categoryStartingPrice: -1, distanceMeters: 1 } });
    } else if (sortBy === 'rating') {
      pipeline.push({ $sort: { rating: -1, distanceMeters: 1 } });
    }

    const [{ results: providers = [], total = 0 } = {}] = await User.aggregate([
      ...pipeline,
      { $facet: { results: [{ $skip: (pageNumber - 1) * pageLimit }, { $limit: pageLimit }], count: [{ $count: 'total' }] } },
      { $project: { results: 1, total: { $ifNull: [{ $arrayElemAt: ['$count.total', 0] }, 0] } } }
    ]);

    return res.status(200).json({
      success: true,
      count: providers.length,
      pagination: { page: pageNumber, limit: pageLimit, total, pages: Math.ceil(total / pageLimit) },
      query: {
        coordinates: [longitude, latitude],
        maxDistanceKm: (maxDistMeters / 1000).toFixed(1),
        category: category || 'all',
        sortBy,
        availableOnly: includeUnavailable !== 'true'
      },
      providers
    });
  } catch (error) {
    next(error);
  }
};

// @desc    Get single provider details by ID
// @route   GET /api/providers/:id
// @access  Public
const getProviderById = async (req, res, next) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) {
      return res.status(400).json({ success: false, message: 'Invalid provider ID.' });
    }

    const { lng, lat, category, maxDistance = 10000, maxServicePrice } = req.query;
    const requestedCategory = category && category !== 'all' ? String(category).trim().toLowerCase() : null;
    const validCategories = ['plumber', 'electrician', 'carpenter', 'painter', 'cleaning', 'appliance_repair', 'ac_repair', 'pest_control', 'other'];
    if (requestedCategory && !validCategories.includes(requestedCategory)) {
      return res.status(400).json({ success: false, message: 'Invalid service category.' });
    }
    const hasLng = lng !== undefined;
    const hasLat = lat !== undefined;
    if (hasLng !== hasLat) return res.status(400).json({ success: false, message: 'Both longitude (lng) and latitude (lat) are required.' });

    const provider = await User.findOne({
      _id: req.params.id,
      role: 'provider',
      isActive: true,
      emailVerified: true
    }).select('name role serviceCategory hourlyRate isAvailable experienceYears bio');

    if (!provider) {
      return res.status(404).json({
        success: false,
        message: 'Service provider not found.'
      });
    }

    const serviceQuery = { provider: provider._id, isActive: true };
    if (requestedCategory) serviceQuery.category = requestedCategory;
    const parsedServicePrice = Number(maxServicePrice);
    if (maxServicePrice !== undefined && Number.isFinite(parsedServicePrice) && parsedServicePrice >= 0) {
      serviceQuery.startingPrice = { $lte: parsedServicePrice };
    }
    const services = await Service.find(serviceQuery)
      .select('name category description startingPrice serviceArea')
      .sort({ startingPrice: 1, name: 1 })
      .lean();
    if (requestedCategory && services.length === 0) {
      return res.status(404).json({ success: false, message: 'No active service was found in this category.' });
    }

    let distanceKm = null;
    if (hasLng && hasLat) {
      const longitude = Number(lng);
      const latitude = Number(lat);
      if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || longitude < -180 || longitude > 180 || latitude < -90 || latitude > 90) {
        return res.status(400).json({ success: false, message: 'Coordinates must be valid longitude and latitude values.' });
      }
      const radiusMeters = Math.max(100, Math.min(100000, Number(maxDistance) || 10000));
      const [nearbyProvider] = await User.aggregate([
        {
          $geoNear: {
            key: 'location.coordinates',
            near: { type: 'Point', coordinates: [longitude, latitude] },
            distanceField: 'distanceMeters',
            maxDistance: radiusMeters,
            spherical: true,
            query: { _id: provider._id, role: 'provider', isActive: true, emailVerified: true }
          }
        },
        { $project: { distanceMeters: 1 } }
      ]);
      if (!nearbyProvider) return res.status(404).json({ success: false, message: 'Provider is outside the selected search radius or has no valid service location.' });
      distanceKm = Math.round((nearbyProvider.distanceMeters / 1000) * 100) / 100;
    }

    return res.status(200).json({
      success: true,
      provider,
      services,
      distanceKm
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getNearbyProviders,
  getProviderById
};
