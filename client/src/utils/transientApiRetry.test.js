import test from 'node:test';
import assert from 'node:assert/strict';
import { getTransientRetryDelayMs, MAX_TRANSIENT_GET_RETRIES, shouldRetryTransientGet } from './transientApiRetry.js';

test('only idempotent GET requests retry transient backend and gateway failures', () => {
  assert.equal(shouldRetryTransientGet({ config: { method: 'get' }, response: { status: 502 } }, 0), true);
  assert.equal(shouldRetryTransientGet({ config: { method: 'get' }, response: { status: 500 } }, 0), true);
  assert.equal(shouldRetryTransientGet({ config: { method: 'get' }, response: { status: 503 } }, 0), true);
  assert.equal(shouldRetryTransientGet({ config: { method: 'get' }, response: { status: 504 } }, 0), true);
  assert.equal(shouldRetryTransientGet({ config: { method: 'patch' }, response: { status: 503 } }, 0), false);
  assert.equal(shouldRetryTransientGet({ config: { method: 'get' }, response: { status: 401 } }, 0), false);
  assert.equal(shouldRetryTransientGet({ config: { method: 'get', signal: { aborted: true } } }, 0), false);
  assert.equal(shouldRetryTransientGet({ config: { method: 'get' } }, MAX_TRANSIENT_GET_RETRIES), false);
});

test('transient retries use a bounded backoff', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(getTransientRetryDelayMs), [400, 800, 1600, 2000, 2000, 2000]);
});
