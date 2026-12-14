import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const read = (path) => readFileSync(resolve(src, path), 'utf8');

test('Home keeps the existing landing page and showcase sections', () => {
  const app = read('App.jsx');
  const landing = read('pages/LandingPage.jsx');
  assert.match(app, /path="\/" element={<PublicLayout showNavbar=\{false\}><LandingPage/);
  assert.doesNotMatch(app, /path="\/" element=\{[^}]*CustomerDashboard/);
  assert.match(landing, /<Navbar/);
  assert.match(landing, /<LandingShowcase/);
  for (const section of ['recommended-providers', 'how-it-works', 'why-fixnear', 'more']) assert.ok(landing.includes(section));
});

test('Services opens a separate customer route inside its protected dashboard layout', () => {
  const app = read('App.jsx');
  const navbar = read('components/Navbar.jsx');
  const layouts = read('layouts/DashboardLayouts.jsx');
  const dashboard = read('pages/ServicesDashboard.jsx');
  assert.match(app, /path="\/customer" element={<CustomerDashboardRoute\/>/);
  assert.match(app, /searchParams\.get\('section'\) === 'services' \? <ServicesDashboard\/>/);
  assert.match(app, /path="\/customer\/services" element={<Navigate to="\/customer\?section=services"/);
  assert.match(app, /allowedRoles=\{\['customer'\]\}><CustomerDashboardLayout/);
  assert.match(navbar, /customerDashboardPathForSection\('services'\)/);
  assert.match(navbar, /customerDashboardPathForSection\('bookings'\)/);
  assert.match(layouts, /to: '\/customer\?section=services'/);
  assert.match(dashboard, /api\.get\('\/providers\/nearby'/);
  assert.match(dashboard, /<BookingModal/);
  assert.match(dashboard, /initialServiceId=\{bookingTarget\?\.service\?\._id\}/);
});

test('category results and profile reuse protected customer dashboard discovery and existing booking APIs', () => {
  const app = read('App.jsx');
  const dashboard = read('pages/ServicesDashboard.jsx');
  const utilities = read('utils/serviceDiscovery.js');
  assert.match(app, /allowedRoles=\{\['customer'\]\}><CustomerDashboardLayout/);
  assert.match(app, /section'\) === 'services' \? <ServicesDashboard/);
  assert.match(dashboard, /category: nextCategory/);
  assert.match(dashboard, /api\.get\(`\/providers\/\$\{encodeURIComponent\(providerId\)\}`/);
  assert.match(dashboard, /setSearchParams\(next/);
  assert.match(dashboard, /No professionals found nearby\./);
  assert.match(dashboard, /Back to Categories/);
  assert.match(dashboard, /initialServiceId=\{bookingTarget\?\.service\?\._id\}/);
  assert.match(utilities, /coordinates\[0\]/);
  assert.match(utilities, /maxDistance: radius \* 1000/);
});

test('dashboard sidebars are separate from public layouts and role-specific', () => {
  const app = read('App.jsx');
  const layouts = read('layouts/DashboardLayouts.jsx');
  const publicLayout = read('layouts/PublicLayout.jsx');
  assert.match(publicLayout, /<Navbar/);
  assert.match(publicLayout, /<Outlet/);
  assert.match(app, /<PublicLayout/);
  assert.match(app, /<CustomerDashboardLayout/);
  assert.match(app, /<ProviderDashboardLayout/);
  for (const item of ['Explore Services', 'My Bookings', 'Payments', 'Notifications', 'My Profile', 'Help & AI Support']) assert.ok(layouts.includes(item));
  for (const item of ['Jobs', 'Services & Rates', 'Payments & Earnings']) assert.ok(layouts.includes(item));
  for (const item of ['Booking Requests', 'Active Jobs', 'Completed Jobs', 'Cancelled Jobs', 'Rejected Requests']) assert.ok(!layouts.includes(item));
  assert.match(layouts, /<NotificationBell\/>/);
  assert.match(layouts, /logout\(\)/);
});

test('service dashboard renders live backend prices and only displays ratings when supplied', () => {
  const dashboard = read('pages/ServicesDashboard.jsx');
  const providerCard = read('components/NearbyProviderCard.jsx');
  assert.match(dashboard, /formatINR\(service\.startingPrice\)/);
  assert.match(providerCard, /typeof provider\.rating === 'number'/);
  assert.match(providerCard, /provider\.isAvailable \? 'Available' : 'Unavailable'/);
  assert.match(providerCard, /disabled=\{!provider\.isAvailable \|\| !selectedService\}/);
});
