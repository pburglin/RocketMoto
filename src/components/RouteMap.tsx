import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Maximize2, Minimize2 } from 'lucide-react';
import {
  bindDisposableListeners,
  pickMarkerPoint,
  type NearbyRouteOverlay,
} from '../lib/routeProximity';
import type { LatLng } from '../types';

interface RouteMapProps {
  waypoints: LatLng[];
  roadGeometry?: LatLng[] | null;
  userLocation?: LatLng | null;
  nearbyRoutes?: NearbyRouteOverlay[];
  onSelectNearbyRoute?: (routeId: string) => void;
  interactive?: boolean;
  theme?: 'dark' | 'light';
  onMapClick?: (point: LatLng) => void;
  height?: number;
  label?: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function makeBadgeIcon(text: string, bg: string, border = '#f4ece1'): L.DivIcon {
  return L.divIcon({
    className: 'rm-map-badge',
    html: `<div style="width:26px;height:26px;background:${bg};color:#fff;border:2px solid ${border};font:800 12px/22px 'Barlow Condensed',sans-serif;text-align:center;box-shadow:0 3px 10px rgba(0,0,0,0.45);">${text}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

function makeNearbyBadgeIcon(rank: number, color: string, label: string): L.DivIcon {
  const safeLabel = escapeHtml(label);
  return L.divIcon({
    className: 'rm-map-nearby-badge',
    html: `<span class="rm-nearby-pin" style="background:${color};" role="button" tabindex="0" aria-label="${safeLabel}">${rank}</span>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
  });
}

const EMPTY_NEARBY_ROUTES: NearbyRouteOverlay[] = [];

export function RouteMap({
  waypoints,
  roadGeometry = null,
  userLocation = null,
  nearbyRoutes = EMPTY_NEARBY_ROUTES,
  onSelectNearbyRoute,
  interactive = false,
  theme = 'dark',
  onMapClick,
  height = 430,
  label = 'Interactive Arizona route map',
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const nearbyLayerGroupRef = useRef<L.LayerGroup | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onClickRef = useRef(onMapClick);
  onClickRef.current = onMapClick;
  const onSelectNearbyRef = useRef(onSelectNearbyRoute);
  onSelectNearbyRef.current = onSelectNearbyRoute;
  const [showNearbyOverview, setShowNearbyOverview] = useState(false);

  const waypointsKey = waypoints.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');

  const primaryEndpointsRef = useRef<LatLng[]>([]);
  primaryEndpointsRef.current =
    waypoints.length === 0
      ? []
      : waypoints.length === 1
        ? [waypoints[0]]
        : [waypoints[0], waypoints[waypoints.length - 1]];

  const nearbyKey = nearbyRoutes
    .map((nr) => `${nr.id}:${nr.rank}:${nr.points.length}`)
    .join('|');

  useEffect(() => {
    setShowNearbyOverview(false);
  }, [waypointsKey]);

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
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
    });

    // Nearby layer group added FIRST so the primary route always renders above it.
    const nearbyGroup = L.layerGroup().addTo(map);
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    nearbyLayerGroupRef.current = nearbyGroup;
    layerGroupRef.current = group;

