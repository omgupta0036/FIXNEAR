import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(src, path), 'utf8');

test('customer and provider dashboards route to the reusable support center', () => {
  const layouts = read('layouts/DashboardLayouts.jsx');
  const customer = read('pages/CustomerDashboard.jsx');
  const provider = read('pages/ProviderDashboard.jsx');
  const routing = read('utils/authRouting.js');
  assert.match(layouts, /Help & AI Support/);
  assert.match(layouts, /section: 'support'/);
  assert.match(layouts, /tab: 'support'/);
  assert.match(customer, /section === 'support' && <SupportCenter role="customer"\/>/);
  assert.match(provider, /tab === 'support' && <SupportCenter role="provider"\/>/);
  assert.match(routing, /'notifications', 'support'/);
});

test('support UI uses authenticated chat and ticket APIs with retry, clear and confirmation states', () => {
  const support = read('components/SupportCenter.jsx');
  assert.match(support, /api\.post\('\/support\/chat'/);
  assert.match(support, /api\.post\('\/support\/tickets'/);
  assert.match(support, /api\.get\('\/support\/tickets\?limit=30'/);
  assert.match(support, /setTicketNotice\(`Support request/);
  assert.match(support, /onClick=\{clearConversation\}/);
  assert.match(support, /onClick=\{\(\) => \{ const last/);
  assert.match(support, /Suggested questions/);
});
