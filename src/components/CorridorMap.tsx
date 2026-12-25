import { useCallback, useEffect, useId, useMemo, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Check,
  Coffee,
  Crosshair,
  ExternalLink,
  Fuel,
  Minus,
  Mountain,
  Plus,
  Wrench,
  X,
} from 'lucide-react';
import { formatCoord, formatDistance, formatDuration, haversineKm } from '../lib/geo';
import { STOP_LAYER_META, type RouteStop, type StopLayer } from '../lib/stopsWeather';
import type { DistanceUnit, LatLng } from '../types';
import '../styles/corridorMap.css';

export interface CorridorMapProps {
  track: LatLng[];
  stops: RouteStop[];
  layers: StopLayer[];
  unit: DistanceUnit;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  recommendedIds: string[];
  itineraryIds: string[];
  itineraryOnly?: boolean;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  loading: boolean;
  unavailable: boolean;
}

const LAYER_ORDER: StopLayer[] = ['fuel', 'rest', 'services', 'viewpoints'];

const LAYER_FALLBACK_QUERY: Record<StopLayer, string> = {
  fuel: 'gas station',
  rest: 'rest area',
  services: 'motorcycle shop cafe',
  viewpoints: 'scenic viewpoint',
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function isValidPoint(point: { lat: number; lng: number } | null | undefined): point is LatLng {
  return Boolean(
    point &&
      typeof point.lat === 'number' &&
      typeof point.lng === 'number' &&
      Number.isFinite(point.lat) &&
      Number.isFinite(point.lng) &&
      Math.abs(point.lat) <= 90 &&
      Math.abs(point.lng) <= 180,
  );
}

function getDisplayStopName(stop: RouteStop): string {
  const raw = typeof stop.name === 'string' ? stop.name.trim() : '';
  const layerLabel = STOP_LAYER_META[stop.layer].label;
  if (!raw || raw.toLowerCase() === layerLabel.toLowerCase() || raw.toLowerCase() === 'unnamed') {
    return `Unnamed ${layerLabel} (${formatCoord({ lat: stop.lat, lng: stop.lng })})`;
  }
  return raw;
}

function buildExactStopMapsUrl(stop: RouteStop): string {
  return `https://www.google.com/maps/search/?api=1&query=${stop.lat.toFixed(6)},${stop.lng.toFixed(6)}`;
}

function getTrackMidpoint(track: readonly LatLng[]): LatLng | null {
  if (track.length === 0) return null;
  return track[Math.floor(track.length / 2)];
}

function buildCategoryFallbackUrl(layer: StopLayer, track: readonly LatLng[]): string {
  const query = encodeURIComponent(LAYER_FALLBACK_QUERY[layer]);
  const mid = getTrackMidpoint(track);
  if (!mid) return `https://www.google.com/maps/search/${query}/`;
  return `https://www.google.com/maps/search/${query}/@${mid.lat.toFixed(4)},${mid.lng.toFixed(4)},11z`;
}

function createLayerSvgNode(layer: StopLayer): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '14');
  svg.setAttribute('height', '14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.3');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');

  const appendPath = (d: string) => {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  };

  if (layer === 'fuel') {
    appendPath('M4 20V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v15');
    appendPath('M3 20h12');
    appendPath('M14 9h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V8l-2.5-2.5');
    appendPath('M7 7h4');
  } else if (layer === 'rest') {
    appendPath('M4 10h12v4a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-4Z');
    appendPath('M16 11h2a2.5 2.5 0 0 1 0 5h-2');
    appendPath('M6 4v3');
    appendPath('M10 4v3');
  } else if (layer === 'services') {
    appendPath('M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z');
  } else {
    appendPath('m3 19 6-10 4 6 3-4 5 8H3Z');
  }

  return svg;
}

function buildTrackBadgeElement(text: 'S' | 'E', kind: 'start' | 'end', label: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = `rm-corridor-track-pin rm-corridor-track-pin--${kind}`;
  el.textContent = text;
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  return el;
}

function wrapLongitude(degrees: number): number {
  return degrees > 180 ? degrees - 360 : degrees < -180 ? degrees + 360 : degrees;
}

