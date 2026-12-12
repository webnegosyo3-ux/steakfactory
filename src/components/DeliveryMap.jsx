import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png';
import markerIcon from 'leaflet/dist/images/marker-icon.png';
import markerShadow from 'leaflet/dist/images/marker-shadow.png';

// Leaflet's default marker images don't resolve under a bundler unless re-mapped.
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
    iconRetinaUrl: markerIcon2x,
    iconUrl: markerIcon,
    shadowUrl: markerShadow,
});

const FALLBACK = { lat: 13.7565, lng: 121.0583 };

/* Small OpenStreetMap view with an optional draggable pin. */
export default function DeliveryMap({ lat, lng, onChange, interactive = true, height = 260 }) {
    const containerRef = useRef(null);
    const mapRef = useRef(null);
    const markerRef = useRef(null);

    useEffect(() => {
        if (!containerRef.current || mapRef.current) return;
        const start = {
            lat: Number.isFinite(lat) ? lat : FALLBACK.lat,
            lng: Number.isFinite(lng) ? lng : FALLBACK.lng,
        };
        const map = L.map(containerRef.current, { scrollWheelZoom: false }).setView([start.lat, start.lng], 13);
        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            attribution: '&copy; OpenStreetMap contributors',
            maxZoom: 19,
        }).addTo(map);
        const marker = L.marker([start.lat, start.lng], { draggable: interactive }).addTo(map);

        if (interactive && onChange) {
            marker.on('dragend', () => {
                const p = marker.getLatLng();
                onChange({ lat: p.lat, lng: p.lng });
            });
            map.on('click', (e) => {
                marker.setLatLng(e.latlng);
                onChange({ lat: e.latlng.lat, lng: e.latlng.lng });
            });
        }

        mapRef.current = map;
        markerRef.current = marker;
        return () => {
            map.remove();
            mapRef.current = null;
            markerRef.current = null;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Follow external coordinate changes (e.g. after geocoding an address).
    useEffect(() => {
        if (!mapRef.current || !markerRef.current) return;
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
        markerRef.current.setLatLng([lat, lng]);
        mapRef.current.setView([lat, lng]);
    }, [lat, lng]);

    return <div ref={containerRef} style={{ height, width: '100%', borderRadius: 12, overflow: 'hidden' }} />;
}
