import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  distanceUnit: DistanceUnit;
  theme: ThemeMode;
  loading?: boolean;
  onSelectPin: (pin: ExploreMapPin | null) => void;
  onHoverPin?: (routeId: string | null) => void;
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
  return L.divIcon({
    className: 'rm-explore-pin-icon',
    html: `<span class="${cls}" style="background:${color};" role="button" tabindex="0" aria-label="${label}" aria-pressed="${isSelected}"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function makeClusterIcon(count: number): L.DivIcon {
  const size = count >= 100 ? 44 : count >= 25 ? 38 : 34;
  const fontSize = count >= 100 ? 15 : 14;
  const label = escapeHtml(`Cluster of ${count} routes. Activate to zoom in.`);
  return L.divIcon({
    className: 'rm-explore-cluster-icon',
    html: `<span class="rm-explore-cluster" style="width:${size}px;height:${size}px;font-size:${fontSize}px;" role="button" tabindex="0" aria-label="${label}">${count}</span>`,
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
  distanceUnit,
  theme,
  loading = false,
  onSelectPin,
  onHoverPin,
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

  const isProgrammaticMoveRef = useRef(false);
  const tileErrorCountRef = useRef(0);
  const tileSuccessCountRef = useRef(0);
  const [tileRetryNonce, setTileRetryNonce] = useState(0);
  const [tilesDegraded, setTilesDegraded] = useState(false);

  const [zoom, setZoom] = useState<number>(() => clampZoom(initialZoom ?? EXPLORE_DEFAULT_ZOOM));
  const [viewportBounds, setViewportBounds] = useState<ExploreBounds | null>(activeBounds);
  const [hasUserMoved, setHasUserMoved] = useState(false);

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
      zoomAnimation: !prefersReducedMotion(),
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
    const onMapClick = () => onSelectPinRef.current(null);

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
        animate: !prefersReducedMotion(),
      });
    } catch {
      // Ignore unmount races.
    } finally {
      window.setTimeout(() => {
        isProgrammaticMoveRef.current = false;
      }, 250);
    }
  }, [focusRequest]);

  // Escape clears selected preview card when map region has focus.
  const handleKeyDownRegion = useCallback((e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && selectedRouteId) {
      e.stopPropagation();
      onSelectPinRef.current(null);
    }
  }, [selectedRouteId]);

  const clusters = useMemo(
    () => computeMapClusters(pins, zoom),
    [pins, zoom],
  );

  // Render clustered markers and single route pins with full keyboard support.
  useEffect(() => {
    const map = mapRef.current;
    const layer = clusterLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const cleanups: Array<() => void> = [];

    for (const item of clusters) {
      if (item.kind === 'cluster') {
        const marker = L.marker([item.lat, item.lng], {
          icon: makeClusterIcon(item.count),
          keyboard: false,
          zIndexOffset: 200,
        }).addTo(layer);

        const zoomIntoCluster = (ev?: L.LeafletMouseEvent) => {
          if (ev) L.DomEvent.stopPropagation(ev);
          const padded = padBounds(item.bounds, 0.25);
          const nextZoom = Math.min(EXPLORE_MAX_ZOOM, clampZoom(map.getZoom()) + 2);
          isProgrammaticMoveRef.current = true;
          try {
            if (Math.abs(item.bounds.north - item.bounds.south) < 0.002 && Math.abs(item.bounds.east - item.bounds.west) < 0.002) {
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

        marker.on('click', zoomIntoCluster);
        cleanups.push(() => marker.off('click', zoomIntoCluster));

        const el = marker.getElement()?.querySelector('.rm-explore-cluster') as HTMLElement | null;
        if (el) {
          const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              zoomIntoCluster();
            }
          };
          el.addEventListener('keydown', onKey);
          cleanups.push(() => el.removeEventListener('keydown', onKey));
        }
        continue;
      }

      const pin = item.pin!;
      const isSelected = pin.id === selectedRouteId;
      const isHovered = pin.id === hoveredRouteId;
      const marker = L.marker([pin.lat, pin.lng], {
        icon: makePinIcon(pin, isSelected, isHovered),
        keyboard: false,
        zIndexOffset: isSelected ? 600 : isHovered ? 500 : 300,
      }).addTo(layer);

      const tooltipText = `${escapeHtml(normalizeDisplayText(pin.title))} · ${escapeHtml(formatDistance(pin.distanceKm, distanceUnit))}`;
      marker.bindTooltip(tooltipText, { direction: 'top', offset: [0, -10] });

      const onPinClick = (ev?: L.LeafletMouseEvent) => {
        if (ev) L.DomEvent.stopPropagation(ev);
        onSelectPinRef.current(pin);
      };
      const onMouseOver = () => onHoverPinRef.current?.(pin.id);
      const onMouseOut = () => onHoverPinRef.current?.(null);

      marker.on('click', onPinClick);
      marker.on('mouseover', onMouseOver);
      marker.on('mouseout', onMouseOut);
      cleanups.push(() => {
        marker.off('click', onPinClick);
        marker.off('mouseover', onMouseOver);
        marker.off('mouseout', onMouseOut);
      });

      const el = marker.getElement()?.querySelector('.rm-explore-pin') as HTMLElement | null;
      if (el) {
        const onKey = (e: KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            e.stopPropagation();
            onPinClick();
          }
        };
        const onFocus = () => {
          marker.openTooltip();
          onHoverPinRef.current?.(pin.id);
        };
        const onBlur = () => {
          marker.closeTooltip();
          onHoverPinRef.current?.(null);
        };
        el.addEventListener('keydown', onKey);
        el.addEventListener('focus', onFocus);
        el.addEventListener('blur', onBlur);
        cleanups.push(() => {
          el.removeEventListener('keydown', onKey);
          el.removeEventListener('focus', onFocus);
          el.removeEventListener('blur', onBlur);
        });
      }
    }

    return () => {
      for (const fn of cleanups) fn();
      layer.clearLayers();
    };
  }, [clusters, selectedRouteId, hoveredRouteId, distanceUnit]);

  const selectedPin = useMemo(
    () => (selectedRouteId ? pins.find((p) => p.id === selectedRouteId) ?? null : null),
    [pins, selectedRouteId],
  );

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

        {selectedPin && (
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
              <Link to={`/routes/${selectedPin.id}`} className="btn btn-primary btn-sm">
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

        {tilesDegraded && !selectedPin && (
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
