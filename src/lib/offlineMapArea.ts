import type { LatLng } from '../types.ts';

const GOOGLE_MAPS_BASE_URL = 'https://www.google.com/maps/@';
const MAX_MERCATOR_LAT = 85.05112878;
const WORLD_TILE_PX = 256;
// Conservative phone viewport in CSS pixels, leaving margin for Maps chrome and offline selection box.
const PHONE_VIEWPORT_WIDTH_PX = 320;
const PHONE_VIEWPORT_HEIGHT_PX = 480;
const MIN_ZOOM = 1;
const MAX_ZOOM = 15;

function isValidPoint(point: LatLng): boolean {
  return (
    point !== null &&
    typeof point === 'object' &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    point.lat >= -90 &&
    point.lat <= 90 &&
    point.lng >= -180 &&
    point.lng <= 180
  );
}

function normalizeSignedLng(lng: number): number {
  const wrapped = ((((lng + 180) % 360) + 360) % 360) - 180;
  return Object.is(wrapped, -0) ? 0 : wrapped;
}

function normalizeUnsignedLng(lng: number): number {
  return ((lng % 360) + 360) % 360;
}

function clampMercatorLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

function latToMercatorY(lat: number): number {
  const rad = (clampMercatorLat(lat) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
}

function mercatorYToLat(y: number): number {
  const n = Math.PI - 2 * Math.PI * y;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function formatCoord(value: number): string {
  const rounded = Number(value.toFixed(6));
  return String(Object.is(rounded, -0) ? 0 : rounded);
}

function computeLongitudeBounds(points: readonly LatLng[]): { span: number; centerLng: number } {
  const sorted = points.map((p) => normalizeUnsignedLng(p.lng)).sort((a, b) => a - b);
  let largestGap = -1;
  let maxGapIndex = 0;

  for (let i = 0; i < sorted.length; i++) {
    const next = i === sorted.length - 1 ? sorted[0] + 360 : sorted[i + 1];
    const gap = next - sorted[i];
    if (gap > largestGap) {
      largestGap = gap;
      maxGapIndex = i;
    }
  }

  if (largestGap >= 360) {
    return { span: 0, centerLng: normalizeSignedLng(sorted[0]) };
  }

  const arcStart = sorted[(maxGapIndex + 1) % sorted.length];
  const span = 360 - largestGap;
  return { span, centerLng: normalizeSignedLng(arcStart + span / 2) };
}

function computeZoom(latFraction: number, lngFraction: number): number {
  const zoomForLng =
    lngFraction > 0
      ? Math.floor(Math.log2(PHONE_VIEWPORT_WIDTH_PX / (WORLD_TILE_PX * lngFraction)))
      : MAX_ZOOM;
  const zoomForLat =
    latFraction > 0
      ? Math.floor(Math.log2(PHONE_VIEWPORT_HEIGHT_PX / (WORLD_TILE_PX * latFraction)))
      : MAX_ZOOM;

  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.min(zoomForLng, zoomForLat)));
}

/**
 * Builds a Google Maps URL centered on the minimal Web Mercator bounding box of a saved route
 * with a conservative phone zoom level suitable for opening the offline maps area view.
 *
 * Uses only the supplied saved route coordinates; includes no live location or extra metadata.
 */
export function offlineMapAreaUrl(points: readonly LatLng[]): string | null {
  if (!Array.isArray(points) || points.length < 2) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;

  for (const point of points) {
    if (!isValidPoint(point)) return null;
    if (point.lat < minLat) minLat = point.lat;
    if (point.lat > maxLat) maxLat = point.lat;
  }

  const { span: lngSpan, centerLng } = computeLongitudeBounds(points);
  const northY = latToMercatorY(maxLat);
  const southY = latToMercatorY(minLat);
  const latFraction = Math.abs(southY - northY);
  const lngFraction = lngSpan / 360;

  const centerLat = mercatorYToLat((northY + southY) / 2);
  const zoom = computeZoom(latFraction, lngFraction);

  return `${GOOGLE_MAPS_BASE_URL}?api=1&map_action=map&center=${formatCoord(centerLat)},${formatCoord(centerLng)}&zoom=${zoom}`;
}
