import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { filterProviderJobs, getProviderJobCounts } from './providerJobs.js';

const bookings = [
  { _id: '1', status: 'pending' }, { _id: '2', status: 'accepted' },
  { _id: '3', status: 'provider_on_the_way' }, { _id: '4', status: 'in_progress' },
  { _id: '5', status: 'completed' }, { _id: '6', status: 'cancelled' }, { _id: '7', status: 'rejected' }
];

test('unified job filters include every provider booking exactly in its status group', () => {
  assert.deepEqual(filterProviderJobs(bookings, 'all'), bookings);
  assert.deepEqual(filterProviderJobs(bookings, 'active').map((item) => item._id), ['2', '3', '4']);
  assert.equal(filterProviderJobs(bookings, 'pending')[0]._id, '1');
  assert.deepEqual(getProviderJobCounts(bookings), { all: 7, pending: 1, active: 3, completed: 1, cancelled: 1, rejected: 1 });
});

test('provider sidebar uses unified Jobs navigation and keeps unrelated workspace sections', () => {
  const layout = readFileSync(new URL('../layouts/DashboardLayouts.jsx', import.meta.url), 'utf8');
  const providerLinks = layout.slice(layout.indexOf('const providerItems'), layout.indexOf('const pageTitles'));
  assert.match(providerLinks, /label: 'Jobs', tab: 'jobs', icon: BriefcaseBusiness/);
  for (const label of ['Messages', 'Services & Rates', 'Payments & Earnings', 'Invoices', 'Notifications', 'Help & AI Support']) assert.ok(providerLinks.includes(label));
  for (const label of ['Booking Requests', 'Active Jobs', 'Completed Jobs', 'Cancelled Jobs', 'Rejected Requests']) assert.ok(!providerLinks.includes(label));
});

test('unified jobs view exposes date filters and searchable booking collection', () => {
  const collection = readFileSync(new URL('../components/BookingCollection.jsx', import.meta.url), 'utf8');
  assert.match(collection, /Filter bookings from date/);
  assert.match(collection, /Filter bookings to date/);
  assert.match(collection, /booking\.customer\?\.name/);
  assert.match(collection, /booking\._id/);
  assert.match(collection, /booking\.serviceName/);
});

test('tracking status control opens the active session for the matching booking', () => {
  const dashboard = readFileSync(new URL('../pages/ProviderDashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /onClick=\{\(\) => onViewTracking\?\.\(b\._id\)\}/);
  assert.match(dashboard, /setJobFilter\('active'\)/);
  assert.match(dashboard, /provider-tracking-\$\{trackingFocusBookingId\}/);
  assert.match(dashboard, /id=\{`provider-tracking-\$\{booking\._id\}`\}/);
  assert.match(dashboard, /min-h-11[^>]*>View tracking status<\/button>/);
});
