import type { LatLng, SurfaceType } from '../types.ts';

export interface ExploreBounds {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface ExploreMapPin {
  id: string;
  title: string;
  lat: number;
  lng: number;
  surface: SurfaceType;
  distanceKm: number;
  score: number;
  distanceFromUserKm: number | null;
  isCompleted: boolean;
  isBookmarked: boolean;
}

export interface ExploreCluster {
  id: string;
  kind: 'cluster' | 'pin';
  lat: number;
  lng: number;
  count: number;
  pin?: ExploreMapPin;
  pinIds: string[];
  bounds: ExploreBounds;
}

export type ExploreViewMode = 'split' | 'list' | 'map';

export const DEFAULT_CLUSTER_CELL_PX = 56;
export const DEFAULT_CLUSTER_DISABLE_ZOOM = 13;
export const EXPLORE_MIN_ZOOM = 2;
export const EXPLORE_MAX_ZOOM = 18;
export const EXPLORE_DEFAULT_CENTER: LatLng = { lat: 33.95, lng: -112.1 };
export const EXPLORE_DEFAULT_ZOOM = 7;

export function clampLat(lat: number): number {
  return Math.max(-85.05112878, Math.min(85.05112878, lat));
}

export function clampLng(lng: number): number {
  return Math.max(-180, Math.min(180, lng));
}

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return EXPLORE_DEFAULT_ZOOM;
  return Math.max(EXPLORE_MIN_ZOOM, Math.min(EXPLORE_MAX_ZOOM, Math.round(zoom)));
}

export function isValidLatLng(point: unknown): point is LatLng {
  if (!point || typeof point !== 'object') return false;
  const p = point as Partial<LatLng>;
  return (
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  );
}

export function isValidBounds(value: unknown): value is ExploreBounds {
  if (!value || typeof value !== 'object') return false;
  const b = value as Partial<ExploreBounds>;
  return (
    typeof b.south === 'number' &&
    typeof b.west === 'number' &&
    typeof b.north === 'number' &&
    typeof b.east === 'number' &&
    Number.isFinite(b.south) &&
    Number.isFinite(b.west) &&
    Number.isFinite(b.north) &&
    Number.isFinite(b.east) &&
    Math.abs(b.south) <= 90 &&
    Math.abs(b.north) <= 90 &&
    Math.abs(b.west) <= 180 &&
    Math.abs(b.east) <= 180 &&
    b.south < b.north &&
    b.west !== b.east
  );
}

export function normalizeBounds(bounds: ExploreBounds): ExploreBounds | null {
  const south = Math.max(-90, Math.min(90, bounds.south));
  const north = Math.max(-90, Math.min(90, bounds.north));
  const west = Math.max(-180, Math.min(180, bounds.west));
  const east = Math.max(-180, Math.min(180, bounds.east));
  const next: ExploreBounds = { south, west, north, east };
  return isValidBounds(next) ? next : null;
}

/**
 * Membership check supporting both standard boxes and antimeridian-crossing boxes (west > east).
 */
export function isPointInBounds(lat: number, lng: number, bounds: ExploreBounds): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isValidBounds(bounds)) return false;
  if (lat < bounds.south || lat > bounds.north) return false;
  if (bounds.west <= bounds.east) {
    return lng >= bounds.west && lng <= bounds.east;
  }
  return lng >= bounds.west || lng <= bounds.east;
}

export function boundsEqual(
  a: ExploreBounds | null | undefined,
  b: ExploreBounds | null | undefined,
  epsilon = 5e-4,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return (
    Math.abs(a.south - b.south) <= epsilon &&
    Math.abs(a.west - b.west) <= epsilon &&
    Math.abs(a.north - b.north) <= epsilon &&
    Math.abs(a.east - b.east) <= epsilon
  );
}

export function padBounds(bounds: ExploreBounds, fraction = 0.08): ExploreBounds {
  const latSpan = Math.max(0.01, bounds.north - bounds.south);
  const lngSpan = bounds.west <= bounds.east
    ? Math.max(0.01, bounds.east - bounds.west)
    : Math.max(0.01, 360 - (bounds.west - bounds.east));
  const latPad = latSpan * fraction;
  const lngPad = lngSpan * fraction;
  return {
    south: Math.max(-90, bounds.south - latPad),
    north: Math.min(90, bounds.north + latPad),
    west: clampLng(bounds.west - lngPad),
    east: clampLng(bounds.east + lngPad),
  };
}

export function formatBoundsParam(bounds: ExploreBounds): string {
  return [bounds.south, bounds.west, bounds.north, bounds.east]
    .map((n) => n.toFixed(4))
    .join(',');
}

export function parseBoundsParam(raw: string | null | undefined): ExploreBounds | null {
  if (!raw || typeof raw !== 'string') return null;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  return normalizeBounds({
    south: parts[0],
    west: parts[1],
    north: parts[2],
    east: parts[3],
  });
}

