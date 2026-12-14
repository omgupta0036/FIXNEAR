import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import { Check, Clock3, MessageCircle, Navigation, Phone } from 'lucide-react';
import { useSocket } from '../context/SocketContext';
import api from '../services/api';
import { formatINR, formatIndianDate } from '../utils/formatters';
import { canShowVerifiedProviderPhone } from '../utils/customerDashboard';
import { getCustomerTrackingMessage, getPermittedLatestLocation, getTrackingPositionForEvent, isFreshTrackingTimestamp, isPermittedTrackingBooking, isValidGeoJsonCoordinates, subscribeToCustomerTracking } from '../utils/customerTracking';
import { buildOsrmRouteUrl, fetchOsrmRoute, formatRouteDistance, formatRouteEta, getRouteStateAfterRequest, ROUTE_REQUEST_TIMEOUT_MS, shouldRefreshRoute } from '../utils/liveRoute';
import { canRenderTrackingRoute, hasValidMapLocation, initializeTrackingMapView, isTrackingMapReady, isValidTrackingPosition } from '../utils/trackingMapLifecycle';
import { areLatLngPositionsEqual, bearingBetweenLatLng, distanceBetweenLatLng, interpolateLatLng, isPlausibleProviderFix, MIN_MARKER_MOVEMENT_METERS } from '../utils/trackingMotion';
import { formatArrivalTime, getRoadRouteProgressResult } from '../utils/routeProgress';
import { createDeferredRouteAbort } from '../utils/trackingRouteLifecycle';
import { getTrackingJourney } from '../utils/trackingJourney';

const toLatLng = (coordinates) => isValidGeoJsonCoordinates(coordinates) ? [coordinates[1], coordinates[0]] : null;
const terminalStatuses = ['completed', 'cancelled', 'rejected'];
const createProviderIcon = (bearing = 0) => L.divIcon({
  className: 'fixnear-provider-marker',
  html: `<span class="fixnear-provider-marker__body"><svg style="transform:rotate(${bearing}deg)" viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="white" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="5" cy="18" r="2.5"/><circle cx="19" cy="18" r="2.5"/><path d="m5 18 4-7h5l2 7h3M9 11l2-4h4m-1 0h4m-4 0 2 11M9 11l4 7"/></svg></span>`,
  iconSize: [48, 48],
  iconAnchor: [24, 24]
});

