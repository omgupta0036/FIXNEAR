const assert = require('node:assert/strict');
const { isDatabaseConnectivityError } = require('../src/utils/databaseErrors');
const errorHandler = require('../src/middlewares/errorHandler');

const responseFor = (error, environment = 'production') => {
  const originalEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = environment;
  const result = { statusCode: 200, headers: {}, body: null };
  const response = {
    status(code) { result.statusCode = code; return this; },
    set(name, value) { result.headers[name] = value; return this; },
    json(body) { result.body = body; return this; }
  };
  const originalError = console.error;
  console.error = () => {};
  try { errorHandler(error, {}, response, () => {}); } finally {
    console.error = originalError;
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  }
  return result;
};

assert.equal(isDatabaseConnectivityError({ name: 'MongoServerSelectionError' }), true);
assert.equal(isDatabaseConnectivityError({ name: 'MongoNetworkTimeoutError' }), true);
assert.equal(isDatabaseConnectivityError({ name: 'JsonWebTokenError' }), false);

const networkFailure = responseFor({ name: 'MongoServerSelectionError', message: 'contains private topology details', stack: 'sensitive stack' }, 'development');
assert.equal(networkFailure.statusCode, 503);
assert.equal(networkFailure.body.success, false);
assert.match(networkFailure.body.message, /temporarily unavailable/);
assert.equal('stack' in networkFailure.body, false);
assert.equal(JSON.stringify(networkFailure.body).includes('private topology'), false);

const authFailure = responseFor({ name: 'JsonWebTokenError', message: 'invalid token' });
assert.equal(authFailure.statusCode, 401);
assert.equal(authFailure.body.message, 'Invalid token. Please log in again.');

console.log('Availability middleware checks: 6 passed.');
