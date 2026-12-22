import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LatLng } from '../types';

interface RouteMapProps {
  waypoints: LatLng[];
  roadGeometry?: LatLng[] | null;
  userLocation?: LatLng | null;
  interactive?: boolean;
  theme?: 'dark' | 'light';
  onMapClick?: (point: LatLng) => void;
  height?: number;
  label?: string;
}

function makeBadgeIcon(text: string, bg: string, border = '#f4ece1'): L.DivIcon {
  return L.divIcon({
    className: 'rm-map-badge',
    html: `<div style="width:26px;height:26px;background:${bg};color:#fff;border:2px solid ${border};font:800 12px/22px 'Barlow Condensed',sans-serif;text-align:center;box-shadow:0 3px 10px rgba(0,0,0,0.45);">${text}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export function RouteMap({
  waypoints,
  roadGeometry = null,
  userLocation = null,
  interactive = false,
  theme = 'dark',
  onMapClick,
  height = 430,
  label = 'Interactive Arizona route map',
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);
  onClickRef.current = onMapClick;

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] =
      waypoints.length > 0 ? [waypoints[0].lat, waypoints[0].lng] : [33.95, -112.1];

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: 9,
      zoomControl: true,
      scrollWheelZoom: false,
    });

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    map.on('click', (e: L.LeafletMouseEvent) => {
      if (onClickRef.current) {
        onClickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      tileRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  // Swap tile layer cleanly when theme changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }

    // OpenStreetMap standard tiles require no API key. Dark theme applies a CSS filter.
    tileRef.current = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);
  }, [theme]);

  // Draw waypoints, course line, and user marker
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const hasRoadLine = Boolean(roadGeometry && roadGeometry.length >= 2);
    const drawPoints = hasRoadLine ? roadGeometry! : waypoints;

    if (drawPoints.length >= 2) {
      const latlngs: [number, number][] = drawPoints.map((p) => [p.lat, p.lng]);
      // Subtle dark casing beneath yellow course line for contrast
      L.polyline(latlngs, {
        color: '#0d0c0b',
        weight: 8,
        opacity: 0.75,
        lineJoin: 'round',
      }).addTo(group);

      L.polyline(latlngs, {
        color: '#e8b83a',
        weight: 4,
        opacity: 0.95,
        dashArray: !hasRoadLine && interactive ? '8 6' : undefined,
        lineJoin: 'round',
      }).addTo(group);
    }

    waypoints.forEach((pt, idx) => {
      const isStart = idx === 0;
      const isEnd = idx === waypoints.length - 1 && waypoints.length > 1;
      const text = isStart ? 'S' : isEnd ? 'E' : String(idx + 1);
      const bg = isStart ? '#3ea66b' : isEnd ? '#df3d1c' : '#2e2923';
      const border = isStart || isEnd ? '#f4ece1' : '#e8b83a';

      const marker = L.marker([pt.lat, pt.lng], {
        icon: makeBadgeIcon(text, bg, border),
      });
      marker.bindPopup(
        `<strong>${isStart ? 'Start' : isEnd ? 'Finish' : `Waypoint ${idx + 1}`}</strong><br/>${pt.lat.toFixed(4)}, ${pt.lng.toFixed(4)}`,
      );
      marker.addTo(group);
    });

    if (userLocation) {
      L.circleMarker([userLocation.lat, userLocation.lng], {
        radius: 7,
        color: '#f4ece1',
        weight: 2,
        fillColor: '#df3d1c',
        fillOpacity: 1,
      })
        .bindPopup('Your active location')
        .addTo(group);
    }

    if (drawPoints.length >= 2) {
      const bounds = L.latLngBounds(drawPoints.map((p) => [p.lat, p.lng] as [number, number]));
      map.fitBounds(bounds, { padding: [44, 44], maxZoom: 12 });
    } else if (waypoints.length === 1) {
      map.setView([waypoints[0].lat, waypoints[0].lng], 11);
    }
  }, [waypoints, roadGeometry, userLocation, interactive]);

  return (
    <div>
      <div className="map-shell" style={{ height }} aria-label={label}>
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>
      <div className="map-note">
        <span>
          {roadGeometry && roadGeometry.length >= 2
            ? 'Road geometry calculated via OSRM public driving API (OpenStreetMap data). Verify closures before riding.'
            : interactive
              ? 'Click anywhere on the map to append a waypoint. Dashed yellow line shows straight-line segment preview.'
              : 'Yellow corridor connects illustrative stage waypoints. Verify live roads before departing.'}
        </span>
        <span className="tabular">{waypoints.length} waypoint{waypoints.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  );
}