function interpolateSegment(a: LatLng, b: LatLng, fraction: number): LatLng {
  if (fraction <= 0) return a;
  if (fraction >= 1) return b;
  return {
    lat: a.lat + (b.lat - a.lat) * fraction,
    lng: wrapLongitude(a.lng + wrapLongitude(b.lng - a.lng) * fraction),
  };
}

// Local tangent-plane projection matching stopsWeather.ts (antimeridian-safe).
function closestSegmentFraction(stop: LatLng, a: LatLng, b: LatLng): number {
  const delta = wrapLongitude(b.lng - a.lng);
  const middle = wrapLongitude(a.lng + delta / 2);
  const scale = Math.cos(((a.lat + b.lat) * Math.PI) / 360);
  const dx = delta * scale;
  const dy = b.lat - a.lat;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return 0;
  const x = (wrapLongitude(stop.lng - middle) + delta / 2) * scale;
  const y = stop.lat - a.lat;
  return Math.max(0, Math.min(1, (x * dx + y * dy) / lengthSquared));
}

function findNearestTrackPoint(
  stop: LatLng,
  track: readonly LatLng[],
): { point: LatLng; distanceKm: number } | null {
  if (track.length === 0) return null;
  let bestPoint = track[0];
  let bestDistKm = haversineKm(stop, track[0]);
  for (let i = 1; i < track.length; i += 1) {
    const a = track[i - 1];
    const b = track[i];
    const fraction = closestSegmentFraction(stop, a, b);
    const candidate = interpolateSegment(a, b, fraction);
    const dist = haversineKm(stop, candidate);
    if (dist < bestDistKm) {
      bestDistKm = dist;
      bestPoint = candidate;
    }
  }
  return { point: bestPoint, distanceKm: bestDistKm };
}

function buildStopMarkerElement(params: {
  layer: StopLayer;
  label: string;
  itineraryOrder: number | null;
  isRecommended: boolean;
  isSelected: boolean;
}): HTMLButtonElement {
  const { layer, label, itineraryOrder, isRecommended, isSelected } = params;
  const el = document.createElement('button');
  el.type = 'button';
  el.className = [
    'rm-corridor-pin',
    `rm-corridor-pin--${layer}`,
    isRecommended ? 'rm-corridor-pin--recommended' : '',
    itineraryOrder !== null ? 'rm-corridor-pin--itinerary' : '',
    isSelected ? 'rm-corridor-pin--selected' : '',
  ]
    .filter(Boolean)
    .join(' ');
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-pressed', isSelected ? 'true' : 'false');

  if (itineraryOrder !== null) {
    const num = document.createElement('span');
    num.className = 'rm-corridor-pin-num';
    num.textContent = String(itineraryOrder);
    el.appendChild(num);
  } else {
    el.appendChild(createLayerSvgNode(layer));
  }
  return el;
}

function buildTooltipNode(title: string, subtitle: string): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.className = 'rm-corridor-tooltip';

  const titleEl = document.createElement('span');
  titleEl.className = 'rm-corridor-tooltip-title';
  titleEl.textContent = title;

  const subEl = document.createElement('span');
  subEl.className = 'rm-corridor-tooltip-sub';
  subEl.textContent = subtitle;

  wrap.appendChild(titleEl);
  wrap.appendChild(subEl);
  return wrap;
}

function LayerIcon({ layer, size = 13 }: { layer: StopLayer; size?: number }) {
  if (layer === 'fuel') return <Fuel size={size} aria-hidden="true" />;
  if (layer === 'rest') return <Coffee size={size} aria-hidden="true" />;
  if (layer === 'services') return <Wrench size={size} aria-hidden="true" />;
  return <Mountain size={size} aria-hidden="true" />;
}

function getLocationClusterKey(stop: RouteStop): string {
  // ~55 m latitude grid so overlapping/co-located pins share a cluster key.
  return `${Math.round(stop.lat * 2000)},${Math.round(stop.lng * 2000)}`;
}

interface OverlapCluster {
  key: string;
  label: string;
  stops: RouteStop[];
}

