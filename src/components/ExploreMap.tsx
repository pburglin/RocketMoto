import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, RefreshCw, Search, X } from 'lucide-react';
import { formatDistance } from '../lib/geo';
import { normalizeDisplayText } from '../lib/artwork';
import {
  clampZoom,
  computeMapClusters,
  EXPLORE_DEFAULT_CENTER,
  EXPLORE_DEFAULT_ZOOM,
  EXPLORE_MAX_ZOOM,
  EXPLORE_MIN_ZOOM,
  isValidBounds,
  padBounds,
  shouldShowSearchArea,
  type ExploreBounds,
  type ExploreMapPin,
} from '../lib/exploreMap';
import type { DistanceUnit, LatLng, SurfaceType, ThemeMode } from '../types';

export interface ExploreMapViewport {
  center: LatLng;
  zoom: number;
  bounds: ExploreBounds;
  userMoved: boolean;
}

interface ExploreMapProps {
  pins: ExploreMapPin[];
  pinsTruncated?: boolean;
  totalMatching?: number;
  selectedRouteId: string | null;
  hoveredRouteId: string | null;
  userLocation?: LatLng | null;
  activeBounds: ExploreBounds | null;
  initialCenter?: LatLng | null;
  initialZoom?: number | null;
  focusRequest?: { routeId: string; lat: number; lng: number; seq: number } | null;
  previewFocusRequest?: { routeId: string; seq: number } | null;
  distanceUnit: DistanceUnit;
  theme: ThemeMode;
  loading?: boolean;
  onSelectPin: (pin: ExploreMapPin | null) => void;
  onHoverPin?: (routeId: string | null) => void;
  onPreviewLinkClick?: (pin: ExploreMapPin) => void;
  onSearchArea: (bounds: ExploreBounds) => void;
  onClearArea: () => void;
  onViewportChange?: (viewport: ExploreMapViewport) => void;
}

