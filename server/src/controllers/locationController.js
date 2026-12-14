const { reverseGeocode, searchPlaces, isCoordinate } = require('../services/reverseGeocodeService');

exports.reverseGeocode = async (req, res) => {
  const latitude = typeof req.query.lat === 'string' && req.query.lat.trim() ? Number(req.query.lat) : NaN;
  const longitude = typeof req.query.lon === 'string' && req.query.lon.trim() ? Number(req.query.lon) : NaN;
  if (!isCoordinate(latitude, longitude)) {
    return res.status(400).json({ success: false, message: 'A valid latitude and longitude are required.' });
  }
  try {
    const data = await reverseGeocode(latitude, longitude);
    return res.json({ success: true, data });
  } catch (error) {
    const status = error.code === 'UPSTREAM_RATE_LIMIT' ? 429 : error.code === 'INVALID_COORDINATES' ? 400 : 503;
    return res.status(status).json({ success: false, message: status === 429 ? 'Address lookup is busy. Please wait and try again.' : 'A readable address is temporarily unavailable.' });
  }
};

exports.searchPlaces = async (req, res) => {
  try {
    const results = await searchPlaces(req.query.q);
    return res.json({ success: true, data: { results } });
  } catch (error) {
    if (error.code === 'INVALID_QUERY') return res.status(400).json({ success: false, message: 'Enter at least 3 characters to search for a place.' });
    const status = error.code === 'UPSTREAM_RATE_LIMIT' ? 429 : 503;
    return res.status(status).json({ success: false, message: status === 429 ? 'Place search is busy. Please wait and try again.' : 'Place search is temporarily unavailable.' });
  }
};
