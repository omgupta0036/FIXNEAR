import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const source = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'BookingPricePanel.jsx'), 'utf8');
const customerCard = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'CustomerBookingCard.jsx'), 'utf8');
const providerDashboard = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../pages/ProviderDashboard.jsx'), 'utf8');

test('customer and provider completed bookings mount the shared final-price panel', () => {
  assert.match(customerCard, /booking\.status === 'completed' && <BookingPricePanel key=\{booking\.updatedAt\} booking=\{booking\} role="customer"/);
  assert.match(providerDashboard, /b\.status === 'completed' && <BookingPricePanel key=\{b\.updatedAt\} booking=\{b\} role="provider"/);
});

test('provider submits only breakdown components and the client never submits the total', () => {
  assert.match(source, /laborPaise, materialPaise, additionalPaise, discountPaise/);
  assert.match(source, /backend calculates totalPaise/);
  assert.doesNotMatch(source, /totalPaise\s*:/);
  assert.match(source, /Description of additional charges/);
});

test('customer must explicitly approve and can request a reasoned revision', () => {
  assert.match(source, /I reviewed the breakdown and approve this final job amount/);
  assert.match(source, /disabled=\{busy \|\| !acceptConfirmed\}/);
  assert.match(source, /\/accept/);
  assert.match(source, /\/revision/);
  assert.match(source, /Reason for revision/);
  assert.match(source, /Proposal history/);
});

test('accepted final amount is shown as locked and historical breakdown remains visible', () => {
  assert.match(source, /Locked final job amount/);
  assert.match(source, /This amount cannot be edited/);
  assert.match(source, /proposal\.totalPaise/);
  assert.match(source, /customerResponse/);
});