export function boundsFromPins(pins: Pick<ExploreMapPin, 'lat' | 'lng'>[]): ExploreBounds | null {
  if (pins.length === 0) return null;
  let south = Number.POSITIVE_INFINITY;
  let north = Number.NEGATIVE_INFINITY;
  let west = Number.POSITIVE_INFINITY;
  let east = Number.NEGATIVE_INFINITY;
  for (const p of pins) {
    if (!Number.isFinite(p.lat) || !Number.isFinite(p.lng)) continue;
    if (p.lat < south) south = p.lat;
    if (p.lat > north) north = p.lat;
    if (p.lng < west) west = p.lng;
    if (p.lng > east) east = p.lng;
  }
  if (!Number.isFinite(south)) return null;
  if (south === north) {
    south = Math.max(-90, south - 0.05);
    north = Math.min(90, north + 0.05);
  }
  if (west === east) {
    west = Math.max(-180, west - 0.05);
    east = Math.min(180, east + 0.05);
  }
  return normalizeBounds({ south, west, north, east });
}

export function dedupeMapPins(
  existing: ExploreMapPin[],
  incoming: ExploreMapPin[],
): ExploreMapPin[] {
  if (incoming.length === 0) return existing;
  const seen = new Set<string>(existing.map((p) => p.id));
  const merged = [...existing];
  for (const pin of incoming) {
    if (!seen.has(pin.id)) {
      seen.add(pin.id);
      merged.push(pin);
    }
  }
  return merged;
}

function latLngToWorldPx(lat: number, lng: number, zoom: number): { x: number; y: number } {
  const scale = 256 * Math.pow(2, zoom);
  const clamped = clampLat(lat);
  const sinLat = Math.sin((clamped * Math.PI) / 180);
  const x = ((lng + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/**
 * Deterministic O(N) Web Mercator grid clustering suitable for 10k+ pins.
 * At or above `disableAtZoom`, only exact/nearly-identical positions stay grouped.
 */
export function computeMapClusters(
  pins: ExploreMapPin[],
  zoom: number,
  options?: {
    cellSizePx?: number;
    disableAtZoom?: number;
    viewportBounds?: ExploreBounds | null;
  },
): ExploreCluster[] {
  if (pins.length === 0) return [];
  const safeZoom = clampZoom(zoom);
  const disableAtZoom = options?.disableAtZoom ?? DEFAULT_CLUSTER_DISABLE_ZOOM;
  const cellSizePx = safeZoom >= disableAtZoom
    ? 6
    : Math.max(24, Math.trunc(options?.cellSizePx ?? DEFAULT_CLUSTER_CELL_PX));
  const viewport = options?.viewportBounds && isValidBounds(options.viewportBounds)
    ? options.viewportBounds
    : null;

  interface Bucket {
    pins: ExploreMapPin[];
    sumLat: number;
    sumLng: number;
    minLat: number;
    maxLat: number;
    minLng: number;
    maxLng: number;
  }

  const buckets = new Map<string, Bucket>();

  for (const pin of pins) {
    if (!Number.isFinite(pin.lat) || !Number.isFinite(pin.lng)) continue;
    if (viewport && !isPointInBounds(pin.lat, pin.lng, viewport)) continue;
    const { x, y } = latLngToWorldPx(pin.lat, pin.lng, safeZoom);
    const key = `${Math.floor(x / cellSizePx)}:${Math.floor(y / cellSizePx)}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        pins: [],
        sumLat: 0,
        sumLng: 0,
        minLat: pin.lat,
        maxLat: pin.lat,
        minLng: pin.lng,
        maxLng: pin.lng,
      };
      buckets.set(key, bucket);
    }
    bucket.pins.push(pin);
    bucket.sumLat += pin.lat;
    bucket.sumLng += pin.lng;
    if (pin.lat < bucket.minLat) bucket.minLat = pin.lat;
    if (pin.lat > bucket.maxLat) bucket.maxLat = pin.lat;
    if (pin.lng < bucket.minLng) bucket.minLng = pin.lng;
    if (pin.lng > bucket.maxLng) bucket.maxLng = pin.lng;
  }

  const clusters: ExploreCluster[] = [];

  for (const [key, bucket] of buckets.entries()) {
    if (bucket.pins.length === 1) {
      const only = bucket.pins[0];
      clusters.push({
        id: `pin:${only.id}`,
        kind: 'pin',
        lat: only.lat,
        lng: only.lng,
        count: 1,
        pin: only,
        pinIds: [only.id],
        bounds: {
          south: only.lat,
          west: only.lng,
          north: only.lat,
          east: only.lng,
        },
      });
      continue;
    }

    const sortedIds = bucket.pins.map((p) => p.id).sort();
    clusters.push({
      id: `cluster:${safeZoom}:${key}:${sortedIds.length}`,
      kind: 'cluster',
      lat: bucket.sumLat / bucket.pins.length,
      lng: bucket.sumLng / bucket.pins.length,
      count: bucket.pins.length,
      pinIds: sortedIds,
      bounds: {
        south: bucket.minLat,
        west: bucket.minLng,
        north: bucket.maxLat,
        east: bucket.maxLng,
      },
    });
  }

  clusters.sort((a, b) => {
    if (a.kind !== b.kind) return a.kind === 'cluster' ? -1 : 1;
    if (a.lat !== b.lat) return a.lat - b.lat;
    if (a.lng !== b.lng) return a.lng - b.lng;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  return clusters;
}

export function shouldShowSearchArea(
  viewportBounds: ExploreBounds | null,
  activeBounds: ExploreBounds | null,
): boolean {
  if (!viewportBounds || !isValidBounds(viewportBounds)) return false;
  if (!activeBounds) return true;
  return !boundsEqual(viewportBounds, activeBounds, 0.005);
}