    const mapClickHandler = (e: L.LeafletMouseEvent) => {
      if (onClickRef.current) {
        onClickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    };
    map.on('click', mapClickHandler);

    return () => {
      mapRef.current = null;
      tileRef.current = null;
      nearbyLayerGroupRef.current = null;
      layerGroupRef.current = null;
      map.off('click', mapClickHandler);
      try {
        map.stop();
      } catch {
        // Ignore if map panes are already tearing down.
      }
      try {
        nearbyGroup.clearLayers();
        group.clearLayers();
        map.remove();
      } catch {
        // Ignore late Leaflet pane errors during rapid unmount/navigation.
      }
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

  // Draw nearby route overlays underneath the primary route
  useEffect(() => {
    const map = mapRef.current;
    const nearbyGroup = nearbyLayerGroupRef.current;
    if (!map || !nearbyGroup) return;

    nearbyGroup.clearLayers();
    if (nearbyRoutes.length === 0) return;

    const cleanups: Array<() => void> = [];

    for (const nr of nearbyRoutes) {
      const tooltipHtml = `<strong>#${nr.rank} ${escapeHtml(nr.title)}</strong>${
        nr.isApproximate ? '<br/><span>Approximate waypoint line</span>' : ''
      }`;
      const accessibleLabel = `Open nearby route ${nr.rank}: ${nr.title}${
        nr.isApproximate ? ' (approximate waypoint line)' : ''
      }`;

      const handleSelect = (event?: L.LeafletMouseEvent) => {
        if (event) {
          L.DomEvent.stopPropagation(event);
        }
        onSelectNearbyRef.current?.(nr.id);
      };

      if (nr.points.length >= 2) {
        const latlngs: [number, number][] = nr.points.map((p) => [p.lat, p.lng]);
        const casing = L.polyline(latlngs, {
          color: theme === 'dark' ? '#0d0c0b' : '#ffffff',
          weight: 6,
          opacity: 0.65,
          lineJoin: 'round',
          interactive: true,
        }).addTo(nearbyGroup);

        const line = L.polyline(latlngs, {
          color: nr.color,
          weight: 3.5,
          opacity: 0.9,
          dashArray: nr.isApproximate ? '6 5' : undefined,
          lineJoin: 'round',
          interactive: true,
        }).addTo(nearbyGroup);

        line.bindTooltip(tooltipHtml, { sticky: true, direction: 'top' });

        const binding = bindDisposableListeners([
          {
            on: (ev, fn) => casing.on(ev, fn as L.LeafletEventHandlerFn),
            off: (ev, fn) => casing.off(ev, fn as L.LeafletEventHandlerFn),
            event: 'click',
            handler: (e) => handleSelect(e as L.LeafletMouseEvent),
          },
          {
            on: (ev, fn) => line.on(ev, fn as L.LeafletEventHandlerFn),
            off: (ev, fn) => line.off(ev, fn as L.LeafletEventHandlerFn),
            event: 'click',
            handler: (e) => handleSelect(e as L.LeafletMouseEvent),
          },
        ]);
        cleanups.push(binding.dispose);
      }

      const markerPt = pickMarkerPoint(nr.points, primaryEndpointsRef.current);
      if (markerPt) {
        const marker = L.marker([markerPt.lat, markerPt.lng], {
          icon: makeNearbyBadgeIcon(nr.rank, nr.color, accessibleLabel),
          title: `${nr.rank}. ${nr.title}`,
          alt: accessibleLabel,
          keyboard: false,
          zIndexOffset: 100 + nr.rank,
        }).addTo(nearbyGroup);

        marker.bindTooltip(tooltipHtml, { direction: 'top', offset: [0, -10] });

        const markerClickBinding = bindDisposableListeners([
          {
            on: (ev, fn) => marker.on(ev, fn as L.LeafletEventHandlerFn),
            off: (ev, fn) => marker.off(ev, fn as L.LeafletEventHandlerFn),
            event: 'click',
            handler: (e) => handleSelect(e as L.LeafletMouseEvent),
          },
        ]);
        cleanups.push(markerClickBinding.dispose);

        const el = marker.getElement();
        const pinEl = el?.querySelector('.rm-nearby-pin') as HTMLElement | null;
        if (pinEl) {
          const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              onSelectNearbyRef.current?.(nr.id);
            }
          };
          const onFocus = () => marker.openTooltip();
          const onBlur = () => marker.closeTooltip();
          pinEl.addEventListener('keydown', onKeyDown);
          pinEl.addEventListener('focus', onFocus);
          pinEl.addEventListener('blur', onBlur);
          cleanups.push(() => {
            pinEl.removeEventListener('keydown', onKeyDown);
            pinEl.removeEventListener('focus', onFocus);
            pinEl.removeEventListener('blur', onBlur);
          });
        }
      }
    }

    // Ensure primary line stays visually above nearby overlays
    layerGroupRef.current?.eachLayer((layer) => {
      if ('bringToFront' in layer && typeof (layer as L.Polyline).bringToFront === 'function') {
        (layer as L.Polyline).bringToFront();
      }
    });

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
      nearbyGroup.clearLayers();
    };
  }, [nearbyRoutes, theme]);

  // Draw primary waypoints, course line, and user marker (always on top of nearby routes)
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
        opacity: 0.78,
        lineJoin: 'round',
      })
        .addTo(group)
        .bringToFront();

      L.polyline(latlngs, {
        color: '#e8b83a',
        weight: 4.5,
        opacity: 0.98,
        dashArray: !hasRoadLine && interactive ? '8 6' : undefined,
        lineJoin: 'round',
      })
        .addTo(group)
        .bringToFront();
    }

    waypoints.forEach((pt, idx) => {
      const isStart = idx === 0;
      const isEnd = idx === waypoints.length - 1 && waypoints.length > 1;
      const text = isStart ? 'S' : isEnd ? 'E' : String(idx + 1);
      const bg = isStart ? '#3ea66b' : isEnd ? '#df3d1c' : '#2e2923';
      const border = isStart || isEnd ? '#f4ece1' : '#e8b83a';

      const marker = L.marker([pt.lat, pt.lng], {
        icon: makeBadgeIcon(text, bg, border),
        zIndexOffset: 500,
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
        .addTo(group)
        .bringToFront();
    }
  }, [waypoints, roadGeometry, userLocation, interactive]);

  // Fit bounds: preserve primary zoom by default; expand to include nearby when toggled.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const hasRoadLine = Boolean(roadGeometry && roadGeometry.length >= 2);
    const drawPoints = hasRoadLine ? roadGeometry! : waypoints;
    const targetPoints: LatLng[] = [...drawPoints];

    if (showNearbyOverview && nearbyRoutes.length > 0) {
      for (const nr of nearbyRoutes) {
        targetPoints.push(...nr.points);
      }
    }

    if (targetPoints.length >= 2) {
      const bounds = L.latLngBounds(targetPoints.map((p) => [p.lat, p.lng] as [number, number]));
      try {
        map.fitBounds(bounds, {
          animate: false,
          padding: [44, 44],
          maxZoom: showNearbyOverview ? 11 : 12,
        });
      } catch {
        // Guard against unmount races during rapid route navigation.
      }
    } else if (targetPoints.length === 1) {
      try {
        map.setView([targetPoints[0].lat, targetPoints[0].lng], 11, { animate: false });
      } catch {
        // Guard against unmount races during rapid route navigation.
      }
    }
  }, [waypoints, roadGeometry, nearbyKey, showNearbyOverview]);

  const hasApproxNearby = nearbyRoutes.some((nr) => nr.isApproximate);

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
              : 'Yellow corridor connects illustrative route waypoints. Verify live roads before departing.'}
          {nearbyRoutes.length > 0 && hasApproxNearby && (
            <> Numbered dashed lines show approximate waypoint corridors for nearby routes.</>
          )}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
          {nearbyRoutes.length > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm map-overview-btn"
              onClick={() => setShowNearbyOverview((v) => !v)}
              aria-pressed={showNearbyOverview}
            >
              {showNearbyOverview ? <Minimize2 size={13} aria-hidden="true" /> : <Maximize2 size={13} aria-hidden="true" />}
              <span>{showNearbyOverview ? 'Focus route' : 'Show nearby routes'}</span>
            </button>
          )}
          <span className="tabular">{waypoints.length} waypoint{waypoints.length === 1 ? '' : 's'}</span>
        </div>
      </div>
    </div>
  );
}