const SURFACE_COLORS: Record<SurfaceType, string> = {
  paved: '#e8b83a',
  mixed: '#0284c7',
  gravel: '#df3d1c',
  unknown: '#6b7280',
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function makePinIcon(pin: ExploreMapPin, isSelected: boolean, isHovered: boolean): L.DivIcon {
  const color = SURFACE_COLORS[pin.surface] ?? SURFACE_COLORS.unknown;
  const size = isSelected ? 22 : 18;
  const cls = `rm-explore-pin${isSelected ? ' is-selected' : ''}${isHovered ? ' is-hovered' : ''}`;
  const label = escapeHtml(`${normalizeDisplayText(pin.title)} (${pin.surface})`);
  const routeId = escapeHtml(pin.id);
  return L.divIcon({
    className: 'rm-explore-pin-icon',
    html: `<span class="${cls}" data-route-id="${routeId}" style="background:${color};" role="button" tabindex="0" aria-label="${label}" aria-pressed="${isSelected}"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function applyPinState(
  marker: L.Marker,
  pin: ExploreMapPin,
  isSelected: boolean,
  isHovered: boolean,
): void {
  const color = SURFACE_COLORS[pin.surface] ?? SURFACE_COLORS.unknown;
  const size = isSelected ? 22 : 18;
  const label = `${normalizeDisplayText(pin.title)} (${pin.surface})`;

  marker.setZIndexOffset(isSelected ? 600 : isHovered ? 500 : 300);

  const wrapper = marker.getElement();
  if (!wrapper) return;
  wrapper.style.width = `${size}px`;
  wrapper.style.height = `${size}px`;
  wrapper.style.marginLeft = `${-size / 2}px`;
  wrapper.style.marginTop = `${-size / 2}px`;

  const el = wrapper.querySelector('.rm-explore-pin') as HTMLElement | null;
  if (!el) return;
  el.classList.toggle('is-selected', isSelected);
  el.classList.toggle('is-hovered', isHovered);
  el.style.background = color;
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-pressed', String(isSelected));
}

const COINCIDENT_EPSILON = 1e-5; // ~1.1m latitude; stays clustered even at max zoom 18.

function isCoincidentBounds(bounds: ExploreBounds): boolean {
  return (
    Math.abs(bounds.north - bounds.south) <= COINCIDENT_EPSILON &&
    Math.abs(bounds.east - bounds.west) <= COINCIDENT_EPSILON
  );
}

interface ClusterChooserState {
  clusterId: string;
  pinIds: string[];
  lat: number;
  lng: number;
}

function makeClusterIcon(count: number, clusterId: string, canChoose: boolean): L.DivIcon {
  const size = count >= 100 ? 44 : count >= 25 ? 38 : 34;
  const fontSize = count >= 100 ? 15 : 14;
  const label = escapeHtml(
    canChoose
      ? `Cluster of ${count} routes at this location. Activate to choose a route.`
      : `Cluster of ${count} routes. Activate to zoom in.`,
  );
  const safeId = escapeHtml(clusterId);
  return L.divIcon({
    className: 'rm-explore-cluster-icon',
    html: `<span class="rm-explore-cluster" data-cluster-id="${safeId}" style="width:${size}px;height:${size}px;font-size:${fontSize}px;" role="button" tabindex="0" aria-label="${label}">${count}</span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function readLeafletBounds(map: L.Map): ExploreBounds | null {
  try {
    const b = map.getBounds();
    const next: ExploreBounds = {
      south: Math.max(-90, b.getSouth()),
      west: Math.max(-180, b.getWest()),
      north: Math.min(90, b.getNorth()),
      east: Math.min(180, b.getEast()),
    };
    return isValidBounds(next) ? next : null;
  } catch {
    return null;
  }
}

export function ExploreMap({
  pins,
  pinsTruncated = false,
  totalMatching = 0,
  selectedRouteId,
  hoveredRouteId,
  userLocation = null,
  activeBounds,
  initialCenter = null,
  initialZoom = null,
  focusRequest = null,
  previewFocusRequest = null,
  distanceUnit,
  theme,
  loading = false,
  onSelectPin,
  onHoverPin,
  onPreviewLinkClick,
  onSearchArea,
  onClearArea,
  onViewportChange,
}: ExploreMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const clusterLayerRef = useRef<L.LayerGroup | null>(null);
  const userLayerRef = useRef<L.LayerGroup | null>(null);

  const onSelectPinRef = useRef(onSelectPin);
  onSelectPinRef.current = onSelectPin;
  const onHoverPinRef = useRef(onHoverPin);
  onHoverPinRef.current = onHoverPin;
  const onViewportChangeRef = useRef(onViewportChange);
  onViewportChangeRef.current = onViewportChange;
  const selectedRouteIdRef = useRef(selectedRouteId);
  selectedRouteIdRef.current = selectedRouteId;
  const hoveredRouteIdRef = useRef(hoveredRouteId);
  hoveredRouteIdRef.current = hoveredRouteId;
  const distanceUnitRef = useRef(distanceUnit);
  distanceUnitRef.current = distanceUnit;

  const pinMarkersRef = useRef<Map<string, { marker: L.Marker; pin: ExploreMapPin; cleanup: () => void }>>(new Map());
  const clusterMarkersRef = useRef<Array<{
    marker: L.Marker;
    clusterId: string;
    pinIds: string[];
    lat: number;
    lng: number;
    cleanup: () => void;
  }>>([]);
  const prevSelectedPinIdRef = useRef<string | null>(selectedRouteId);
  const prevHoveredPinIdRef = useRef<string | null>(hoveredRouteId);
  const previewLinkRef = useRef<HTMLAnchorElement>(null);
  const handledPreviewFocusSeqRef = useRef(0);
  const chooserSelectRef = useRef<HTMLSelectElement>(null);
  const focusPreviewAfterChooserRef = useRef<string | null>(null);
  const chooserHeadingId = useId();
  const chooserSelectId = useId();

  const isProgrammaticMoveRef = useRef(false);
  const tileErrorCountRef = useRef(0);
  const tileSuccessCountRef = useRef(0);
  const [tileRetryNonce, setTileRetryNonce] = useState(0);
  const [tilesDegraded, setTilesDegraded] = useState(false);

  const [zoom, setZoom] = useState<number>(() => clampZoom(initialZoom ?? EXPLORE_DEFAULT_ZOOM));
  const [viewportBounds, setViewportBounds] = useState<ExploreBounds | null>(activeBounds);
  const [hasUserMoved, setHasUserMoved] = useState(false);
  const [clusterChooser, setClusterChooser] = useState<ClusterChooserState | null>(null);
  const [chooserSelectedId, setChooserSelectedId] = useState('');

  const pinsById = useMemo(() => {
    const map = new Map<string, ExploreMapPin>();
    for (const pin of pins) map.set(pin.id, pin);
    return map;
  }, [pins]);
  const pinsByIdRef = useRef(pinsById);
  pinsByIdRef.current = pinsById;

  const chooserPins = useMemo(() => {
    if (!clusterChooser) return [];
    const list: ExploreMapPin[] = [];
    for (const id of clusterChooser.pinIds) {
      const pin = pinsById.get(id);
      if (pin) list.push(pin);
    }
    list.sort((a, b) => normalizeDisplayText(a.title).localeCompare(normalizeDisplayText(b.title)));
    return list;
  }, [clusterChooser, pinsById]);

  const effectiveChooserSelectedId = chooserPins.some((p) => p.id === chooserSelectedId)
    ? chooserSelectedId
    : chooserPins[0]?.id ?? '';

  const closeClusterChooser = useCallback((restoreFocus: boolean) => {
    const prev = clusterChooser;
    setClusterChooser(null);
    setChooserSelectedId('');
    if (!restoreFocus || !prev) return;

    window.requestAnimationFrame(() => {
      const map = mapRef.current;
      if (!map) return;

      const exact = clusterMarkersRef.current.find((entry) => entry.clusterId === prev.clusterId);
      const exactEl = exact?.marker.getElement()?.querySelector('.rm-explore-cluster') as HTMLElement | null;
      if (exactEl) {
        exactEl.focus({ preventScroll: true });
        return;
      }

      const prevSet = new Set(prev.pinIds);
      let bestEntry: (typeof clusterMarkersRef.current)[number] | null = null;
      let bestDist = Number.POSITIVE_INFINITY;
      for (const entry of clusterMarkersRef.current) {
        if (!entry.pinIds.some((id) => prevSet.has(id))) continue;
        const dLat = entry.lat - prev.lat;
        const dLng = entry.lng - prev.lng;
        const dist = dLat * dLat + dLng * dLng;
        if (dist < bestDist) {
          bestDist = dist;
          bestEntry = entry;
        }
      }
      const fallbackClusterEl = bestEntry?.marker.getElement()?.querySelector('.rm-explore-cluster') as HTMLElement | null;
      if (fallbackClusterEl) {
        fallbackClusterEl.focus({ preventScroll: true });
        return;
      }

      for (const id of prev.pinIds) {
        const pinEl = pinMarkersRef.current.get(id)?.marker.getElement()?.querySelector('.rm-explore-pin') as HTMLElement | null;
        if (pinEl) {
          pinEl.focus({ preventScroll: true });
          return;
        }
      }

      map.getContainer().focus({ preventScroll: true });
    });
  }, [clusterChooser]);

  // Initialize Leaflet map once.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    const startCenter: [number, number] = initialCenter
      ? [initialCenter.lat, initialCenter.lng]
      : userLocation
        ? [userLocation.lat, userLocation.lng]
        : [EXPLORE_DEFAULT_CENTER.lat, EXPLORE_DEFAULT_CENTER.lng];
    const startZoom = clampZoom(initialZoom ?? (userLocation ? 9 : EXPLORE_DEFAULT_ZOOM));

    const map = L.map(container, {
      center: startCenter,
      zoom: startZoom,
      minZoom: EXPLORE_MIN_ZOOM,
      maxZoom: EXPLORE_MAX_ZOOM,
      zoomControl: true,
      scrollWheelZoom: true,
      fadeAnimation: !prefersReducedMotion(),
      // Avoid queued Leaflet zoom callbacks after a rapid transition to details.
      zoomAnimation: false,
      markerZoomAnimation: !prefersReducedMotion(),
    });

    if (!initialCenter && activeBounds && isValidBounds(activeBounds)) {
      isProgrammaticMoveRef.current = true;
      map.fitBounds(
        [
          [activeBounds.south, activeBounds.west],
          [activeBounds.north, activeBounds.east],
        ],
        { animate: false, padding: [24, 24] },
      );
      isProgrammaticMoveRef.current = false;
    }

    const clusterLayer = L.layerGroup().addTo(map);
    const userLayer = L.layerGroup().addTo(map);
    mapRef.current = map;
    clusterLayerRef.current = clusterLayer;
    userLayerRef.current = userLayer;

    const syncViewport = (markMoved: boolean) => {
      const bounds = readLeafletBounds(map);
      const center = map.getCenter();
      const nextZoom = clampZoom(map.getZoom());
      setZoom(nextZoom);
      if (bounds) {
        setViewportBounds(bounds);
        onViewportChangeRef.current?.({
          center: { lat: center.lat, lng: center.lng },
          zoom: nextZoom,
          bounds,
          userMoved: markMoved && !isProgrammaticMoveRef.current,
        });
      }
      if (markMoved && !isProgrammaticMoveRef.current) {
        setHasUserMoved(true);
      }
    };

    const onMoveEnd = () => syncViewport(true);
    const onZoomEnd = () => syncViewport(true);
    const onMapClick = () => {
      setClusterChooser(null);
      setChooserSelectedId('');
      onSelectPinRef.current(null);
    };

    map.on('moveend', onMoveEnd);
    map.on('zoomend', onZoomEnd);
    map.on('click', onMapClick);

    // Emit initial viewport bounds once map layout settles.
    const rafId = window.requestAnimationFrame(() => {
      try {
        map.invalidateSize({ animate: false });
        syncViewport(false);
      } catch {
        // Ignore teardown races.
      }
    });

    // ResizeObserver keeps Leaflet sized properly across desktop/mobile split toggles.
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        try {
          map.invalidateSize({ animate: false });
        } catch {
          // Ignore teardown races.
        }
      });
      ro.observe(container);
    }

    return () => {
      window.cancelAnimationFrame(rafId);
      ro?.disconnect();
      for (const entry of pinMarkersRef.current.values()) entry.cleanup();
      pinMarkersRef.current.clear();
      for (const entry of clusterMarkersRef.current) entry.cleanup();
      clusterMarkersRef.current = [];
      map.off('moveend', onMoveEnd);
      map.off('zoomend', onZoomEnd);
      map.off('click', onMapClick);
      mapRef.current = null;
      tileRef.current = null;
      clusterLayerRef.current = null;
      userLayerRef.current = null;
      try {
        map.stop();
        clusterLayer.clearLayers();
        userLayer.clearLayers();
        map.remove();
      } catch {
        // Ignore late Leaflet errors during rapid unmount.
      }
    };
  }, []);

  // Swap / retry tile layer with honest failure detection.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }

    tileErrorCountRef.current = 0;
    tileSuccessCountRef.current = 0;
    setTilesDegraded(false);

    const tileUrl = tileRetryNonce > 0
      ? `https://tile.openstreetmap.org/{z}/{x}/{y}.png?retry=${tileRetryNonce}`
      : 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

    const layer = L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: EXPLORE_MAX_ZOOM,
    });

    const onTileLoad = () => {
      tileSuccessCountRef.current += 1;
      tileErrorCountRef.current = 0;
      setTilesDegraded(false);
    };

    const onTileError = () => {
      tileErrorCountRef.current += 1;
      if (tileErrorCountRef.current >= 3 && tileSuccessCountRef.current === 0) {
        setTilesDegraded(true);
      } else if (tileErrorCountRef.current >= 6) {
        setTilesDegraded(true);
      }
    };

    layer.on('tileload', onTileLoad);
    layer.on('tileerror', onTileError);
    layer.addTo(map);
    tileRef.current = layer;

    return () => {
      layer.off('tileload', onTileLoad);
      layer.off('tileerror', onTileError);
    };
  }, [theme, tileRetryNonce]);

  // Draw active user origin marker.
  useEffect(() => {
    const userLayer = userLayerRef.current;
    if (!userLayer) return;
    userLayer.clearLayers();
    if (!userLocation) return;

    L.circleMarker([userLocation.lat, userLocation.lng], {
      radius: 7,
      color: '#f4ece1',
      weight: 2,
      fillColor: '#df3d1c',
      fillOpacity: 1,
    })
      .bindTooltip('Active origin', { direction: 'top' })
      .addTo(userLayer);
  }, [userLocation]);

  // Handle explicit "Locate on map" requests from route cards.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !focusRequest) return;
    const targetZoom = Math.max(clampZoom(map.getZoom()), 11);
    isProgrammaticMoveRef.current = true;
    try {
      map.setView([focusRequest.lat, focusRequest.lng], targetZoom, {
        animate: false,
      });
    } catch {
      // Ignore unmount races.
    } finally {
      window.setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 250);
    }
  }, [focusRequest]);

  // Escape closes chooser (restoring cluster focus) or clears selected preview card.
  const handleKeyDownRegion = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && clusterChooser) {
      e.preventDefault();
      e.stopPropagation();
      closeClusterChooser(true);
      return;
    }
    if (e.key === 'Escape' && selectedRouteId) {
      e.stopPropagation();
      onSelectPinRef.current(null);
    }
  }, [clusterChooser, closeClusterChooser, selectedRouteId]);

  // Clear stale chooser selection or close chooser when filters change.
  useEffect(() => {
    if (!clusterChooser) return;
    if (chooserPins.length < 2) {
      setClusterChooser(null);
      setChooserSelectedId('');
      return;
    }
    if (!chooserPins.some((p) => p.id === chooserSelectedId)) {
      setChooserSelectedId(chooserPins[0].id);
    }
  }, [clusterChooser, chooserPins, chooserSelectedId]);

  // Move focus into the route chooser select when a cluster chooser opens.
  useEffect(() => {
    if (!clusterChooser?.clusterId) return;
    chooserSelectRef.current?.focus({ preventScroll: true });
  }, [clusterChooser?.clusterId]);

  const clusters = useMemo(
    () => computeMapClusters(pins, zoom),
    [pins, zoom],
  );

  // Reconcile clustered markers and stable route pins with full keyboard support.
  useEffect(() => {
    const map = mapRef.current;
    const layer = clusterLayerRef.current;
    if (!map || !layer) return;

    const activeEl = document.activeElement as HTMLElement | null;
    const mapContainer = map.getContainer();
    const wasFocusOnCluster = Boolean(
      activeEl?.classList.contains('rm-explore-cluster') && mapContainer.contains(activeEl),
    );
    const focusedPinId = activeEl?.classList.contains('rm-explore-pin') && mapContainer.contains(activeEl)
      ? activeEl.dataset.routeId ?? null
      : null;

    // Replace cluster markers when clusters change.
    for (const entry of clusterMarkersRef.current) {
      entry.cleanup();
      layer.removeLayer(entry.marker);
    }
    clusterMarkersRef.current = [];

    const nextPinIds = new Set<string>();

    for (const item of clusters) {
      if (item.kind === 'cluster') {
        const currentZoom = clampZoom(map.getZoom());
        const canChoose = currentZoom >= EXPLORE_MAX_ZOOM || isCoincidentBounds(item.bounds);

        const marker = L.marker([item.lat, item.lng], {
          icon: makeClusterIcon(item.count, item.id, canChoose),
          keyboard: false,
          zIndexOffset: 200,
        }).addTo(layer);

        const activateCluster = (ev?: L.LeafletMouseEvent) => {
          if (ev) L.DomEvent.stopPropagation(ev);
          const liveZoom = clampZoom(map.getZoom());
          if (liveZoom >= EXPLORE_MAX_ZOOM || isCoincidentBounds(item.bounds)) {
            const matched = item.pinIds
              .map((id) => pinsByIdRef.current.get(id))
              .filter((p): p is ExploreMapPin => Boolean(p))
              .sort((a, b) => normalizeDisplayText(a.title).localeCompare(normalizeDisplayText(b.title)));
            if (matched.length === 1) {
              setClusterChooser(null);
              setChooserSelectedId('');
              focusPreviewAfterChooserRef.current = matched[0].id;
              onSelectPinRef.current(matched[0]);
              return;
            }
            if (matched.length >= 2) {
              if (selectedRouteIdRef.current) onSelectPinRef.current(null);
              setChooserSelectedId(matched[0].id);
              setClusterChooser({
                clusterId: item.id,
                pinIds: matched.map((p) => p.id),
                lat: item.lat,
                lng: item.lng,
              });
              return;
            }
          }

          const padded = padBounds(item.bounds, 0.25);
          const nextZoom = Math.min(EXPLORE_MAX_ZOOM, liveZoom + 2);
          isProgrammaticMoveRef.current = true;
          try {
            if (liveZoom >= 14 || (Math.abs(item.bounds.north - item.bounds.south) < 0.002 && Math.abs(item.bounds.east - item.bounds.west) < 0.002)) {
              map.setView([item.lat, item.lng], nextZoom, { animate: !prefersReducedMotion() });
            } else {
              map.fitBounds(
                [
                  [padded.south, padded.west],
                  [padded.north, padded.east],
                ],
                { animate: !prefersReducedMotion(), padding: [36, 36], maxZoom: 14 },
              );
            }
          } finally {
            window.setTimeout(() => {
              isProgrammaticMoveRef.current = false;
            }, 250);
          }
        };

        marker.on('click', activateCluster);
        let cleanupKey = () => {};

        const el = marker.getElement()?.querySelector('.rm-explore-cluster') as HTMLElement | null;
        if (el) {
          const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              activateCluster();
            }
          };
          el.addEventListener('keydown', onKey);
          cleanupKey = () => el.removeEventListener('keydown', onKey);
        }

        clusterMarkersRef.current.push({
          marker,
          clusterId: item.id,
          pinIds: item.pinIds,
          lat: item.lat,
          lng: item.lng,
          cleanup: () => {
            marker.off('click', activateCluster);
            cleanupKey();
          },
        });
        continue;
      }

      const pin = item.pin!;
      const pinId = pin.id;
      nextPinIds.add(pinId);
      const isSelected = pinId === selectedRouteIdRef.current;
      const isHovered = pinId === hoveredRouteIdRef.current;
      const tooltipText = `${escapeHtml(normalizeDisplayText(pin.title))} · ${escapeHtml(formatDistance(pin.distanceKm, distanceUnitRef.current))}`;

      const existing = pinMarkersRef.current.get(pinId);
      if (existing) {
        existing.pin = pin;
        const pos = existing.marker.getLatLng();
        if (pos.lat !== pin.lat || pos.lng !== pin.lng) {
          existing.marker.setLatLng([pin.lat, pin.lng]);
        }
        applyPinState(existing.marker, pin, isSelected, isHovered);
        existing.marker.setTooltipContent(tooltipText);
        continue;
      }

      const marker = L.marker([pin.lat, pin.lng], {
        icon: makePinIcon(pin, isSelected, isHovered),
        keyboard: false,
        zIndexOffset: isSelected ? 600 : isHovered ? 500 : 300,
      }).addTo(layer);

      marker.bindTooltip(tooltipText, { direction: 'top', offset: [0, -10] });

      const el = marker.getElement()?.querySelector('.rm-explore-pin') as HTMLElement | null;

      const onPinClick = (ev?: L.LeafletMouseEvent) => {
        if (ev) L.DomEvent.stopPropagation(ev);
        setClusterChooser(null);
        setChooserSelectedId('');
        const latestPin = pinMarkersRef.current.get(pinId)?.pin ?? pin;
        onSelectPinRef.current(latestPin);
      };
      const onMouseOver = () => onHoverPinRef.current?.(pinId);
      const onMouseOut = () => {
        if (hoveredRouteIdRef.current === pinId && document.activeElement !== el) {
          onHoverPinRef.current?.(null);
        }
      };

      marker.on('click', onPinClick);
      marker.on('mouseover', onMouseOver);
      marker.on('mouseout', onMouseOut);

      let cleanupDom = () => {};
      if (el) {
        const onKey = (e: KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onPinClick();
          }
        };
        const onFocus = () => {
          if (!marker.isTooltipOpen()) marker.openTooltip();
          onHoverPinRef.current?.(pinId);
        };
        const onBlur = () => {
          if (marker.isTooltipOpen()) marker.closeTooltip();
          if (hoveredRouteIdRef.current === pinId) {
            onHoverPinRef.current?.(null);
          }
        };
        el.addEventListener('keydown', onKey);
        el.addEventListener('focus', onFocus);
        el.addEventListener('blur', onBlur);
        cleanupDom = () => {
          el.removeEventListener('keydown', onKey);
          el.removeEventListener('focus', onFocus);
          el.removeEventListener('blur', onBlur);
        };
      }

      pinMarkersRef.current.set(pinId, {
        marker,
        pin,
        cleanup: () => {
          marker.off('click', onPinClick);
          marker.off('mouseover', onMouseOver);
          marker.off('mouseout', onMouseOut);
          cleanupDom();
        },
      });
    }

    // Remove pins no longer present in the current cluster set.
    for (const [id, entry] of pinMarkersRef.current) {
      if (!nextPinIds.has(id)) {
        entry.cleanup();
        layer.removeLayer(entry.marker);
        pinMarkersRef.current.delete(id);
      }
    }

    // Keep focus on the map container if the focused cluster or pin disappeared.
    const focusLost = !document.activeElement || !mapContainer.contains(document.activeElement);
    if (focusLost && (wasFocusOnCluster || (focusedPinId && !nextPinIds.has(focusedPinId)))) {
      mapContainer.focus({ preventScroll: true });
    }
  }, [clusters]);

  // Update pin appearance, z-order and aria-pressed in place only for changed pins.
  useEffect(() => {
    const prevSelected = prevSelectedPinIdRef.current;
    const prevHovered = prevHoveredPinIdRef.current;
    prevSelectedPinIdRef.current = selectedRouteId;
    prevHoveredPinIdRef.current = hoveredRouteId;

    const changedIds = new Set<string>();
    if (prevSelected && prevSelected !== selectedRouteId) changedIds.add(prevSelected);
    if (selectedRouteId && selectedRouteId !== prevSelected) changedIds.add(selectedRouteId);
    if (prevHovered && prevHovered !== hoveredRouteId) changedIds.add(prevHovered);
    if (hoveredRouteId && hoveredRouteId !== prevHovered) changedIds.add(hoveredRouteId);

    for (const id of changedIds) {
      const entry = pinMarkersRef.current.get(id);
      if (!entry) continue;
      applyPinState(
        entry.marker,
        entry.pin,
        id === selectedRouteId,
        id === hoveredRouteId,
      );
    }
  }, [selectedRouteId, hoveredRouteId]);

  // Update tooltip distance labels in place when distance unit changes.
  useEffect(() => {
    for (const entry of pinMarkersRef.current.values()) {
      const tooltipText = `${escapeHtml(normalizeDisplayText(entry.pin.title))} · ${escapeHtml(formatDistance(entry.pin.distanceKm, distanceUnit))}`;
      entry.marker.setTooltipContent(tooltipText);
    }
  }, [distanceUnit]);

  const selectedPin = useMemo(
    () => (selectedRouteId ? pins.find((p) => p.id === selectedRouteId) ?? null : null),
    [pins, selectedRouteId],
  );

  // Restore focus to the map preview "Open route" link once after Back navigation.
  useEffect(() => {
    if (!previewFocusRequest) return;
    if (handledPreviewFocusSeqRef.current === previewFocusRequest.seq) return;
    if (!selectedPin || selectedPin.id !== previewFocusRequest.routeId) return;
    const linkEl = previewLinkRef.current;
    if (!linkEl) return;
    handledPreviewFocusSeqRef.current = previewFocusRequest.seq;
    linkEl.focus({ preventScroll: true });
  }, [previewFocusRequest, selectedPin]);

  // Move focus to the preview "Open route" link after selecting a route from the cluster chooser.
  useEffect(() => {
    const targetId = focusPreviewAfterChooserRef.current;
    if (!targetId || !selectedPin || selectedPin.id !== targetId) return;
    const linkEl = previewLinkRef.current;
    if (!linkEl) return;
    focusPreviewAfterChooserRef.current = null;
    linkEl.focus({ preventScroll: true });
  }, [selectedPin]);

  const showChooser = Boolean(clusterChooser && chooserPins.length >= 2);

  const handleConfirmClusterChoice = useCallback((e: React.FormEvent) => {
    e.preventDefault();
    const chosen = chooserPins.find((p) => p.id === effectiveChooserSelectedId) ?? chooserPins[0];
    if (!chosen) {
      closeClusterChooser(true);
      return;
    }
    setClusterChooser(null);
    setChooserSelectedId('');
    focusPreviewAfterChooserRef.current = chosen.id;
    onSelectPinRef.current(chosen);
  }, [chooserPins, closeClusterChooser, effectiveChooserSelectedId]);

  const showSearchAreaBtn = hasUserMoved && shouldShowSearchArea(viewportBounds, activeBounds);

  const handleSearchAreaClick = () => {
    const bounds = mapRef.current ? readLeafletBounds(mapRef.current) : viewportBounds;
    if (!bounds) return;
    setHasUserMoved(false);
    onSearchArea(bounds);
  };

  const handleClearAreaClick = () => {
    setHasUserMoved(false);
    onClearArea();
  };

  return (
    <section
      className="explore-map-frame"
      aria-label="Explore route map"
      onKeyDown={handleKeyDownRegion}
    >
      <div className="explore-map-canvas">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />

        <div className="explore-map-top-bar">
          {showSearchAreaBtn && (
            <button
              type="button"
              className="explore-search-area-btn"
              onClick={handleSearchAreaClick}
              disabled={loading}
            >
              <Search size={14} aria-hidden="true" />
              <span>{loading ? 'Searching…' : 'Search this area'}</span>
            </button>
          )}
          {activeBounds && (
            <button
              type="button"
              className="explore-clear-area-btn"
              onClick={handleClearAreaClick}
            >
              <X size={13} aria-hidden="true" />
              <span>Clear area</span>
            </button>
          )}
        </div>

        {showChooser && (
          <div
            className="explore-cluster-chooser"
            role="dialog"
            aria-modal="false"
            aria-labelledby={chooserHeadingId}
          >
            <div className="explore-cluster-chooser-header">
              <h3 id={chooserHeadingId} className="explore-pin-preview-title">
                {chooserPins.length} routes at this point
              </h3>
              <button
                type="button"
                className="icon-btn"
                onClick={() => closeClusterChooser(true)}
                aria-label="Close route chooser"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <form className="explore-cluster-chooser-controls" onSubmit={handleConfirmClusterChoice}>
              <label htmlFor={chooserSelectId} className="explore-cluster-sr-label">
                Choose a route at this starting point
              </label>
              <select
                id={chooserSelectId}
                ref={chooserSelectRef}
                className="explore-cluster-select"
                value={effectiveChooserSelectedId}
                onChange={(e) => setChooserSelectedId(e.target.value)}
              >
                {chooserPins.map((pin) => {
                  const surfaceLabel = pin.surface.charAt(0).toUpperCase() + pin.surface.slice(1);
                  return (
                    <option key={pin.id} value={pin.id}>
                      {`${normalizeDisplayText(pin.title)} — ${surfaceLabel} · ${formatDistance(pin.distanceKm, distanceUnit)}`}
                    </option>
                  );
                })}
              </select>
              <button type="submit" className="btn btn-primary btn-sm">
                Show
              </button>
            </form>
          </div>
        )}

        {!showChooser && selectedPin && (
          <div className="explore-pin-preview" role="region" aria-label="Selected route preview">
            <div style={{ minWidth: 0, flex: '1 1 180px' }}>
              <h3 className="explore-pin-preview-title">{normalizeDisplayText(selectedPin.title)}</h3>
              <div className="explore-pin-preview-meta tabular">
                <span>{formatDistance(selectedPin.distanceKm, distanceUnit)}</span>
                <span style={{ textTransform: 'capitalize' }}>{selectedPin.surface}</span>
                <span>Score {selectedPin.score}</span>
                {selectedPin.distanceFromUserKm !== null && (
                  <span>{formatDistance(selectedPin.distanceFromUserKm, distanceUnit, 0)} away</span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
              <Link
                ref={previewLinkRef}
                to={`/routes/${selectedPin.id}`}
                className="btn btn-primary btn-sm"
                onClickCapture={(e) => {
                  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  onPreviewLinkClick?.(selectedPin);
                }}
              >
                Open route
              </Link>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onSelectPin(null)}
                aria-label="Close route preview"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        )}

        {tilesDegraded && !selectedPin && !showChooser && (
          <div className="explore-tile-error-banner" role="status" aria-live="polite">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <AlertTriangle size={14} color="var(--warn)" aria-hidden="true" />
              Map tiles couldn&apos;t load — route markers and the list still work.
            </span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setTileRetryNonce((n) => n + 1)}
            >
              <RefreshCw size={13} aria-hidden="true" />
              Retry tiles
            </button>
          </div>
        )}
      </div>

      <div className="explore-map-footer">
        <div className="explore-legend" aria-label="Surface legend">
          <span className="explore-legend-item">
            <span className="explore-legend-dot" style={{ background: SURFACE_COLORS.paved }} />
            Paved
          </span>
          <span className="explore-legend-item">
            <span className="explore-legend-dot" style={{ background: SURFACE_COLORS.mixed }} />
            Mixed
          </span>
          <span className="explore-legend-item">
            <span className="explore-legend-dot" style={{ background: SURFACE_COLORS.gravel }} />
            Gravel
          </span>
        </div>
        <span className="tabular">
          {pinsTruncated
            ? `Showing ${pins.length} of ${totalMatching} pins — zoom in to narrow`
            : `${pins.length} route${pins.length === 1 ? '' : 's'} pinned`}
        </span>
      </div>
    </section>
  );
}
