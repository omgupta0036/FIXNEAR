const DATABASE_CONNECTIVITY_ERROR_NAMES = new Set([
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoServerSelectionError',
  'MongoTopologyClosedError',
  'MongoNotConnectedError',
  'MongooseServerSelectionError'
]);

const isDatabaseConnectivityError = (error) => DATABASE_CONNECTIVITY_ERROR_NAMES.has(error?.name) ||
  ['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND'].includes(error?.code);

module.exports = { isDatabaseConnectivityError };
