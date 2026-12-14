import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getServiceSuggestions } from './serviceSearch.js';
import { getNotificationDestination } from './notificationNavigation.js';

const read = (path) => readFileSync(resolve(process.cwd(), path), 'utf8');

test('Services autocomplete examples all resolve to the expected existing discovery categories', () => {
  for (const [query, category] of [['elec','electrician'],['bijli','electrician'],['plumb','plumber'],['nal','plumber'],['ac','ac_repair'],['safai','cleaning'],['badhai','carpenter'],['cockroach','pest_control']]) {
    assert.equal(getServiceSuggestions(query)[0]?.categoryId, category, query);
  }
});

test('dashboard sidebar and routes expose saved professionals and messages without changing homepage', () => {
  const layouts = read('src/layouts/DashboardLayouts.jsx');
  const dashboard = read('src/pages/CustomerDashboard.jsx');
  const provider = read('src/pages/ProviderDashboard.jsx');
  const app = read('src/App.jsx');
  assert.match(layouts, /Saved Professionals.*section: 'saved'/);
  assert.match(layouts, /Messages.*section: 'messages'/);
  assert.match(layouts, /tab: 'messages'/);
  assert.match(dashboard, /<SavedProfessionalsPage\/>/);
  assert.match(dashboard, /<MessagesCenter role="customer"\/>/);
  assert.match(provider, /<MessagesCenter role="provider"\/>/);
  assert.match(app, /path="\/" element=\{<PublicLayout[^\n]*LandingPage/);
});

test('provider Messages link remains beside unified Jobs and opens the shared provider conversation page', () => {
  const layouts = read('src/layouts/DashboardLayouts.jsx');
  const dashboard = read('src/pages/ProviderDashboard.jsx');
  const messages = read('src/components/MessagesCenter.jsx');
  const jobsPosition = layouts.indexOf("{ label: 'Jobs', tab: 'jobs'");
  const messagesPosition = layouts.indexOf("{ label: 'Messages', tab: 'messages'");
  const servicesPosition = layouts.indexOf("{ label: 'Services & Rates', tab: 'services'");
  assert.ok(jobsPosition >= 0 && jobsPosition < messagesPosition && messagesPosition < servicesPosition);
  assert.match(layouts, /to: `\/provider\$\{item\.tab === 'overview' \? '' : `\?tab=\$\{item\.tab\}`\}`/);
  assert.match(layouts, /active: currentTab === item\.tab/);
  assert.match(dashboard, /'messages'.*<MessagesCenter role="provider"\/>/s);
  assert.match(messages, /api\.get\('\/conversations'\)/);
  assert.match(messages, /conversation\.participant\?\.name/);
  assert.match(messages, /conversation\.lastMessage/);
});

test('saved actions and message UI call authenticated APIs and use authorized Socket.IO events', () => {
  const saved = read('src/components/SaveProfessionalButton.jsx');
  const page = read('src/components/SavedProfessionalsPage.jsx');
  const messages = read('src/components/MessagesCenter.jsx');
  const context = read('src/context/SavedProfessionalsContext.jsx');
  assert.match(context, /api\.get\('\/saved-professionals'\)/);
  assert.match(context, /api\.post\(`\/saved-professionals/);
  assert.match(page, /No professionals saved yet/);
  assert.match(saved, /aria-pressed=\{saved\}/);
  assert.match(messages, /messages:join/);
  assert.match(messages, /messages:send/);
  assert.match(messages, /messages:leave/);
  assert.match(messages, /\/conversations\//);
  assert.match(messages, /REST fallback/);
});

test('provider and customer booking cards reuse the authorized conversation API and verified phone actions', () => {
  const provider = read('src/pages/ProviderDashboard.jsx');
  const customer = read('src/components/CustomerBookingCard.jsx');
  assert.match(provider, /Message Customer/);
  assert.match(provider, /tel:\$\{customerPhone\}/);
  assert.match(customer, /api\.post\('\/conversations', \{ bookingId: booking\._id \}\)/);
  assert.match(customer, /canShowVerifiedProviderPhone/);
  assert.match(customer, /Message Provider/);
  assert.doesNotMatch(provider, /<nav className="mb-6 flex gap-2 overflow-x-auto/);
});

test('notification navigation targets existing role-specific dashboard sections', () => {
  assert.equal(getNotificationDestination({ role: 'provider', type: 'new_booking_request', bookingId: 'b1' }), '/provider?tab=requests&booking=b1');
  assert.equal(getNotificationDestination({ role: 'customer', type: 'booking_accepted', bookingId: 'b2' }), '/customer?section=bookings&booking=b2');
  assert.equal(getNotificationDestination({ role: 'provider', type: 'payment_received', bookingId: 'b3' }), '/provider?tab=earnings&booking=b3');
  assert.equal(getNotificationDestination({ role: 'customer', conversationId: 'c1', kind: 'message' }), '/customer?section=messages&conversation=c1');
  assert.equal(getNotificationDestination({ role: 'provider', conversationId: 'c2', kind: 'message' }), '/provider?tab=messages&conversation=c2');
});

test('dashboard toast view uses persisted notification events with bounded, dismissible display', () => {
  const context = read('src/context/NotificationContext.jsx');
  const viewport = read('src/components/DashboardToastViewport.jsx');
  const messageService = read('../server/src/services/conversationService.js');
  assert.match(context, /socket\.on\('notification:new'/);
  assert.doesNotMatch(context, /socket\.on\('messages:conversation'/);
  assert.match(messageService, /type: 'message_received'/);
  assert.match(context, /slice\(-30\)/);
  assert.match(viewport, /toasts\.slice\(0, 3\)/);
  assert.match(viewport, /setTimeout\(\(\) => dismissToast\(toast\.id\), 5000\)/);
  assert.match(viewport, /aria-label="Dismiss notification"/);
  assert.equal(getNotificationDestination({ role: 'provider', type: 'message_received', bookingId: 'b4' }), '/provider?tab=messages');
  assert.match(read('src/components/NotificationBell.jsx'), /\{unreadCount\}/);
  assert.match(read('src/context/NotificationContext.jsx'), /fetchGeneration/);
  assert.match(read('src/context/NotificationContext.jsx'), /pendingReads/);
});
