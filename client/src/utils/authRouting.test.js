import test from 'node:test';
import assert from 'node:assert/strict';
import { customerDashboardPathForSection, customerDashboardSectionFromSearch, dashboardPathAfterLogin, dashboardPathForRole } from './authRouting.js';

test('customers go to the customer dashboard', () => {
  assert.equal(dashboardPathForRole('customer'), '/customer');
});

test('providers go to the provider dashboard', () => {
  assert.equal(dashboardPathForRole('provider'), '/provider');
});

test('customer navigation points to the registered customer route and URL-persisted profile section', () => {
  assert.equal(customerDashboardPathForSection('bookings'), '/customer?section=bookings');
  assert.equal(customerDashboardPathForSection('overview'), '/customer?section=overview');
  assert.equal(customerDashboardPathForSection('services'), '/customer?section=services');
  assert.equal(customerDashboardPathForSection('profile'), '/customer?section=profile');
  assert.equal(customerDashboardPathForSection('invoices'), '/customer?section=invoices');
  assert.equal(customerDashboardPathForSection('payments'), '/customer?section=payments');
  assert.equal(customerDashboardPathForSection('notifications'), '/customer?section=notifications');
});

test('dashboard section defaults to bookings and restores profile from the URL', () => {
  assert.equal(customerDashboardSectionFromSearch(''), 'bookings');
  assert.equal(customerDashboardSectionFromSearch('?section=bookings'), 'bookings');
  assert.equal(customerDashboardSectionFromSearch('?section=services'), 'services');
  assert.equal(customerDashboardSectionFromSearch('?section=profile'), 'profile');
  assert.equal(customerDashboardSectionFromSearch('?section=invoices'), 'invoices');
  assert.equal(customerDashboardSectionFromSearch('?section=unknown'), 'bookings');
});

test('browser history restores the section encoded by each dashboard URL', () => {
  const historyEntries = ['/customer?section=overview', '/customer?section=services', '/customer?section=bookings', '/customer?section=profile'];
  assert.deepEqual(historyEntries.map((entry) => customerDashboardSectionFromSearch(entry.split('?')[1] || '')), ['overview', 'services', 'bookings', 'profile']);
});

test('login restores an authorized requested dashboard section and rejects cross-role destinations', () => {
  assert.equal(dashboardPathAfterLogin('customer', { pathname: '/customer/services' }), '/customer/services');
  assert.equal(dashboardPathAfterLogin('customer', { pathname: '/customer', search: '?section=profile' }), '/customer?section=profile');
  assert.equal(dashboardPathAfterLogin('provider', { pathname: '/provider', search: '?tab=jobs' }), '/provider?tab=jobs');
  assert.equal(dashboardPathAfterLogin('provider', { pathname: '/customer', search: '?section=profile' }), '/provider');
});
