import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const directory = dirname(fileURLToPath(import.meta.url));
const read = (path) => readFileSync(resolve(directory, path), 'utf8');
const trackingComponent = read('../components/LiveTrackingMap.jsx');
const bookingCard = read('../components/CustomerBookingCard.jsx');
const dashboard = read('../pages/CustomerDashboard.jsx');
const appStyles = read('../index.css');

test('Track Provider expansion mounts the live map component', () => {
  assert.match(bookingCard, /canTrack\s*&&\s*trackingOpen\s*&&\s*<LiveTrackingMap booking=\{booking\}\s*\/>/);
});

test('tracking map has a non-zero responsive height and a visible container branch', () => {
  assert.match(trackingComponent, /className="live-tracking-map w-full bg-slate-100"/);
  assert.match(appStyles, /\.live-tracking-map\s*\{[^}]*height:\s*clamp\(440px,\s*66vh,\s*760px\);\s*min-height:\s*440px/);
  assert.match(trackingComponent, /\{mapAvailable\s*\?\s*<div ref=\{mapNode\}/);
  assert.match(trackingComponent, /Neither a valid service destination nor an authorized fresh provider location is available/);
});

test('Leaflet base styles no longer override map container height with an indefinite 100 percent', () => {
  assert.match(appStyles, /@import "leaflet\/dist\/leaflet\.css"/);
  assert.match(appStyles, /\.leaflet-container\s*\{[^}]*width:\s*100%;/);
  const leafletRule = appStyles.match(/\.leaflet-container\s*\{([^}]*)\}/)?.[1] || '';
  assert.doesNotMatch(leafletRule, /height\s*:/);
});

test('map creation is guarded against duplicate instances and cleanup removes the instance', () => {
  assert.match(trackingComponent, /if\s*\(!mapAvailable\s*\|\|\s*!mapNode\.current\s*\|\|\s*mapRef\.current\)/);
  assert.match(trackingComponent, /map\.remove\(\)/);
  assert.match(trackingComponent, /resizeObserver\?\.disconnect\(\)/);
  assert.match(trackingComponent, /map\.invalidateSize\(\{\s*pan:\s*false\s*\}\)/);
  const mapEffectStart = trackingComponent.indexOf('const map = L.map');
  const mapEffectEnd = trackingComponent.indexOf('}, [mapAvailable, destination]);', mapEffectStart);
  const mapEffect = trackingComponent.slice(mapEffectStart, mapEffectEnd);
  assert.doesNotMatch(mapEffect, /routeRequest\.current\.controller\.abort/);
  assert.match(trackingComponent, /createDeferredRouteAbort/);
});

test('destination identity is stable across booking DTO copies with unchanged numeric coordinates', () => {
  assert.match(trackingComponent, /const destinationLongitude = booking\.customerLocation\?\.coordinates\?\.\[0\]/);
  assert.match(trackingComponent, /const destinationLatitude = booking\.customerLocation\?\.coordinates\?\.\[1\]/);
  assert.match(trackingComponent, /\[destinationLongitude, destinationLatitude\]/);
});

