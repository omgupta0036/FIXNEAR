export const getLocationErrorMessage = (error) => {
  if (error?.code === 1) return 'Location permission was denied. Allow location access in your browser settings to share your position.';
  if (error?.code === 2) return 'Your current location is unavailable. Check that device location services are enabled and try again.';
  if (error?.code === 3) return 'Getting a GPS fix took too long. Try again when you have a clearer signal.';
  return 'Could not access your location. Check browser location settings and try again.';
};
