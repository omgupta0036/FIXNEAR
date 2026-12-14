import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { formatINR } from '../utils/formatters';

// Category color mappings
const categoryColors = {
  plumber: '#2563eb', // blue
  electrician: '#d97706', // amber
  carpenter: '#ea580c', // orange
  painter: '#059669', // emerald
  cleaning: '#9333ea', // purple
  appliance_repair: '#e11d48', // rose
  ac_repair: '#0891b2', // cyan
  pest_control: '#65a30d',
  other: '#475569' // slate
};

const ProviderMap = ({
  customerLocation,
  radiusKm = 10,
  providers = [],
  selectedProvider = null,
  onSelectProvider,
  onBookProvider
}) => {
  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const markersLayerRef = useRef(null);
  const circleRef = useRef(null);
  const customerMarkerRef = useRef(null);

  // Initialize map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const lat = customerLocation?.latitude ?? 20.5937;
    const lng = customerLocation?.longitude ?? 78.9629;

    const map = L.map(mapContainerRef.current, {
      center: [lat, lng],
      zoom: 13,
      zoomControl: true,
      scrollWheelZoom: true
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    }).addTo(map);

    const markersLayer = L.layerGroup().addTo(map);
    markersLayerRef.current = markersLayer;
    mapInstanceRef.current = map;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
    };
  }, []);

  // Update Customer Marker & Search Radius Circle
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !Number.isFinite(customerLocation?.latitude) || !Number.isFinite(customerLocation?.longitude)) return;

    const lat = customerLocation.latitude;
    const lng = customerLocation.longitude;

    // Customer Marker Custom Icon (Uber-style blue pulsing dot)
    const customerIcon = L.divIcon({
      className: 'custom-customer-marker',
      html: `
        <div style="position: relative; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center;">
          <div style="position: absolute; width: 40px; height: 40px; border-radius: 9999px; background: rgba(38, 155, 22, 0.35); animation: ping 1.5s cubic-bezier(0, 0, 0.2, 1) infinite;"></div>
          <div style="position: relative; width: 34px; height: 34px; border-radius: 9999px; background: #269B16; border: 3px solid #ffffff; box-shadow: 0 10px 15px -3px rgba(38, 155, 22, 0.4); display: flex; align-items: center; justify-content: center; color: white;">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
          </div>
        </div>
      `,
      iconSize: [44, 44],
      iconAnchor: [22, 22]
    });

    if (customerMarkerRef.current) {
      customerMarkerRef.current.setLatLng([lat, lng]);
    } else {
      customerMarkerRef.current = L.marker([lat, lng], {
        icon: customerIcon,
        zIndexOffset: 1000
      })
        .addTo(map)
        .bindPopup(
          `<div style="padding: 10px 14px; font-family: inherit;">
            <strong style="color: #269B16; font-size: 13px; display: block; margin-bottom: 2px;">Your Service Pin</strong>
            <span style="font-size: 11px; color: #64748B;">${customerLocation.address || 'Selected Center'}</span>
          </div>`
        );
    }

    // Radius Circle
    const radiusMeters = radiusKm * 1000;
    if (circleRef.current) {
      circleRef.current.setLatLng([lat, lng]);
      circleRef.current.setRadius(radiusMeters);
    } else {
      circleRef.current = L.circle([lat, lng], {
        radius: radiusMeters,
        color: '#269B16',
        fillColor: '#269B16',
        fillOpacity: 0.06,
        weight: 1.5,
        dashArray: '6, 6'
      }).addTo(map);
    }

    // Auto-fit map to customer center
    map.panTo([lat, lng], { animate: true, duration: 0.6 });
  }, [customerLocation, radiusKm]);

  // Update Provider Markers
  useEffect(() => {
    const map = mapInstanceRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();

    providers.forEach((provider) => {
      const coords = provider.location?.coordinates;
      if (!coords || coords.length < 2) return;

      const pLng = coords[0];
      const pLat = coords[1];
      const isSelected = selectedProvider && selectedProvider._id === provider._id;
      const catColor = categoryColors[provider.serviceCategory] || categoryColors.other;

      const providerIcon = L.divIcon({
        className: `custom-provider-marker ${isSelected ? 'is-active' : ''}`,
        html: `
          <div style="position: relative; width: 38px; height: 38px; display: flex; align-items: center; justify-content: center;">
            <div style="width: 32px; height: 32px; border-radius: 9999px; background: ${catColor}; border: 2.5px solid #ffffff; box-shadow: 0 4px 6px -1px rgba(0,0,0,0.15); display: flex; align-items: center; justify-content: center; color: white; font-weight: 800; font-size: 12px; ${
              isSelected ? 'transform: scale(1.2); border-color: #172033; box-shadow: 0 10px 15px -3px rgba(0,0,0,0.3);' : ''
            }">
              ${provider.name ? provider.name.charAt(0).toUpperCase() : 'P'}
            </div>
            ${
              provider.isAvailable
                ? '<span style="position: absolute; top: 2px; right: 2px; width: 10px; height: 10px; border-radius: 9999px; background: #10B981; border: 2px solid #ffffff;"></span>'
                : ''
            }
          </div>
        `,
        iconSize: [38, 38],
        iconAnchor: [19, 19]
      });

      const marker = L.marker([pLat, pLng], { icon: providerIcon }).addTo(markersLayer);

      const formattedRate = formatINR(provider.hourlyRate);

      const popupHtml = `
        <div style="padding: 12px 14px; min-width: 210px; font-family: inherit;">
          <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 4px;">
            <span style="font-size: 10px; font-weight: 800; text-transform: uppercase; color: ${catColor}; background: #f8fafc; padding: 2px 6px; border-radius: 9999px; border: 1px solid #e2e8f0;">
              ${provider.serviceCategory?.replace('_', ' ')}
            </span>
            <span style="font-size: 11px; font-weight: 700; color: #475569;">${provider.isAvailable === true ? 'Accepting requests' : 'Not accepting requests'}</span>
          </div>
          <h4 style="margin: 0 0 2px 0; font-size: 13px; font-weight: 800; color: #172033;">${provider.name}</h4>
          <p style="margin: 0 0 8px 0; font-size: 11px; color: #64748B;">${provider.location?.address || 'Service Area'}</p>
          <div style="display: flex; align-items: center; justify-content: space-between; border-top: 1px solid #e2e8f0; padding-top: 8px;">
            <span style="font-size: 12px; font-weight: 800; color: #172033;">${formattedRate}/hr</span>
            <span style="font-size: 11px; font-weight: 700; color: #0754A5;">${provider.distanceKm !== undefined ? `${provider.distanceKm} km away` : 'Nearby'}</span>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);

      marker.on('click', () => {
        if (onSelectProvider) onSelectProvider(provider);
      });

      if (isSelected) {
        marker.openPopup();
      }
    });
  }, [providers, selectedProvider, onSelectProvider]);

  // Center selected provider smoothly
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !selectedProvider) return;

    const coords = selectedProvider.location?.coordinates;
    if (coords && coords.length >= 2) {
      map.setView([coords[1], coords[0]], 14, { animate: true, duration: 0.8 });
    }
  }, [selectedProvider]);

  return (
    <div className="relative w-full h-full min-h-[420px] rounded-2xl overflow-hidden shadow-xs border border-[#E7EAF2]">
      <div ref={mapContainerRef} className="w-full h-full" />

      {/* Floating Map Legend Overlay */}
      <div className="absolute bottom-3 left-3 z-[400] bg-white/95 backdrop-blur-xs px-3 py-2 rounded-xl border border-[#E7EAF2] shadow-md text-[11px] flex items-center gap-3">
        <span className="flex items-center gap-1.5 font-semibold text-[#172033]">
          <span className="w-2.5 h-2.5 rounded-full bg-brand-green-dark"></span>
          You
        </span>
        <span className="flex items-center gap-1.5 font-semibold text-[#172033]">
          <span className="w-2.5 h-2.5 rounded-full bg-[#10B981]"></span>
          Available Pro
        </span>
        <span className="text-slate-400">|</span>
        <span className="text-slate-500 font-medium">{providers.length} pros in range</span>
      </div>
    </div>
  );
};

export default ProviderMap;
