import { isValidGeoJsonCoordinates } from './customerTracking.js';

export const isValidTrackingPosition = (position) => Array.isArray(position) && position.length === 2 &&
  Number.isFinite(position[0]) && Number.isFinite(position[1]) &&
  Math.abs(position[0]) <= 90 && Math.abs(position[1]) <= 180;

export const chooseInitialMapCenter = (providerPosition, destination) => {
  if (isValidTrackingPosition(providerPosition)) return providerPosition;
  if (isValidTrackingPosition(destination)) return destination;
  return null;
};

export const initializeTrackingMapView = (map, providerPosition, destination, zoom = 14) => {
  const center = chooseInitialMapCenter(providerPosition, destination);
  if (!map || typeof map.setView !== 'function' || !center || !Number.isFinite(zoom) || zoom < 0) return null;
  map.setView(center, zoom);
  return center;
};

export const isTrackingMapReady = (map, mapRef, mapReady) => Boolean(
  map && mapRef?.current === map && mapReady && map._loaded === true && typeof map.getZoom === 'function' && Number.isFinite(map.getZoom())
);

export const areValidRouteLatLngs = (coordinates) => Array.isArray(coordinates) && coordinates.length >= 2 &&
  coordinates.every(isValidTrackingPosition);

export const canRenderTrackingRoute = (map, mapRef, mapReady, coordinates) =>
  isTrackingMapReady(map, mapRef, mapReady) && areValidRouteLatLngs(coordinates);

export const hasValidMapLocation = (providerPosition, destination) =>
  isValidTrackingPosition(providerPosition) || isValidGeoJsonCoordinates(destination);