const LiveTrackingMap = ({ booking }) => {
  const { socket, connected, joinBookingRoom, leaveBookingRoom } = useSocket();
  const mapNode = useRef(null);
  const mapRef = useRef(null);
  const mapReadyRef = useRef(false);
  const destinationMarker = useRef(null);
  const providerMarker = useRef(null);
  const completedRouteLine = useRef(null);
  const remainingRouteLine = useRef(null);
  const animationFrame = useRef(null);
  const currentMarkerPosition = useRef(null);
  const targetMarkerPosition = useRef(null);
  const trackingAllowed = useRef(isPermittedTrackingBooking(booking));
  const lastEventTimestamp = useRef(0);
  const previousFix = useRef(null);
  const lastRouteRequest = useRef({ from: null, at: 0 });
  const lastRouteDestination = useRef(null);
  const routeRequest = useRef(null);
  const routeRequestId = useRef(0);
  const routeWatchdog = useRef(null);
  const routeAbortLifecycle = useRef(null);
  const didInitialFit = useRef(false);
  const didInitialRouteFit = useRef(false);
  const [mapReady, setMapReady] = useState(false);
  const [providerPosition, setProviderPosition] = useState(() => getPermittedLatestLocation(booking)?.position || null);
  const providerPositionRef = useRef(providerPosition);
  const [lastUpdatedAt, setLastUpdatedAt] = useState(() => getPermittedLatestLocation(booking)?.updatedAt || null);
  const [route, setRoute] = useState(null);
  const [routeState, setRouteState] = useState('waiting');
  const [routeRetryKey, setRouteRetryKey] = useState(0);
  const [routeCheckVersion, setRouteCheckVersion] = useState(0);
  const [trackingStatus, setTrackingStatus] = useState(booking.trackingStatus || 'not_started');
  const [providerConsent, setProviderConsent] = useState(booking.providerConsent === true);
  const [bookingStatus, setBookingStatus] = useState(booking.status);
  const bookingStatusRef = useRef(booking.status);
  const [providerBearing, setProviderBearing] = useState(0);
  const [arrivalConfirmedAt, setArrivalConfirmedAt] = useState(booking.arrivalConfirmedAt || null);
  const arrivalConfirmedRef = useRef(Boolean(booking.arrivalConfirmedAt));
  const destinationLongitude = booking.customerLocation?.coordinates?.[0];
  const destinationLatitude = booking.customerLocation?.coordinates?.[1];
  const destination = useMemo(() => toLatLng([destinationLongitude, destinationLatitude]), [destinationLongitude, destinationLatitude]);
  const bookingTrackingData = useMemo(() => ({
    status: booking.status,
    trackingStatus: booking.trackingStatus,
    providerConsent: booking.providerConsent,
    latestProviderLocation: booking.latestProviderLocation,
    arrivalConfirmedAt: booking.arrivalConfirmedAt
  }), [booking.status, booking.trackingStatus, booking.providerConsent, booking.latestProviderLocation, booking.arrivalConfirmedAt]);
  const activeBooking = ['accepted', 'provider_on_the_way', 'in_progress'].includes(bookingStatus);
  const consentActive = isPermittedTrackingBooking({ status: bookingStatus, trackingStatus, providerConsent });
  const hasFreshLocation = consentActive && isValidTrackingPosition(providerPosition);
  const mapAvailable = hasValidMapLocation(hasFreshLocation ? providerPosition : null, booking.customerLocation?.coordinates);
  const statusMessage = getCustomerTrackingMessage({ status: bookingStatus, trackingStatus, providerConsent }, { connected, hasLocation: Boolean(hasFreshLocation) });
  const isTerminal = terminalStatuses.includes(bookingStatus);
  const trackingStage = bookingStatus === 'in_progress' ? 'underway' : arrivalConfirmedAt ? 'arrived' : 'approaching';
  const visibleRoute = hasFreshLocation && !isTerminal && trackingStage === 'approaching' ? route : null;
  const visibleRouteState = !hasFreshLocation || isTerminal ? 'waiting' : !destination ? 'unavailable' : routeState;
  const routeProgressResult = useMemo(() => getRoadRouteProgressResult(visibleRoute, providerPosition), [visibleRoute, providerPosition]);
  const routeProgress = routeProgressResult.progress;

  useEffect(() => {
    if (!routeAbortLifecycle.current) {
      routeAbortLifecycle.current = createDeferredRouteAbort(() => {
        routeRequest.current?.controller.abort(); routeRequest.current = null; routeRequestId.current += 1;
        if (routeWatchdog.current) window.clearTimeout(routeWatchdog.current);
        routeWatchdog.current = null;
      });
    }
    const lifecycle = routeAbortLifecycle.current;
    lifecycle.mount();
    return () => lifecycle.unmount();
  }, []);

  useEffect(() => {
    const permitted = isPermittedTrackingBooking(bookingTrackingData);
    trackingAllowed.current = permitted;
    setTrackingStatus(bookingTrackingData.trackingStatus || 'not_started');
    setProviderConsent(permitted);
    setBookingStatus(bookingTrackingData.status);
    bookingStatusRef.current = bookingTrackingData.status;
    const snapshot = permitted ? getPermittedLatestLocation(bookingTrackingData) : null;
    providerPositionRef.current = snapshot?.position || null;
    setProviderPosition(snapshot?.position || null);
    setLastUpdatedAt(snapshot?.updatedAt || null);
    lastEventTimestamp.current = snapshot ? new Date(snapshot.updatedAt).getTime() : 0;
    previousFix.current = snapshot ? { coordinates: [snapshot.position[1], snapshot.position[0]], updatedAt: snapshot.updatedAt } : null;
    setProviderBearing(0);
    setArrivalConfirmedAt(booking.arrivalConfirmedAt || null);
    arrivalConfirmedRef.current = Boolean(booking.arrivalConfirmedAt);
    if (!snapshot) setRoute(null);
  }, [bookingTrackingData, booking.arrivalConfirmedAt]);

  useEffect(() => {
    if (!socket || !activeBooking) return undefined;
    let subscribed = true;
    const onLocation = (update) => {
      if (terminalStatuses.includes(bookingStatusRef.current)) return;
      const position = getTrackingPositionForEvent(update, booking._id);
      const timestamp = new Date(update?.updatedAt).getTime();
      if (!position || !trackingAllowed.current || !isFreshTrackingTimestamp(update?.updatedAt) || timestamp <= lastEventTimestamp.current ||
          (Number.isFinite(update?.accuracyMeters) && update.accuracyMeters > 100)) return;
      const nextFix = { coordinates: update.coordinates, updatedAt: update.updatedAt };
      if (!isPlausibleProviderFix(previousFix.current, nextFix)) return;
      if (previousFix.current) {
        const previousPosition = [previousFix.current.coordinates[1], previousFix.current.coordinates[0]];
        if (distanceBetweenLatLng(previousPosition, position) >= MIN_MARKER_MOVEMENT_METERS) setProviderBearing(bearingBetweenLatLng(previousPosition, position) ?? 0);
      }
      previousFix.current = nextFix;
      lastEventTimestamp.current = timestamp;
      setTrackingStatus('active'); setProviderConsent(true);
      providerPositionRef.current = position; setProviderPosition(position); setLastUpdatedAt(update.updatedAt);
    };
    const onStatus = (update) => {
      if (String(update?.bookingId) !== String(booking._id)) return;
      const active = update.trackingStatus === 'active' && activeBooking;
      trackingAllowed.current = active;
      setTrackingStatus(update.trackingStatus || 'not_started'); setProviderConsent(active);
      if (!active) {
        providerPositionRef.current = null; previousFix.current = null;
        setProviderPosition(null); setLastUpdatedAt(null); setRoute(null); setRouteState('waiting'); lastEventTimestamp.current = 0;
      }
    };
    const onArrivalConfirmed = (event) => {
      if (String(event?.bookingId) === String(booking._id) && event.arrivalConfirmedAt) {
        arrivalConfirmedRef.current = true; setArrivalConfirmedAt(event.arrivalConfirmedAt);
      }
    };
    const onBookingUpdated = (update) => {
      if (String(update?._id || update?.bookingId) !== String(booking._id)) return;
      if (typeof update.status === 'string') { bookingStatusRef.current = update.status; setBookingStatus(update.status); }
      if (update.arrivalConfirmedAt) { arrivalConfirmedRef.current = true; setArrivalConfirmedAt(update.arrivalConfirmedAt); }
      if (update.trackingStatus) setTrackingStatus(update.trackingStatus);
      if (terminalStatuses.includes(update.status)) {
        trackingAllowed.current = false; providerPositionRef.current = null; previousFix.current = null;
        setProviderPosition(null); setLastUpdatedAt(null); setRoute(null);
      }
    };
    const refreshPermittedLocation = async () => {
      try {
        const { data } = await api.get(`/bookings/${booking._id}`);
        if (!subscribed) return;
        const latest = data?.booking;
        if (!latest) return;
        bookingStatusRef.current = latest.status; setBookingStatus(latest.status);
        if (latest.arrivalConfirmedAt) { arrivalConfirmedRef.current = true; setArrivalConfirmedAt(latest.arrivalConfirmedAt); }
        const permitted = isPermittedTrackingBooking(latest);
        trackingAllowed.current = permitted; setProviderConsent(permitted);
        setTrackingStatus(latest.trackingStatus || 'not_started');
        const snapshot = getPermittedLatestLocation(latest);
        if (snapshot) {
          const timestamp = new Date(snapshot.updatedAt).getTime();
          if (timestamp >= lastEventTimestamp.current) {
            lastEventTimestamp.current = timestamp; providerPositionRef.current = snapshot.position;
            previousFix.current = { coordinates: [snapshot.position[1], snapshot.position[0]], updatedAt: snapshot.updatedAt };
            setProviderPosition(snapshot.position); setLastUpdatedAt(snapshot.updatedAt);
          }
        } else {
          providerPositionRef.current = null; previousFix.current = null; setProviderPosition(null);
          setLastUpdatedAt(null); setRoute(null); lastEventTimestamp.current = 0;
        }
      } catch {
        if (subscribed) {
          trackingAllowed.current = false; providerPositionRef.current = null; previousFix.current = null;
          setProviderPosition(null); setLastUpdatedAt(null); setRoute(null);
        }
      }
    };
    const unsubscribe = subscribeToCustomerTracking({ socket, bookingId: booking._id, onLocation, onStatus, onReconnect: refreshPermittedLocation, join: joinBookingRoom, leave: leaveBookingRoom });
    socket.on('booking_arrival_confirmed', onArrivalConfirmed);
    socket.on('booking_status_updated', onBookingUpdated);
    return () => { subscribed = false; unsubscribe(); socket.off('booking_arrival_confirmed', onArrivalConfirmed); socket.off('booking_status_updated', onBookingUpdated); };
  }, [socket, connected, booking._id, activeBooking, joinBookingRoom, leaveBookingRoom]);

  useEffect(() => {
    if (!lastUpdatedAt) return undefined;
    const ageMs = Date.now() - new Date(lastUpdatedAt).getTime();
    const timer = window.setTimeout(() => { providerPositionRef.current = null; setProviderPosition(null); setRoute(null); setRouteState('unavailable'); }, Math.max(0, 120000 - ageMs));
    return () => window.clearTimeout(timer);
  }, [lastUpdatedAt]);

  useEffect(() => {
    if (!mapAvailable || !mapNode.current || mapRef.current) return undefined;
    const map = L.map(mapNode.current, { zoomControl: true, scrollWheelZoom: false });
    if (!initializeTrackingMapView(map, providerPositionRef.current, destination)) { map.remove(); return undefined; }
    mapRef.current = map; mapReadyRef.current = true; didInitialFit.current = false; didInitialRouteFit.current = false;
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map);
    const container = mapNode.current;
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (isTrackingMapReady(map, mapRef, mapReadyRef.current)) map.invalidateSize({ pan: false }); }) : null;
    resizeObserver?.observe(container);
    const sizeFrame = requestAnimationFrame(() => { if (isTrackingMapReady(map, mapRef, mapReadyRef.current)) map.invalidateSize({ pan: false }); });
    setMapReady(true);
    return () => {
      if (animationFrame.current) cancelAnimationFrame(animationFrame.current);
      cancelAnimationFrame(sizeFrame); resizeObserver?.disconnect(); mapReadyRef.current = false;
      didInitialFit.current = false; didInitialRouteFit.current = false;
      destinationMarker.current = null; providerMarker.current = null; targetMarkerPosition.current = null;
      completedRouteLine.current = null; remainingRouteLine.current = null; currentMarkerPosition.current = null;
      map.remove(); if (mapRef.current === map) mapRef.current = null; setMapReady(false);
    };
  }, [mapAvailable, destination]);

  useEffect(() => {
    const map = mapRef.current;
    if (!isTrackingMapReady(map, mapRef, mapReadyRef.current) || !mapReady) return undefined;
    const destinationIcon = L.divIcon({ className: 'fixnear-destination-marker', html: '<span class="fixnear-destination-marker__body"><span aria-hidden="true">⌂</span></span>', iconSize: [38, 42], iconAnchor: [19, 35] });
    if (destination) {
      if (destinationMarker.current) destinationMarker.current.setLatLng(destination);
      else destinationMarker.current = L.marker(destination, { icon: destinationIcon, title: 'Customer service destination', zIndexOffset: 200 }).addTo(map).bindPopup('Customer service destination').bindTooltip('Service destination', { sticky: true, direction: 'bottom', offset: [0, 18], className: 'tracking-map-tooltip tracking-map-tooltip-destination' });
    }
    if (hasFreshLocation && providerPosition) {
      if (!providerMarker.current) {
        providerMarker.current = L.marker(providerPosition, { icon: createProviderIcon(0), title: 'Provider live GPS location', zIndexOffset: 400 }).addTo(map).bindPopup(`${booking.provider?.name || 'Provider'} · live GPS location`).bindTooltip(`${booking.provider?.name || 'Provider'} · live GPS`, { sticky: true, direction: 'top', offset: [0, -27], className: 'tracking-map-tooltip tracking-map-tooltip-provider' });
        currentMarkerPosition.current = providerPosition; targetMarkerPosition.current = providerPosition;
      } else if (!areLatLngPositionsEqual(targetMarkerPosition.current, providerPosition)) {
        targetMarkerPosition.current = providerPosition;
        if (animationFrame.current) cancelAnimationFrame(animationFrame.current);
        const from = currentMarkerPosition.current || providerMarker.current.getLatLng().toArray();
        const startedAt = performance.now();
        const animate = (now) => {
          const progress = Math.min(1, (now - startedAt) / 700);
          const position = interpolateLatLng(from, providerPosition, progress) || providerPosition;
          providerMarker.current?.setLatLng(position); currentMarkerPosition.current = position;
          if (progress < 1) animationFrame.current = requestAnimationFrame(animate); else animationFrame.current = null;
        };
        animationFrame.current = requestAnimationFrame(animate);
      }
    } else if (providerMarker.current) {
      providerMarker.current.remove(); providerMarker.current = null; currentMarkerPosition.current = null; targetMarkerPosition.current = null;
      if (animationFrame.current) cancelAnimationFrame(animationFrame.current);
    }
    const routeReady = canRenderTrackingRoute(map, mapRef, mapReadyRef.current, visibleRoute?.coordinates);
    if (routeReady) {
      const completed = routeProgress?.completedCoordinates?.length > 1 ? routeProgress.completedCoordinates : [];
      const remaining = routeProgress?.remainingCoordinates?.length > 1 ? routeProgress.remainingCoordinates : visibleRoute.coordinates;
      if (completed.length > 1) {
        if (completedRouteLine.current) completedRouteLine.current.setLatLngs(completed);
        else completedRouteLine.current = L.polyline(completed, { color: '#93c5fd', weight: 6, opacity: 0.9, lineCap: 'round', lineJoin: 'round' }).addTo(map);
      } else if (completedRouteLine.current) { completedRouteLine.current.remove(); completedRouteLine.current = null; }
      if (remainingRouteLine.current) remainingRouteLine.current.setLatLngs(remaining);
      else remainingRouteLine.current = L.polyline(remaining, { color: '#0754A5', weight: 7, opacity: 0.98, lineCap: 'round', lineJoin: 'round' }).addTo(map);
      remainingRouteLine.current.setStyle({ color: '#0754A5' });
    } else {
      if (completedRouteLine.current) { completedRouteLine.current.remove(); completedRouteLine.current = null; }
      if (remainingRouteLine.current) { remainingRouteLine.current.remove(); remainingRouteLine.current = null; }
    }
    const routePoints = visibleRoute?.coordinates?.length > 1 ? visibleRoute.coordinates : [];
    if (!didInitialRouteFit.current && routePoints.length > 1 && destination && hasFreshLocation) {
      map.fitBounds(L.latLngBounds([...routePoints, destination, providerPosition]).pad(0.2), { maxZoom: 17 });
      didInitialFit.current = true; didInitialRouteFit.current = true;
    } else if (!didInitialFit.current) {
      const points = [destination, hasFreshLocation ? providerPosition : null].filter(Boolean);
      if (points.length > 1) map.fitBounds(L.latLngBounds(points).pad(0.2), { maxZoom: 19 }); else if (points.length === 1) map.setView(points[0], 14);
      if (hasFreshLocation) didInitialFit.current = true;
    } else if (hasFreshLocation && providerPosition && !map.getBounds().pad(-0.2).contains(providerPosition)) map.panTo(providerPosition, { animate: true, duration: 0.5 });
    const timer = window.setTimeout(() => map.invalidateSize(), 100);
    return () => window.clearTimeout(timer);
  }, [destination, providerPosition, hasFreshLocation, visibleRoute, routeProgress, mapReady, booking.provider?.name]);

  useEffect(() => {
    if (!providerMarker.current || !mapReady) return;
    const vehicleGlyph = providerMarker.current.getElement()?.querySelector('svg');
    if (vehicleGlyph) vehicleGlyph.style.transform = `rotate(${providerBearing}deg)`;
  }, [providerBearing, mapReady]);

  useEffect(() => {
    if (!hasFreshLocation || !providerPosition || !destination || isTerminal || trackingStage !== 'approaching') {
      routeRequest.current?.controller.abort(); routeRequest.current = null; routeRequestId.current += 1;
      if (routeWatchdog.current) window.clearTimeout(routeWatchdog.current);
      routeWatchdog.current = null; lastRouteRequest.current = { from: null, at: 0 };
      return undefined;
    }
    const destinationKey = buildOsrmRouteUrl(destination, destination);
    if (lastRouteDestination.current !== destinationKey) { lastRouteDestination.current = destinationKey; lastRouteRequest.current = { from: null, at: 0 }; }
    // Keep an in-flight request for the same destination across GPS updates; route refresh is movement-gated below.
    if (routeRequest.current?.destinationKey === destinationKey) return undefined;
    if (routeRequest.current) { routeRequest.current.controller.abort(); routeRequest.current = null; }
    const { from: routedFrom, at: lastRequestedAt } = lastRouteRequest.current;
    if (!shouldRefreshRoute({ currentProvider: providerPosition, routedFrom, now: Date.now(), lastRequestedAt })) return undefined;
    if (routeWatchdog.current) window.clearTimeout(routeWatchdog.current);
    const controller = new AbortController(); routeRequest.current = { controller, destinationKey };
    const requestId = ++routeRequestId.current;
    lastRouteRequest.current = { from: providerPosition, at: Date.now() };
    setRouteState('loading');
    routeWatchdog.current = window.setTimeout(() => {
      if (requestId !== routeRequestId.current || controller.signal.aborted) return;
      controller.abort(); routeRequest.current = null; routeWatchdog.current = null; setRouteState('unavailable');
    }, ROUTE_REQUEST_TIMEOUT_MS + 1000);
    fetchOsrmRoute(providerPosition, destination, { signal: controller.signal }).then((result) => {
      if (controller.signal.aborted || requestId !== routeRequestId.current) return;
      setRoute(result); setRouteState(getRouteStateAfterRequest(result));
    }).catch(() => {
      if (!controller.signal.aborted && requestId === routeRequestId.current) setRouteState('unavailable');
    }).finally(() => {
      if (requestId !== routeRequestId.current) return;
      if (routeWatchdog.current) window.clearTimeout(routeWatchdog.current);
      routeWatchdog.current = null;
      if (routeRequest.current?.controller === controller) routeRequest.current = null;
      setRouteState((current) => current === 'loading' ? 'unavailable' : current);
      setRouteCheckVersion((version) => version + 1);
    });
    return undefined;
  }, [providerPosition, destination, hasFreshLocation, isTerminal, trackingStage, routeRetryKey, routeCheckVersion]);

  const routeMetricsReady = trackingStage === 'approaching' && ['ready', 'loading'].includes(visibleRouteState) && Boolean(routeProgress);
  const routeUnavailableMessage = !destination
    ? 'The booking has no valid service destination coordinates. Live GPS remains available, but a road route, distance, and ETA cannot be calculated.'
    : routeProgressResult.failureCategory === 'provider_off_route'
      ? 'The latest GPS fix is too far from the calculated road route for a reliable remaining distance or ETA.'
      : 'The road-routing service is temporarily unavailable. Live GPS tracking continues independently.';
  const provider = booking.provider || {};
  const providerName = provider.name || 'Your service professional';
  const verifiedPhone = canShowVerifiedProviderPhone(provider);
  const phoneDigits = verifiedPhone ? String(provider.phone).replace(/\D/g, '').slice(-10) : '';
  const serviceName = booking.serviceName || booking.serviceCategory?.replaceAll('_', ' ') || 'Home service';
  const priceText = booking.acceptedPrice?.amountPaise != null ? formatINR(booking.acceptedPrice.amountPaise / 100) : `${formatINR(booking.hourlyRate)} / hour`;
  const bookingContactActions = verifiedPhone && !isTerminal;
  const journey = getTrackingJourney({ ...booking, status: bookingStatus, arrivalConfirmedAt });
  const bookingStatusLabel = arrivalConfirmedAt && bookingStatus === 'provider_on_the_way' ? 'Professional arrived'
    : ({ accepted: 'Booking accepted', provider_on_the_way: 'Professional on the way', in_progress: 'Service in progress', completed: 'Service completed', cancelled: 'Booking cancelled', rejected: 'Request declined' })[bookingStatus] || 'Booking status';
  const gpsStatus = trackingStatus === 'stopped' ? 'Live tracking stopped' : !connected ? 'Connection interrupted' : hasFreshLocation ? 'Live GPS updating' : lastUpdatedAt ? 'Location update delayed' : 'Waiting for professional to share location';
  const etaValue = trackingStage === 'arrived' ? 'Arrived' : trackingStage === 'underway' ? '—' : routeMetricsReady ? formatRouteEta(routeProgress.durationSeconds) : hasFreshLocation && destination && visibleRouteState === 'loading' ? 'Calculating…' : 'ETA unavailable';
  const distanceValue = trackingStage === 'arrived' ? 'Arrived' : trackingStage === 'underway' ? '—' : routeMetricsReady ? formatRouteDistance(routeProgress.distanceMeters) : hasFreshLocation && destination && visibleRouteState === 'loading' ? 'Calculating…' : 'Distance unavailable';
  const etaCaption = trackingStage === 'arrived' ? 'Professional has arrived' : trackingStage === 'underway' ? 'ETA is not shown after arrival' : routeMetricsReady ? `Estimated arrival · ${formatArrivalTime(routeProgress.durationSeconds)}` : !destination ? 'Service destination coordinates unavailable' : visibleRouteState === 'loading' ? 'Using the latest GPS fix and OSRM road route' : routeUnavailableMessage;
  const distanceCaption = trackingStage === 'arrived' ? 'At the service destination' : trackingStage === 'underway' ? 'Service is in progress' : routeMetricsReady ? `Remaining road distance · ${Math.round(routeProgress.progress * 100)}% of route covered` : !destination ? 'Service destination coordinates unavailable' : visibleRouteState === 'loading' ? 'Calculating actual road distance…' : routeUnavailableMessage;
  const liveTracking = connected && hasFreshLocation && !isTerminal;

  return (
    <section className="live-tracking-panel mt-4 w-full min-w-0 overflow-hidden rounded-2xl border border-[#E6E8EC] bg-white shadow-sm" aria-label="Live provider tracking">
      <header className="tracking-header"><div className="tracking-header__copy"><p>FIXNEAR · LIVE BOOKING TRACKING</p><h3>{providerName}</h3><span>{provider.serviceCategory?.replaceAll('_', ' ') || booking.serviceCategory?.replaceAll('_', ' ') || serviceName} · {serviceName}</span></div><div className="tracking-header__states"><span className="tracking-booking-status">{bookingStatusLabel}</span>{liveTracking && <span className="tracking-live-pill" role="status"><i />LIVE</span>}</div></header>
      <section className="tracking-journey-summary" aria-label="Journey ETA and remaining distance"><article className="tracking-journey-stat tracking-journey-stat--eta"><span><Clock3 size={17} /> Estimated arrival</span><strong>{etaValue}</strong><small>{etaCaption}</small></article><article className="tracking-journey-stat tracking-journey-stat--distance"><span><Navigation size={17} /> Remaining road distance</span><strong>{distanceValue}</strong><small>{distanceCaption}</small></article><div className="tracking-journey-meta"><span className="tracking-gps-state"><i className={liveTracking ? 'is-live' : ''} />{gpsStatus}</span><span>{lastUpdatedAt ? `Last location update · ${formatIndianDate(lastUpdatedAt)}` : statusMessage}</span><span>{connected ? 'Secure connection connected' : 'Reconnecting to secure connection'}</span></div></section>
      <div className="tracking-route-summary" aria-label="Route start and destination"><div className="tracking-route-summary__point"><span className="tracking-route-summary__dot tracking-route-summary__dot--provider" /><span><small>PROFESSIONAL · CURRENT GPS</small><b>{hasFreshLocation ? 'Latest shared position' : gpsStatus}</b></span></div><span className="tracking-route-summary__connector" aria-hidden="true" /><div className="tracking-route-summary__point"><span className="tracking-route-summary__dot tracking-route-summary__dot--destination" /><span><small>SERVICE DESTINATION</small><b>{booking.customerLocation?.address || (destination ? 'Saved service address' : 'Destination coordinates unavailable')}</b></span></div></div>
      <div className="live-tracking-map-wrap">{mapAvailable ? <div ref={mapNode} className="live-tracking-map w-full bg-slate-100" aria-label="Map showing the professional, actual road route and service destination" /> : <div className="live-tracking-map-unavailable">Neither a valid service destination nor an authorized fresh provider location is available. No location or route has been estimated.</div>}{trackingStage === 'approaching' && routeState === 'unavailable' && hasFreshLocation && destination && <button type="button" className="tracking-map-retry" onClick={() => { lastRouteRequest.current = { from: null, at: 0 }; setRouteRetryKey((key) => key + 1); }}>Retry route calculation</button>}</div>
      <section className="tracking-provider-card" aria-label="Professional and contact information"><div className="tracking-provider-card__identity"><span className="tracking-provider-avatar" aria-hidden="true">{providerName.trim().charAt(0).toUpperCase()}</span><div><small>YOUR PROFESSIONAL</small><h4>{providerName}</h4><p>{provider.serviceCategory?.replaceAll('_', ' ') || booking.serviceCategory?.replaceAll('_', ' ') || serviceName}</p></div></div><div className="tracking-provider-card__booking"><span>Booking price</span><b>{priceText}</b><span>Booking · {String(booking._id || '').slice(-8)}</span></div>{bookingContactActions ? <div className="tracking-contact-actions"><a href={`tel:+91${phoneDigits}`}><Phone size={16} />Call</a><a href={`sms:+91${phoneDigits}`} aria-label={`Message ${providerName} using your messaging app`}><MessageCircle size={16} />Message</a></div> : <p className="tracking-contact-unavailable">Provider contact is available after the booking is accepted and verified.</p>}</section>
      <section className="tracking-progress" aria-label="Booking progress"><div className="tracking-progress__heading"><div><p>BOOKING PROGRESS</p><h4>Journey milestones</h4></div><span className={`tracking-progress__gps ${liveTracking ? 'is-live' : ''}`}><i />{gpsStatus}</span></div><ol className="tracking-timeline">{journey.map((step) => <li key={step.id} className={`${step.complete ? 'is-complete' : ''} ${step.current ? 'is-current' : ''}`}><span className="tracking-timeline__marker" aria-hidden="true">{step.complete ? <Check size={15} /> : <i />}</span><span className="tracking-timeline__label">{step.label}</span>{step.timestamp && Number.isFinite(new Date(step.timestamp).getTime()) && <time dateTime={new Date(step.timestamp).toISOString()}>{formatIndianDate(step.timestamp)}</time>}</li>)}</ol>{(visibleRouteState === 'unavailable' || (!destination && trackingStage === 'approaching')) && <p className="tracking-route-fallback" role="status">{routeUnavailableMessage}</p>}</section>
    </section>
  );
};
export default LiveTrackingMap;