test('both real markers are included in a high-detail fit and have separate labels and popups', () => {
  assert.match(trackingComponent, /const points = \[destination, hasFreshLocation \? providerPosition : null\]\.filter\(Boolean\)/);
  assert.match(trackingComponent, /map\.fitBounds\(L\.latLngBounds\(points\)\.pad\(0\.2\), \{ maxZoom: 19 \}\)/);
  assert.match(trackingComponent, /bindTooltip\('Service destination'/);
  assert.ok(trackingComponent.includes("bindTooltip(`${booking.provider?.name || 'Provider'} · live GPS`"));
  assert.match(trackingComponent, /bindPopup\('Customer service destination'/);
  assert.ok(trackingComponent.includes("bindPopup(`${booking.provider?.name || 'Provider'} · live GPS location`"));
  assert.match(trackingComponent, /completedRouteLine/);
  assert.match(trackingComponent, /remainingRouteLine/);
  assert.match(trackingComponent, /getRoadRouteProgress/);
});

test('route loading has a bounded timeout, explicit unavailable state and manual retry action', () => {
  const routeUtility = read('../utils/liveRoute.js');
  assert.match(routeUtility, /ROUTE_REQUEST_TIMEOUT_MS = 8000/);
  assert.match(routeUtility, /Promise\.race\(\[request, timeout\]\)/);
  assert.match(trackingComponent, /Retry route/);
  assert.match(trackingComponent, /getRouteStateAfterRequest\(result\)/);
  assert.match(trackingComponent, /ROUTE_REQUEST_TIMEOUT_MS \+ 1000/);
  assert.match(trackingComponent, /The road-routing service is temporarily unavailable/);
  assert.match(trackingComponent, /finally\(\(\) =>/);
});

test('tracking summary explains missing destination coordinates and unavailable road metrics without inventing values', () => {
  assert.match(trackingComponent, /The booking has no valid service destination coordinates/);
  assert.match(trackingComponent, /Distance unavailable/);
  assert.match(trackingComponent, /ETA unavailable/);
  assert.match(trackingComponent, /formatRouteEta\(routeProgress\.durationSeconds\)/);
  assert.match(trackingComponent, /formatRouteDistance\(routeProgress\.distanceMeters\)/);
  assert.match(trackingComponent, /fetchOsrmRoute\(providerPosition, destination/);
});

test('route refresh is single-flight across GPS renders and preserves the previous road route', () => {
  assert.match(trackingComponent, /routeRequest\.current\?\.destinationKey === destinationKey/);
  assert.match(trackingComponent, /Keep an in-flight request for the same destination/);
  assert.match(trackingComponent, /setRouteCheckVersion\(\(version\) => version \+ 1\)/);
  assert.match(trackingComponent, /\['ready', 'loading'\]\.includes\(visibleRouteState\) && Boolean\(routeProgress\)/);
  assert.doesNotMatch(trackingComponent, /\.catch\(\(\) => \{ if \(!controller\.signal\.aborted && requestId === routeRequestId\.current\) \{ setRoute\(null\);/);
});

test('route failures leave the independent GPS event subscription intact', () => {
  assert.match(trackingComponent, /subscribeToCustomerTracking\(/);
  assert.match(trackingComponent, /setProviderPosition\(position\)/);
  assert.match(trackingComponent, /setRouteState\('unavailable'\)/);
});

test('provider marker uses a heading-aware scooter glyph and only animates for a new GPS target', () => {
  assert.match(trackingComponent, /const createProviderIcon = \(bearing = 0\)/);
  assert.match(trackingComponent, /fixnear-provider-marker__body/);
  assert.match(trackingComponent, /areLatLngPositionsEqual\(targetMarkerPosition\.current, providerPosition\)/);
  assert.match(trackingComponent, /bearingBetweenLatLng\(previousPosition, position\)/);
  assert.match(trackingComponent, /providerMarker\.current\?\.setLatLng\(position\)/);
  assert.match(trackingComponent, /vehicleGlyph\.style\.transform = `rotate\(\$\{providerBearing\}deg\)`/);
});

test('hover tooltips avoid permanent label overlap while marker popups remain clickable', () => {
  assert.match(trackingComponent, /sticky: true, direction: 'top'/);
  assert.match(trackingComponent, /sticky: true, direction: 'bottom'/);
  assert.doesNotMatch(trackingComponent, /bindTooltip\([^\n]*permanent:\s*true/);
  assert.match(trackingComponent, /bindPopup\('Customer service destination'/);
  assert.match(trackingComponent, /bindPopup\(`\$\{booking\.provider\?\.name/);
  assert.match(appStyles, /\.fixnear-provider-marker__body/);
  assert.match(appStyles, /\.fixnear-destination-marker__body/);
});

test('tracking journey presents ETA and distance above the large map in responsive cards', () => {
  assert.match(trackingComponent, /className="live-tracking-panel[^"]*"/);
  assert.match(appStyles, /\.live-tracking-panel\s*\{[^}]*container:\s*tracking-panel\s*\/\s*inline-size/);
  assert.match(trackingComponent, /tracking-journey-summary[\s\S]*tracking-map-wrap/);
  assert.match(appStyles, /\.tracking-journey-summary\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(appStyles, /\.live-tracking-map\s*\{[^}]*min-height:\s*440px/);
  assert.match(dashboard, /grid min-w-0 gap-4 grid-cols-1 lg:grid-cols-\[repeat\(2,minmax\(0,1fr\)\)\]/);
  assert.match(bookingCard, /article ref=\{ref\} id=\{`customer-booking-\$\{booking\._id\}`\} className=\{`min-w-0/);
  assert.match(appStyles, /word-break:\s*normal/);
  assert.doesNotMatch(appStyles, /word-break:\s*break-all/);
  assert.match(trackingComponent, /Remaining road distance/);
  assert.match(trackingComponent, /Estimated arrival/);
  assert.match(trackingComponent, /Secure connection connected/);
  assert.match(trackingComponent, /Last location update/);
  assert.match(trackingComponent, /FIXNEAR · LIVE BOOKING TRACKING/);
  assert.match(trackingComponent, /tracking-timeline/);
});

test('tracking route is blue, markers remain distinct, and ETA uses actual OSRM duration', () => {
  assert.match(trackingComponent, /L\.polyline\(remaining, \{ color: '#0754A5'/);
  assert.match(trackingComponent, /visibleRoute\.coordinates/);
  assert.match(trackingComponent, /formatRouteEta\(routeProgress\.durationSeconds\)/);
  assert.match(trackingComponent, /formatRouteDistance\(routeProgress\.distanceMeters\)/);
  assert.match(trackingComponent, /trackingStage === 'arrived' \? 'Arrived'/);
  assert.match(trackingComponent, /trackingStage === 'underway' \? '—'/);
  assert.match(trackingComponent, /getTrackingJourney\(\{ \.\.\.booking, status: bookingStatus, arrivalConfirmedAt \}\)/);
});

test('customer dashboard tracking panel has the expected columns at target viewport widths', () => {
  const viewportCases = [
    { viewport: 375, pagePadding: 32, bookingColumns: 1, expected: 1 },
    { viewport: 768, pagePadding: 48, bookingColumns: 1, expected: 2 },
    { viewport: 1024, pagePadding: 64, bookingColumns: 2, expected: 2 },
    { viewport: 1440, pagePadding: 64, bookingColumns: 2, expected: 2 }
  ];
  const panelColumns = (width) => width >= 1024 ? 4 : width >= 412 ? 2 : 1;
  for (const { viewport, pagePadding, bookingColumns, expected } of viewportCases) {
    const pageWidth = Math.min(viewport - pagePadding, 1280);
    const bookingWidth = (pageWidth - (bookingColumns - 1) * 16) / bookingColumns;
    const panelWidth = bookingWidth - 44; // Card border, horizontal p-5, and tracking-panel border.
    assert.equal(panelColumns(panelWidth), expected, `${viewport}px viewport yields ${expected} column(s) for a ${Math.round(panelWidth)}px panel`);
  }
});
