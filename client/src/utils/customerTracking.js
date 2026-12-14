export const isValidGeoJsonCoordinates = (coordinates) => Array.isArray(coordinates) &&
  coordinates.length === 2 &&
  typeof coordinates[0] === 'number' && Number.isFinite(coordinates[0]) && coordinates[0] >= -180 && coordinates[0] <= 180 &&
  typeof coordinates[1] === 'number' && Number.isFinite(coordinates[1]) && coordinates[1] >= -90 && coordinates[1] <= 90;

export const getTrackingPositionForEvent = (event, bookingId) => {
  if (String(event?.bookingId) !== String(bookingId) || !isValidGeoJsonCoordinates(event?.coordinates)) return null;
  return [event.coordinates[1], event.coordinates[0]];
};

export const isFreshTrackingTimestamp = (updatedAt, now = Date.now(), maxAgeMs = 120000) => {
  const timestamp = new Date(updatedAt).getTime();
  const ageMs = now - timestamp;
  return Number.isFinite(timestamp) && ageMs >= 0 && ageMs <= maxAgeMs;
};

export const isPermittedTrackingBooking = (booking) => Boolean(
  booking &&
  ['accepted', 'provider_on_the_way', 'in_progress'].includes(booking.status) &&
  booking.trackingStatus === 'active' &&
  booking.providerConsent === true
);

export const getPermittedLatestLocation = (booking, now = Date.now()) => {
  if (!isPermittedTrackingBooking(booking)) return null;
  const coordinates = booking.latestProviderLocation?.coordinates;
  const updatedAt = booking.latestProviderLocation?.updatedAt;
  if (!isValidGeoJsonCoordinates(coordinates) || !updatedAt) return null;
  if (!isFreshTrackingTimestamp(updatedAt, now)) return null;
  return { position: [coordinates[1], coordinates[0]], updatedAt };
};

export const getCustomerTrackingMessage = (booking, { connected, hasLocation }) => {
  if (['completed', 'cancelled', 'rejected'].includes(booking?.status)) {
    const status = booking.status === 'completed' ? 'completed' : booking.status === 'cancelled' ? 'cancelled' : 'rejected';
    return `Tracking ended because this booking was ${status}.`;
  }
  if (booking?.trackingStatus === 'stopped') return 'The provider stopped sharing their location.';
  if (booking?.providerConsent !== true || booking?.trackingStatus === 'not_started' || booking?.trackingStatus === 'awaiting_consent') {
    return 'Waiting for the provider’s location.';
  }
  if (!isPermittedTrackingBooking(booking)) return 'Location sharing is unavailable for this booking.';
  if (!connected) return 'Reconnecting to location updates. The latest permitted location will load when connected.';
  if (!hasLocation) return 'Location temporarily unavailable. Waiting for a fresh GPS update.';
  return 'The provider is sharing their location.';
};

export const subscribeToCustomerTracking = ({ socket, bookingId, onLocation, onStatus, onReconnect, join, leave }) => {
  if (!socket || !bookingId) return () => {};
  const matchesBooking = (event) => String(event?.bookingId) === String(bookingId);
  const handleLocation = (event) => { if (matchesBooking(event)) onLocation(event); };
  const handleStatus = (event) => { if (matchesBooking(event)) onStatus(event); };
  const handleConnect = () => {
    join(bookingId);
    onReconnect();
  };

  socket.on('tracking:location:update', handleLocation);
  socket.on('tracking_status_updated', handleStatus);
  socket.on('connect', handleConnect);
  if (socket.connected) handleConnect();

  return () => {
    socket.off('tracking:location:update', handleLocation);
    socket.off('tracking_status_updated', handleStatus);
    socket.off('connect', handleConnect);
    leave(bookingId);
  };
};
