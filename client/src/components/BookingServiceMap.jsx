import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { isValidGeoJsonCoordinates } from '../utils/customerTracking';

const BookingServiceMap = ({ coordinates, address }) => {
  const node = useRef(null);
  useEffect(() => {
    if (!node.current || !isValidGeoJsonCoordinates(coordinates)) return undefined;
    const point = [coordinates[1], coordinates[0]];
    const map = L.map(node.current, { scrollWheelZoom: false }).setView(point, 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);
    L.marker(point).addTo(map).bindPopup(address || 'Service destination');
    const timer = window.setTimeout(() => map.invalidateSize(), 80);
    return () => { window.clearTimeout(timer); map.remove(); };
  }, [coordinates, address]);
  if (!isValidGeoJsonCoordinates(coordinates)) return null;
  return <div ref={node} className="mt-3 h-48 w-full rounded-xl bg-slate-100" aria-label="Map of the service location"/>;
};

export default BookingServiceMap;
