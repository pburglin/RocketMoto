import { encodePolyline5 } from './polyline.ts';
import { isValidLatLng, type RouteProvenanceMeta } from './routeConfidence.ts';
import type { LatLng } from '../types.ts';

export const ELEVATION_SOURCE =
  'Mapzen Terrain Tiles · USGS 3DEP terrain estimate · December 2026';
export const ELEVATION_SOURCE_URL =
  'https://github.com/tilezen/joerd/blob/master/docs/attribution.md';

const MIN_SAMPLES = 2;
const MAX_SAMPLES = 10_000;
const MAX_SPACING_KM = 0.251;
const MAX_GRADE_RATIO = 0.15;
const METERS_PER_FOOT = 0.3048;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export type TerrainFallbackEntry = readonly [hash: string, elevationsFt: readonly number[]];
export type TerrainFallbackMap = Readonly<Record<string, TerrainFallbackEntry>>;

function bytesToLowerHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Pure validator/resolver for bundled terrain fallback mappings.
 * Verifies abort state, coordinate validity, finite route distance,
 * sample count/integer constraints, spacing <= 0.251 km, max adjacent
 * elevation change <= 15% of spacing, and SHA-256 of UTF-8 encodePolyline5(geometry).
 * Fails closed to null on any invalid, stale, or unavailable input.
 */
export async function resolveTerrainFallback(
  data: unknown,
  routeId: string,
  geometry: LatLng[],
  distanceKm: number,
  signal: AbortSignal,
): Promise<RouteProvenanceMeta | null> {
  if (signal?.aborted) return null;
  if (typeof routeId !== 'string' || !routeId.trim()) return null;
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!Object.prototype.hasOwnProperty.call(data, routeId)) return null;

  const entry = (data as Record<string, unknown>)[routeId];
  if (!Array.isArray(entry) || entry.length !== 2) return null;

  const [expectedHash, samples] = entry;
  if (typeof expectedHash !== 'string' || !SHA256_HEX_RE.test(expectedHash)) {
    return null;
  }

  if (!Array.isArray(samples) || samples.length < MIN_SAMPLES || samples.length > MAX_SAMPLES) {
    return null;
  }

  const intervals = samples.length - 1;
  const spacingKm = distanceKm / intervals;
  if (!Number.isFinite(spacingKm) || spacingKm <= 0 || spacingKm > MAX_SPACING_KM) {
    return null;
  }

  const maxDeltaMeters = spacingKm * 1000 * MAX_GRADE_RATIO;
  let prevEle: number | null = null;
  for (let i = 0; i < samples.length; i += 1) {
    const ele = samples[i];
    if (typeof ele !== 'number' || !Number.isFinite(ele) || !Number.isInteger(ele)) {
      return null;
    }
    if (prevEle !== null) {
      const deltaMeters = Math.abs(ele - prevEle) * METERS_PER_FOOT;
      if (deltaMeters > maxDeltaMeters) {
        return null;
      }
    }
    prevEle = ele;
  }

  if (!Array.isArray(geometry) || geometry.length < 2) return null;
  for (let i = 0; i < geometry.length; i += 1) {
    if (!isValidLatLng(geometry[i])) return null;
  }

  const subtle = globalThis.crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;

  const encoded = encodePolyline5(geometry);
  if (!encoded) return null;

  try {
    if (signal?.aborted) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(encoded));
    if (signal?.aborted) return null;
    const actualHash = bytesToLowerHex(digest);
    if (actualHash !== expectedHash) return null;
  } catch {
    return null;
  }

  const elevationProfile = (samples as readonly number[]).map((elevationFt, index) => ({
    distanceKm:
      index === 0 ? 0 : index === samples.length - 1 ? distanceKm : (distanceKm * index) / intervals,
    elevationFt,
  }));

  return {
    sources: [ELEVATION_SOURCE_URL],
    elevationProfile,
    elevationSource: ELEVATION_SOURCE,
    elevationSourceUrl: ELEVATION_SOURCE_URL,
  };
}

/**
 * Lazily loads bundled terrain elevation fallback data for a public route ID.
 * Performs no external network requests and never transmits route IDs.
 * Fails closed to null when unavailable, missing, stale, invalid, or aborted.
 */
export async function loadTerrainFallback(
  routeId: string,
  geometry: LatLng[],
  distanceKm: number,
  signal: AbortSignal,
): Promise<RouteProvenanceMeta | null> {
  if (signal?.aborted || typeof routeId !== 'string' || !routeId.trim()) {
    return null;
  }

  try {
    const first = geometry?.[0];
    if (!first || first.lat <= 24 || first.lat >= 49 || first.lng <= -125 || first.lng >= -67) return null;
    const { default: data } = await import('../data/terrain.json');
    if (signal.aborted) return null;
    return await resolveTerrainFallback(data, routeId, geometry, distanceKm, signal);
  } catch {
    return null;
  }
}
