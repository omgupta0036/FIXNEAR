import api from '../services/api.js';
import { isValidGeoJsonCoordinates } from './serviceDiscovery.js';

const addressCache = new Map();
const addressRequests = new Map();
const placeCache = new Map();
const placeRequests = new Map();
const defaultApiRequest = (...args) => api.get(...args);

export class CurrentLocationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'CurrentLocationError';
    this.code = code;
  }
}

export const requestDeviceCoordinates = (geolocation = globalThis.navigator?.geolocation) => new Promise((resolve, reject) => {
  if (!geolocation?.getCurrentPosition) {
    reject(new CurrentLocationError('UNSUPPORTED', 'This browser does not support location access.'));
    return;
  }
  geolocation.getCurrentPosition(({ coords }) => {
    const coordinates = [Number(coords?.longitude), Number(coords?.latitude)];
    if (!isValidGeoJsonCoordinates(coordinates)) {
      reject(new CurrentLocationError('INVALID', 'The device returned an invalid location.'));
      return;
    }
    resolve(coordinates);
  }, (error) => {
    const code = error?.code === 1 ? 'PERMISSION_DENIED' : error?.code === 3 ? 'TIMEOUT' : 'UNAVAILABLE';
    const messages = {
      PERMISSION_DENIED: 'Location permission was denied. Allow access in your browser settings and try again.',
      TIMEOUT: 'The device location request timed out. Move to an area with a clearer GPS signal and try again.',
      UNAVAILABLE: 'The device location is unavailable. Check device location services and try again.'
    };
    reject(new CurrentLocationError(code, messages[code]));
  }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
});

export const reverseGeocodeCoordinates = async (coordinates, request = defaultApiRequest) => {
  if (!isValidGeoJsonCoordinates(coordinates)) return null;
  const [longitude, latitude] = coordinates;
  const key = `${latitude.toFixed(5)},${longitude.toFixed(5)}`;
  if (addressCache.has(key)) return addressCache.get(key);
  if (addressRequests.has(key)) return addressRequests.get(key);
  const pending = request('/location/reverse-geocode', {
    params: { lat: latitude, lon: longitude },
    timeout: 9000
  }).then(({ data }) => {
    const address = typeof data?.data?.address === 'string' ? data.data.address.trim() : '';
    if (!address) return null;
    addressCache.set(key, address);
    return address;
  }).catch(() => null).finally(() => addressRequests.delete(key));
  addressRequests.set(key, pending);
  return pending;
};

export const searchLocationPlaces = async (query, request = defaultApiRequest) => {
  const normalized = typeof query === 'string' ? query.trim().replace(/\s+/g, ' ') : '';
  if (normalized.length < 3) return [];
  const key = normalized.toLocaleLowerCase();
  if (placeCache.has(key)) return placeCache.get(key);
  if (placeRequests.has(key)) return placeRequests.get(key);
  const pending = request('/location/search', { params: { q: normalized }, timeout: 9000 })
    .then(({ data }) => (Array.isArray(data?.data?.results) ? data.data.results : []).filter((place) =>
      typeof place?.label === 'string' && place.label.trim() && isValidGeoJsonCoordinates(place.coordinates)
    ))
    .catch(() => null)
    .then((results) => {
      if (results) placeCache.set(key, results);
      return results;
    })
    .finally(() => placeRequests.delete(key));
  placeRequests.set(key, pending);
  return pending;
};

export const CURRENT_LOCATION_ADDRESS_FALLBACK = 'Current location detected — address unavailable';
