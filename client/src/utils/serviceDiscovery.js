export const SERVICE_DISCOVERY_RADII_KM = [5, 10, 15, 20];

export const isValidGeoJsonCoordinates = (coordinates) =>
  Array.isArray(coordinates) && coordinates.length === 2 &&
  Number.isFinite(coordinates[0]) && Number.isFinite(coordinates[1]) &&
  coordinates[0] >= -180 && coordinates[0] <= 180 &&
  coordinates[1] >= -90 && coordinates[1] <= 90;

export const buildNearbyProviderParams = ({ coordinates, category, radiusKm = 10, sortBy = 'distance', maxServicePrice, availableOnly = true }) => {
  if (!isValidGeoJsonCoordinates(coordinates)) return null;
  const radius = SERVICE_DISCOVERY_RADII_KM.includes(Number(radiusKm)) ? Number(radiusKm) : 10;
  const params = {
    lng: coordinates[0],
    lat: coordinates[1],
    maxDistance: radius * 1000,
    category,
    sortBy,
    page: 1,
    limit: 50
  };
  if (maxServicePrice !== '' && Number.isFinite(Number(maxServicePrice)) && Number(maxServicePrice) >= 0) {
    params.maxServicePrice = Number(maxServicePrice);
  }
  if (!availableOnly) params.includeUnavailable = 'true';
  return params;
};

export const formatProviderDistance = (distanceKm) => {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm < 0) return null;
  return distanceKm < 1
    ? `${Math.round(distanceKm * 1000)} m`
    : `${distanceKm.toFixed(1)} km`;
};
