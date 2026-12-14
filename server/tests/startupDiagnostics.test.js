const test = require('node:test');
const assert = require('node:assert/strict');
const { getSafeMongoFailureCode } = require('../src/config/db');

test('Mongo startup diagnostics retain a nested safe TLS failure code', () => {
  const error = {
    reason: { servers: new Map([['opaque-node', { error: { name: 'MongoNetworkError', cause: { code: 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR' } } }]]) }
  };
  assert.equal(getSafeMongoFailureCode(error), 'ERR_SSL_TLSV1_ALERT_INTERNAL_ERROR');
});

test('Mongo startup diagnostics never return arbitrary error text as a code', () => {
  assert.equal(getSafeMongoFailureCode({ cause: { code: 'TLS alert includes private detail' } }), undefined);
  assert.equal(getSafeMongoFailureCode({ code: 'ENOTFOUND' }), 'ENOTFOUND');
});
