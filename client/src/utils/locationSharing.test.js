import test from 'node:test';
import assert from 'node:assert/strict';
import { getLocationErrorMessage } from './locationSharing.js';
import { readFileSync } from 'node:fs';

const providerSharingSource = readFileSync(new URL('../components/ProviderLocationSharing.jsx', import.meta.url), 'utf8');

test('geolocation permission denial has a useful browser-settings recovery message', () => {
  assert.match(getLocationErrorMessage({ code: 1 }), /permission was denied/i);
  assert.match(getLocationErrorMessage({ code: 1 }), /browser settings/i);
});

test('lost GPS signal and timeout are reported without fabricating a position', () => {
  assert.match(getLocationErrorMessage({ code: 2 }), /location is unavailable/i);
  assert.match(getLocationErrorMessage({ code: 3 }), /GPS fix took too long/i);
});

test('provider tracking starts only from the explicit manual control after consent and browser permission', () => {
  assert.match(providerSharingSource, /user\.autoLocationSharingConsent !== true/);
  assert.match(providerSharingSource, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(providerSharingSource, /navigator\.geolocation\.watchPosition/);
  assert.match(providerSharingSource, /onClick=\{startSharing\}/);
  assert.match(providerSharingSource, /Start Sharing Location/);
  assert.match(providerSharingSource, /Stop Sharing Location/);
  assert.match(providerSharingSource, /consentPromptOpen/);
  assert.match(providerSharingSource, /Agree and start sharing/);
  assert.match(providerSharingSource, /api\.patch\('\/auth\/profile', \{ autoLocationSharingConsent: true \}\)/);
  assert.match(providerSharingSource, /updateUser\(updated\)/);
  assert.match(providerSharingSource, /await beginTracking\(position\)/);
  assert.doesNotMatch(providerSharingSource, /automaticAttempted|startSharing\(\)\.then/);
  assert.match(providerSharingSource, /ack\(socket, 'tracking:start'/);
  assert.match(providerSharingSource, /socket\.emit\('tracking:location'/);
  const dashboard = readFileSync(new URL('../pages/ProviderDashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /const updateStatus = async \(bookingId, status\)/);
  assert.doesNotMatch(dashboard, /consentBooking|acceptWithLocationConsent|tracking-consent-title/);
  assert.match(dashboard, /I consent to share my live location when I manually start tracking a job/);
  assert.match(dashboard, /type="submit" disabled=\{profileSaving\}/);
  assert.match(dashboard, /Profile and location-sharing consent saved\./);
  assert.match(dashboard, /profileFeedback\.message/);
});

test('location sharing remains mounted at dashboard level across status-tab and page changes', () => {
  const dashboard = readFileSync(new URL('../pages/ProviderDashboard.jsx', import.meta.url), 'utf8');
  assert.match(dashboard, /aria-label="Provider location-sharing sessions"/);
  assert.match(dashboard, /active\.map\(\(booking\) => <div id=\{`provider-tracking-\$\{booking\._id\}`\} key=\{booking\._id\}[^>]*><ProviderLocationSharing/);
  assert.match(dashboard, /className=\{tab === 'jobs' && jobFilter === 'active' \? 'mt-5 space-y-3' : 'hidden'\}/);
});