export function CorridorMap({
  track,
  stops,
  layers,
  unit,
  selectedId,
  onSelect,
  recommendedIds,
  itineraryIds,
  itineraryOnly = false,
  onAdd,
  onRemove,
  loading,
  unavailable,
}: CorridorMapProps) {
  const overlapSelectId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeGroupRef = useRef<L.LayerGroup | null>(null);
  const connectorsGroupRef = useRef<L.LayerGroup | null>(null);
  const stopsGroupRef = useRef<L.LayerGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const lastFittedKeyRef = useRef<string>('');
  const lastPannedIdRef = useRef<string | null>(null);

  const validTrack = useMemo(() => track.filter(isValidPoint), [track]);

  const enabledLayers = useMemo(() => {
    const activeSet = new Set(layers);
    return LAYER_ORDER.filter((layer) => activeSet.has(layer));
  }, [layers]);

  // Deduplicated visit order matching the parent itinerary list.
  const itineraryOrderMap = useMemo(() => {
    const order = new Map<string, number>();
    let position = 1;
    for (const id of itineraryIds) {
      if (order.has(id)) continue;
      order.set(id, position);
      position += 1;
    }
    return order;
  }, [itineraryIds]);

  const visibleStops = useMemo(() => {
    const activeSet = new Set(enabledLayers);
    return stops.filter(stop => activeSet.has(stop.layer) && isValidPoint(stop) &&
      (!itineraryOnly || itineraryOrderMap.has(stop.id)));
  }, [stops, enabledLayers, itineraryOnly, itineraryOrderMap]);

  const visibleItineraryStops = useMemo(() => {
    const list: Array<{ stop: RouteStop; order: number }> = [];
    for (const stop of visibleStops) {
      const order = itineraryOrderMap.get(stop.id);
      if (order !== undefined) {
        list.push({ stop, order });
      }
    }
    list.sort((a, b) => a.order - b.order);
    return list;
  }, [visibleStops, itineraryOrderMap]);

  const itineraryConnectors = useMemo(() => {
    if (validTrack.length === 0 || visibleItineraryStops.length === 0) return [];
    const results: Array<{
      stop: RouteStop;
      order: number;
      nearestPoint: LatLng;
      offsetKm: number;
    }> = [];
    for (const { stop, order } of visibleItineraryStops) {
      const nearest = findNearestTrackPoint({ lat: stop.lat, lng: stop.lng }, validTrack);
      if (!nearest) continue;
      results.push({
        stop,
        order,
        nearestPoint: nearest.point,
        offsetKm: nearest.distanceKm,
      });
    }
    return results;
  }, [validTrack, visibleItineraryStops]);

  const recommendedSet = useMemo(() => {
    const visibleFuelIds = new Set(
      visibleStops.filter((stop) => stop.layer === 'fuel').map((stop) => stop.id),
    );
    const set = new Set<string>();
    for (const id of recommendedIds) {
      if (visibleFuelIds.has(id)) {
        set.add(id);
      }
    }
    return set;
  }, [recommendedIds, visibleStops]);

  const layerCounts = useMemo(() => {
    const counts: Record<StopLayer, number> = {
      fuel: 0,
      rest: 0,
      services: 0,
      viewpoints: 0,
    };
    for (const stop of visibleStops) {
      counts[stop.layer] += 1;
    }
    return counts;
  }, [visibleStops]);

  const selectedStop = useMemo(
    () => (selectedId ? visibleStops.find((stop) => stop.id === selectedId) ?? null : null),
    [selectedId, visibleStops],
  );

  const overlapClusters = useMemo<OverlapCluster[]>(() => {
    const buckets = new Map<string, RouteStop[]>();
    for (const stop of visibleStops) {
      const key = getLocationClusterKey(stop);
      const list = buckets.get(key);
      if (list) {
        list.push(stop);
      } else {
        buckets.set(key, [stop]);
      }
    }
    const clusters: OverlapCluster[] = [];
    for (const [key, list] of buckets.entries()) {
      if (list.length < 2) continue;
      const first = list[0];
      clusters.push({
        key,
        label: `${formatCoord({ lat: first.lat, lng: first.lng })} (${list.length} stops)`,
        stops: list,
      });
    }
    return clusters;
  }, [visibleStops]);

  const selectedCluster = useMemo(() => {
    if (!selectedStop) return null;
    const key = getLocationClusterKey(selectedStop);
    return overlapClusters.find((cluster) => cluster.key === key) ?? null;
  }, [selectedStop, overlapClusters]);

  const fitTargetPoints = useMemo<LatLng[]>(() => {
    const points: LatLng[] = [...validTrack];
    for (const stop of visibleStops) {
      points.push({ lat: stop.lat, lng: stop.lng });
    }
    return points;
  }, [validTrack, visibleStops]);

  const fitKey = useMemo(() => {
    const trackKey =
      validTrack.length > 0
        ? `${validTrack.length}:${validTrack[0].lat.toFixed(4)},${validTrack[0].lng.toFixed(4)}:${validTrack[validTrack.length - 1].lat.toFixed(4)},${validTrack[validTrack.length - 1].lng.toFixed(4)}`
        : 'none';
    const stopsKey = visibleStops.map((s) => s.id).join(',');
    return `${trackKey}|${stopsKey}`;
  }, [validTrack, visibleStops]);

  const fitMapBounds = useCallback(
    (map: L.Map | null) => {
      if (!map || fitTargetPoints.length === 0) return;
      try {
        if (fitTargetPoints.length === 1) {
          map.setView([fitTargetPoints[0].lat, fitTargetPoints[0].lng], 12, { animate: false });
        } else {
          const bounds = L.latLngBounds(
            fitTargetPoints.map((p) => [p.lat, p.lng] as [number, number]),
          );
          map.fitBounds(bounds, {
            animate: false,
            padding: [40, 40],
            maxZoom: 13,
          });
        }
      } catch {
        // Guard against unmount races during rapid navigation.
      }
    },
    [fitTargetPoints],
  );

  // Initialize Leaflet map once + responsive ResizeObserver + safe unmount cleanup
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const initialCenter: [number, number] =
      validTrack.length > 0 ? [validTrack[0].lat, validTrack[0].lng] : [33.95, -112.1];

    const map = L.map(container, {
      center: initialCenter,
      zoom: 9,
      zoomControl: true,
      scrollWheelZoom: false,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
    });

    // Standard OpenStreetMap tiles require no API key.
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const routeGroup = L.layerGroup().addTo(map);
    const connectorsGroup = L.layerGroup().addTo(map);
    const stopsGroup = L.layerGroup().addTo(map);
    mapRef.current = map;
    routeGroupRef.current = routeGroup;
    connectorsGroupRef.current = connectorsGroup;
    stopsGroupRef.current = stopsGroup;

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver === 'function') {
      observer = new ResizeObserver(() => {
        try {
          map.invalidateSize({ animate: false });
        } catch {
          // Ignore if map is tearing down.
        }
      });
      observer.observe(container);
    }

    return () => {
      observer?.disconnect();
      mapRef.current = null;
      routeGroupRef.current = null;
      connectorsGroupRef.current = null;
      stopsGroupRef.current = null;
      try {
        map.stop();
      } catch {
        // Ignore if map panes are already tearing down.
      }
      try {
        routeGroup.clearLayers();
        connectorsGroup.clearLayers();
        stopsGroup.clearLayers();
        map.remove();
      } catch {
        // Ignore late Leaflet pane errors during rapid unmount.
      }
    };
  }, []);

  // Draw route polyline + start/finish markers (pure DOM badges, no HTML strings)
  useEffect(() => {
    const routeGroup = routeGroupRef.current;
    if (!routeGroup) return;

    routeGroup.clearLayers();

    if (validTrack.length >= 2) {
      const latlngs: [number, number][] = validTrack.map((p) => [p.lat, p.lng]);
      L.polyline(latlngs, {
        color: '#0d0c0b',
        weight: 8,
        opacity: 0.78,
        lineJoin: 'round',
      }).addTo(routeGroup);

      L.polyline(latlngs, {
        color: '#e8b83a',
        weight: 4.5,
        opacity: 0.98,
        lineJoin: 'round',
      }).addTo(routeGroup);
    }

    if (validTrack.length >= 1) {
      const start = validTrack[0];
      const startLabel = `Route start at ${formatCoord(start)}`;
      L.marker([start.lat, start.lng], {
        icon: L.divIcon({
          className: 'rm-corridor-icon-host',
          html: buildTrackBadgeElement('S', 'start', startLabel),
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
        title: startLabel,
        alt: startLabel,
        keyboard: false,
        zIndexOffset: 250,
      })
        .bindTooltip(buildTooltipNode('Start', formatCoord(start)), { direction: 'top', offset: [0, -10] })
        .addTo(routeGroup);
    }

    if (validTrack.length >= 2) {
      const end = validTrack[validTrack.length - 1];
      const endLabel = `Route finish at ${formatCoord(end)}`;
      L.marker([end.lat, end.lng], {
        icon: L.divIcon({
          className: 'rm-corridor-icon-host',
          html: buildTrackBadgeElement('E', 'end', endLabel),
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
        title: endLabel,
        alt: endLabel,
        keyboard: false,
        zIndexOffset: 260,
      })
        .bindTooltip(buildTooltipNode('Finish', formatCoord(end)), { direction: 'top', offset: [0, -10] })
        .addTo(routeGroup);
    }

    return () => {
      routeGroup.clearLayers();
    };
  }, [validTrack]);

  // Draw dashed straight-line offset connectors for selected itinerary stops (not roads)
  useEffect(() => {
    const connectorsGroup = connectorsGroupRef.current;
    if (!connectorsGroup) return;

    connectorsGroup.clearLayers();

    for (const connector of itineraryConnectors) {
      const { stop, order, nearestPoint, offsetKm } = connector;
      const offsetText = formatDistance(offsetKm, unit, 1);
      const displayName = getDisplayStopName(stop);
      const line = L.polyline(
        [
          [stop.lat, stop.lng],
          [nearestPoint.lat, nearestPoint.lng],
        ],
        {
          color: '#0d0c0b',
          weight: 4,
          opacity: 0.45,
          dashArray: '6 6',
          lineCap: 'round',
          interactive: false,
        },
      );
      line.addTo(connectorsGroup);

      const overlayLine = L.polyline(
        [
          [stop.lat, stop.lng],
          [nearestPoint.lat, nearestPoint.lng],
        ],
        {
          color: '#f4ece1',
          weight: 2,
          opacity: 0.95,
          dashArray: '6 6',
          lineCap: 'round',
        },
      );
      overlayLine
        .bindTooltip(
          buildTooltipNode(
            `Straight-line offset (not roads)`,
            `Stop ${order} (${displayName}) · ${offsetText} est. each way`,
          ),
          { sticky: true, direction: 'top', offset: [0, -6] },
        )
        .addTo(connectorsGroup);
    }

    return () => {
      connectorsGroup.clearLayers();
    };
  }, [itineraryConnectors, unit]);

  // Draw stop markers for ALL loaded enabled layers; always clean up stale markers & listeners
  useEffect(() => {
    const stopsGroup = stopsGroupRef.current;
    if (!stopsGroup) return;

    stopsGroup.clearLayers();
    const cleanups: Array<() => void> = [];

    for (const stop of visibleStops) {
      const itineraryOrder = itineraryOrderMap.get(stop.id) ?? null;
      const isRecommended = recommendedSet.has(stop.id);
      const isSelected = selectedId === stop.id;
      const displayName = getDisplayStopName(stop);
      const layerLabel = STOP_LAYER_META[stop.layer].label;
      const progressText = formatDistance(stop.distanceAlongKm, unit, 1);
      const offsetText = formatDistance(stop.offsetFromRouteKm, unit, 1);
      const accessibleLabel = [
        itineraryOrder !== null ? `Trip stop ${itineraryOrder}:` : '',
        isRecommended ? 'Recommended fuel:' : '',
        `${layerLabel}:`,
        displayName,
        `at ${progressText}`,
        `${offsetText} straight line off route (not roads)`,
      ]
        .filter(Boolean)
        .join(' ');

      const iconSize = itineraryOrder !== null || isRecommended ? 30 : 26;
      const markerEl = buildStopMarkerElement({
        layer: stop.layer,
        label: accessibleLabel,
        itineraryOrder,
        isRecommended,
        isSelected,
      });

      const zIndexOffset = isSelected
        ? 1400
        : itineraryOrder !== null
          ? 1100 + Math.max(0, 100 - itineraryOrder)
          : isRecommended
            ? 850
            : 450;

      const marker = L.marker([stop.lat, stop.lng], {
        icon: L.divIcon({
          className: 'rm-corridor-icon-host',
          html: markerEl,
          iconSize: [iconSize, iconSize],
          iconAnchor: [iconSize / 2, iconSize / 2],
        }),
        title: displayName,
        alt: accessibleLabel,
        keyboard: false,
        zIndexOffset,
      }).addTo(stopsGroup);

      const tooltipTitle = itineraryOrder !== null ? `#${itineraryOrder} ${displayName}` : displayName;
      const tooltipSub = [
        itineraryOrder !== null ? 'In trip' : null,
        isRecommended ? 'Recommended fuel' : layerLabel,
        progressText,
        `${offsetText} straight line`,
      ]
        .filter(Boolean)
        .join(' · ');
      marker.bindTooltip(buildTooltipNode(tooltipTitle, tooltipSub), {
        direction: 'top',
        offset: [0, -Math.round(iconSize / 2)],
      });

      const onMarkerClick = (event: L.LeafletMouseEvent) => {
        L.DomEvent.stopPropagation(event);
        onSelectRef.current(stop.id);
      };
      marker.on('click', onMarkerClick);
      cleanups.push(() => {
        marker.off('click', onMarkerClick);
      });

      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          event.stopPropagation();
          onSelectRef.current(stop.id);
        }
      };
      const onFocus = () => marker.openTooltip();
      const onBlur = () => marker.closeTooltip();
      markerEl.addEventListener('keydown', onKeyDown);
      markerEl.addEventListener('focus', onFocus);
      markerEl.addEventListener('blur', onBlur);
      cleanups.push(() => {
        markerEl.removeEventListener('keydown', onKeyDown);
        markerEl.removeEventListener('focus', onFocus);
        markerEl.removeEventListener('blur', onBlur);
      });
    }

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
      stopsGroup.clearLayers();
    };
  }, [visibleStops, itineraryOrderMap, recommendedSet, selectedId, unit]);

  // Fit bounds when track or visible stop set changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (fitKey === lastFittedKeyRef.current) return;
    lastFittedKeyRef.current = fitKey;
    fitMapBounds(map);
  }, [fitKey, fitMapBounds]);

  // Pan to selected marker when selection changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!selectedStop) {
      lastPannedIdRef.current = null;
      return;
    }
    if (lastPannedIdRef.current === selectedStop.id) return;
    lastPannedIdRef.current = selectedStop.id;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    try {
      map.panTo([selectedStop.lat, selectedStop.lng], {
        animate: !prefersReducedMotion,
        duration: 0.25,
      });
    } catch {
      // Ignore if map is tearing down.
    }
  }, [selectedStop]);

  const fallbackLayers = enabledLayers.length > 0 ? enabledLayers : LAYER_ORDER;
  const emptySelection = itineraryOnly && !loading && !unavailable && visibleStops.length === 0;
  const showFallbackLinks = unavailable || (!loading && !itineraryOnly && visibleStops.length === 0);
  const selectedItineraryOrder = selectedStop ? itineraryOrderMap.get(selectedStop.id) ?? null : null;
  const selectedIsRecommended = selectedStop ? recommendedSet.has(selectedStop.id) : false;

  return (
    <div className="rm-corridor">
      {/* Legend with live counts for enabled layers */}
      <div className="rm-corridor-legend" aria-label="Corridor map legend">
        <div className="rm-corridor-legend-items">
          <span className="rm-corridor-legend-item">
            <span className="rm-corridor-swatch-line" aria-hidden="true" />
            <span>Route</span>
          </span>
          <span className="rm-corridor-legend-item">
            <span className="rm-corridor-swatch-badge rm-corridor-swatch-badge--start" aria-hidden="true">
              S
            </span>
            <span>Start</span>
          </span>
          <span className="rm-corridor-legend-item">
            <span className="rm-corridor-swatch-badge rm-corridor-swatch-badge--end" aria-hidden="true">
              E
            </span>
            <span>Finish</span>
          </span>
          {enabledLayers.filter(layer => !itineraryOnly || layerCounts[layer] > 0).map((layer) => (
            <span key={layer} className="rm-corridor-legend-item">
              <span
                className={`rm-corridor-swatch-badge rm-corridor-swatch-badge--${layer}`}
                aria-hidden="true"
              >
                <LayerIcon layer={layer} size={10} />
              </span>
              <span>{STOP_LAYER_META[layer].label}</span>
              <span className="rm-corridor-legend-count">{layerCounts[layer]}</span>
            </span>
          ))}
          {recommendedSet.size > 0 && (
            <span className="rm-corridor-legend-item">
              <span
                className="rm-corridor-swatch-badge rm-corridor-swatch-badge--recommended"
                aria-hidden="true"
              >
                <LayerIcon layer="fuel" size={10} />
              </span>
              <span>Recommended fuel</span>
              <span className="rm-corridor-legend-count">{recommendedSet.size}</span>
            </span>
          )}
          {visibleItineraryStops.length > 0 && (
            <>
              <span className="rm-corridor-legend-item">
                <span
                  className="rm-corridor-swatch-badge rm-corridor-swatch-badge--itinerary"
                  aria-hidden="true"
                >
                  1
                </span>
                <span>Trip stop (layer color)</span>
                <span className="rm-corridor-legend-count">{visibleItineraryStops.length}</span>
              </span>
              <span className="rm-corridor-legend-item">
                <span className="rm-corridor-swatch-dashed" aria-hidden="true" />
                <span>Straight-line offset (not roads)</span>
              </span>
            </>
          )}
        </div>
        {fitTargetPoints.length > 0 && (
          <button
            type="button"
            className="btn btn-ghost btn-sm rm-corridor-fit-btn"
            onClick={() => fitMapBounds(mapRef.current)}
          >
            <Crosshair size={13} aria-hidden="true" />
            <span>Fit route &amp; stops</span>
          </button>
        )}
      </div>

      {emptySelection && (
        <p className="rm-corridor-status" role="status">
          No active stops in Your stops. Add a stop below or turn off “Your stops only” to see all enabled layers.
        </p>
      )}

      {/* Inline Leaflet map */}
      <div
        className="map-shell rm-corridor-map-shell"
        role="region"
        aria-label="Route corridor map with stops and services"
      >
        <div ref={containerRef} className="rm-corridor-map-canvas" />
      </div>

      {/* Status & per-category Google Maps fallback links */}
      {(loading || showFallbackLinks) && (
        <div
          className={`rm-corridor-status${unavailable ? ' rm-corridor-status--unavailable' : ''}`}
          role="status"
          aria-live="polite"
        >
          <span>
            {loading
              ? 'Loading corridor stops along the route…'
              : unavailable
                ? 'Corridor stop data is currently unavailable. Open a category search in Google Maps centered along the route:'
                : enabledLayers.length === 0
                  ? 'All stop layers are disabled. Enable a layer or search categories directly in Google Maps:'
                  : 'No loaded stops match the enabled layers along this corridor. Search Google Maps centered along the route:'}
          </span>
          {showFallbackLinks && (
            <div className="rm-corridor-fallback-links">
              {fallbackLayers.map((layer) => (
                <a
                  key={layer}
                  className="rm-corridor-fallback-link"
                  href={buildCategoryFallbackUrl(layer, validTrack)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <LayerIcon layer={layer} size={13} />
                  <span>{STOP_LAYER_META[layer].label} on Google Maps</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Accessible native select for overlapping/co-located stops */}
      {overlapClusters.length > 0 && (
        <div className="rm-corridor-overlap">
          <label htmlFor={overlapSelectId} className="rm-corridor-overlap-label">
            {selectedCluster
              ? `Overlapping stops at this location (${selectedCluster.stops.length}):`
              : `Select overlapping stop (${overlapClusters.reduce((sum, c) => sum + c.stops.length, 0)}):`}
          </label>
          <select
            id={overlapSelectId}
            className="rm-corridor-overlap-select"
            value={selectedStop && overlapClusters.some((c) => c.stops.some((s) => s.id === selectedStop.id)) ? selectedStop.id : ''}
            onChange={(e) => {
              const nextId = e.target.value;
              onSelect(nextId ? nextId : null);
            }}
          >
            <option value="">Choose a co-located stop…</option>
            {selectedCluster
              ? selectedCluster.stops.map((stop) => {
                  const tripOrder = itineraryOrderMap.get(stop.id) ?? null;
                  const isRec = recommendedSet.has(stop.id);
                  return (
                    <option key={stop.id} value={stop.id}>
                      {tripOrder !== null ? `#${tripOrder} ` : ''}
                      {getDisplayStopName(stop)} · {STOP_LAYER_META[stop.layer].label}
                      {isRec ? ' (Recommended fuel)' : ''} (
                      {formatDistance(stop.distanceAlongKm, unit, 1)})
                    </option>
                  );
                })
              : overlapClusters.map((cluster) => (
                  <optgroup key={cluster.key} label={cluster.label}>
                    {cluster.stops.map((stop) => {
                      const tripOrder = itineraryOrderMap.get(stop.id) ?? null;
                      const isRec = recommendedSet.has(stop.id);
                      return (
                        <option key={stop.id} value={stop.id}>
                          {tripOrder !== null ? `#${tripOrder} ` : ''}
                          {getDisplayStopName(stop)} · {STOP_LAYER_META[stop.layer].label}
                          {isRec ? ' (Recommended fuel)' : ''} (
                          {formatDistance(stop.distanceAlongKm, unit, 1)})
                        </option>
                      );
                    })}
                  </optgroup>
                ))}
          </select>
        </div>
      )}

      {/* Selected stop info card below map */}
      {selectedStop ? (
        <article className="rm-corridor-info" aria-label="Selected corridor stop details">
          <div className="rm-corridor-info-head">
            <div className="rm-corridor-info-title-group">
              <div className="rm-corridor-info-badges">
                <span className={`rm-corridor-layer-pill rm-corridor-layer-pill--${selectedStop.layer}`}>
                  <LayerIcon layer={selectedStop.layer} size={11} />
                  <span>{STOP_LAYER_META[selectedStop.layer].label}</span>
                </span>
                {selectedItineraryOrder !== null && (
                  <span className={`rm-corridor-trip-pill rm-corridor-trip-pill--${selectedStop.layer}`}>
                    <Check size={11} aria-hidden="true" />
                    <span>Stop #{selectedItineraryOrder} in trip</span>
                  </span>
                )}
                {selectedIsRecommended && (
                  <span className="rm-corridor-rec-pill">
                    Recommended fuel
                  </span>
                )}
              </div>
              <h4 className="rm-corridor-info-title">{getDisplayStopName(selectedStop)}</h4>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onSelect(null)}
              aria-label="Clear selected stop"
            >
              <X size={14} aria-hidden="true" />
              <span>Close</span>
            </button>
          </div>

          <div className="rm-corridor-info-grid">
            <div className="rm-corridor-stat">
              <span className="rm-corridor-stat-label">Progress</span>
              <span className="rm-corridor-stat-value">
                {formatDistance(selectedStop.distanceAlongKm, unit, 1)}
              </span>
            </div>
            <div className="rm-corridor-stat">
              <span className="rm-corridor-stat-label">ETA to turnoff</span>
              <span className="rm-corridor-stat-value">
                {formatDuration(selectedStop.etaMinutes)}
              </span>
            </div>
            <div className="rm-corridor-stat">
              <span className="rm-corridor-stat-label">Offset (one-way)</span>
              <span className="rm-corridor-stat-value">
                {formatDistance(selectedStop.offsetFromRouteKm, unit, 1)} straight line (not roads)
              </span>
            </div>
          </div>

          {(selectedStop.brand || selectedStop.openingHours) && (
            <div className="rm-corridor-info-meta">
              {selectedStop.brand && <span>Brand: {selectedStop.brand}</span>}
              {selectedStop.openingHours && <span>Hours: {selectedStop.openingHours}</span>}
            </div>
          )}

          <div className="rm-corridor-info-actions">
            <div className="rm-corridor-info-actions-left">
              {selectedItineraryOrder !== null ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm rm-corridor-trip-btn rm-corridor-trip-btn--remove"
                  onClick={() => onRemove(selectedStop.id)}
                >
                  <Minus size={13} aria-hidden="true" />
                  <span>Remove stop</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary btn-sm rm-corridor-trip-btn rm-corridor-trip-btn--add"
                  onClick={() => onAdd(selectedStop.id)}
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>Add to trip</span>
                </button>
              )}
              <span className="rm-corridor-info-meta tabular">
                {formatCoord({ lat: selectedStop.lat, lng: selectedStop.lng })}
              </span>
            </div>
            <a
              className="rm-corridor-maps-link"
              href={buildExactStopMapsUrl(selectedStop)}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>Search exact coordinates on Google Maps</span>
              <ExternalLink size={13} aria-hidden="true" />
            </a>
          </div>
        </article>
      ) : (
        visibleStops.length > 0 && (
          <div className="rm-corridor-info-empty">
            Select a marker on the map to inspect progress, ETA to turnoff, straight-line offset, and exact Google Maps coordinates.
          </div>
        )
      )}
    </div>
  );
}
