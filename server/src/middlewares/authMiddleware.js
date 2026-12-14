const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { isDatabaseConnectivityError } = require('../utils/databaseErrors');

const getJwtSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  throw new Error('JWT_SECRET is not configured.');
};

const protect = async (req, res, next) => {
  let token;

  if (
    req.headers.authorization &&
    req.headers.authorization.startsWith('Bearer ')
  ) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({
      success: false,
      message: 'Not authorized to access this route. Token missing.'
    });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());

    const user = await User.findById(decoded.id);
    if (!user || !user.isActive || user.emailVerified !== true) {
      return res.status(401).json({
        success: false,
        message: 'This account is inactive or not verified.'
      });
    }

    req.user = user;
    next();
  } catch (error) {
    if (isDatabaseConnectivityError(error)) return next(error);
    return res.status(401).json({
      success: false,
      message: error.name === 'JsonWebTokenError' ? 'Invalid or expired token.' : 'Authentication could not be verified.'
    });
  }
};

const authorize = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: User role '${req.user ? req.user.role : 'anonymous'}' is not authorized to access this resource.`
      });
    }
    next();
  };
};

module.exports = { protect, authorize };
