const { isDatabaseConnectivityError } = require('../utils/databaseErrors');

const errorHandler = (err, req, res, next) => {
  const databaseUnavailable = isDatabaseConnectivityError(err);
  if (databaseUnavailable) {
    console.error(`[Error] Database operation unavailable (${err.name || 'connection error'}).`);
  } else {
    console.error('[Error]', err.stack || err.message);
  }

  let statusCode = databaseUnavailable ? 503 : err.statusCode || err.status || (res.statusCode === 200 ? 500 : res.statusCode);
  let message = databaseUnavailable ? 'The database is temporarily unavailable. Please retry shortly.' : err.message || 'Internal Server Error';

  // Mongoose CastError — invalid ObjectId format in URL params
  if (err.name === 'CastError' && err.kind === 'ObjectId') {
    statusCode = 400;
    message = `Invalid ID format: '${err.value}' is not a valid resource identifier.`;
  }

  // Mongoose duplicate key error (code 11000)
  if (err.code === 11000) {
    statusCode = 400;
    const field = Object.keys(err.keyValue)[0];
    message = `An account with that ${field} already exists.`;
  }

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors)
      .map((val) => val.message)
      .join(', ');
  }

  // JWT errors
  if (err.name === 'JsonWebTokenError') {
    statusCode = 401;
    message = 'Invalid token. Please log in again.';
  }

  if (err.name === 'TokenExpiredError') {
    statusCode = 401;
    message = 'Token has expired. Please log in again.';
  }

  res.status(statusCode).json({
    success: false,
    message,
    // Never expose stack traces to clients in production
    ...(process.env.NODE_ENV === 'development' && !databaseUnavailable && { stack: err.stack })
  });
};

module.exports = errorHandler;
