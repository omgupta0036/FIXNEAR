import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(resolve(here, 'ProviderEarnings.jsx'), 'utf8');
const dashboard = readFileSync(resolve(here, '../pages/ProviderDashboard.jsx'), 'utf8');

test('provider earnings view uses authenticated summary and paginated history APIs', () => {
  assert.match(source, /api\.get\('\/earnings\/summary'/);
  assert.match(source, /api\.get\('\/earnings'/);
  assert.match(source, /page: pagination\.page, limit: 20/);
  assert.match(dashboard, /tab === 'earnings' && <ProviderEarnings\/>/);
});

test('earnings view displays integer-paise values as INR and includes date filtering', () => {
  assert.match(source, /formatINR\(\(Number\(paise\) \|\| 0\) \/ 100\)/);
  assert.match(source, /type="date"/);
  assert.match(source, /commissionRateBps \/ 100/);
  assert.match(source, /reversedGrossPaise/);
});

test('provider dashboard does not offer an unprivileged settlement or transfer action', () => {
  assert.match(source, /No bank transfer is initiated/);
  assert.doesNotMatch(source, /api\.(post|patch)\([^\n]*settle/);
});
