import { IGN_ELEVATION_SOURCE } from './terrainEstimate.ts';
import { encodePolyline5 } from './polyline.ts';
import { isValidLatLng, type RouteProvenanceMeta } from './routeConfidence.ts';
import type { LatLng } from '../types.ts';

export const ELEVATION_SOURCE =
  'Mapzen Terrain Tiles · USGS 3DEP terrain estimate · December 2026';
export const ELEVATION_SOURCE_URL =
  'https://github.com/tilezen/joerd/blob/master/docs/attribution.md';

export const THREE_DEP_SOURCE_TAG = '3dep';
export const THREE_DEP_ELEVATION_SOURCE =
  'USGS 3DEP · 1/3 arc-second terrain estimate · December 2026';
export const THREE_DEP_ELEVATION_SOURCE_URL =
  'https://www.usgs.gov/3d-elevation-program';

export const IGN_SOURCE_TAG = 'ign-bdtopo';
export { IGN_ELEVATION_SOURCE };
export const IGN_ELEVATION_SOURCE_URL =
  'https://www.data.gouv.fr/datasets/bd-topo-r';

export const WORLD_SOURCE_PREFIX = 'world:';
const WORLD_SOURCE_CREDITS = [
  [
    'eudem',
    'Produced using Copernicus data and information funded by the European Union - EU-DEM layers',
  ],
  ['srtm', 'USGS SRTM'],
  ['gmted', 'USGS GMTED2010'],
  ['etopo', 'NOAA ETOPO1'],
  ['uk_lidar', 'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved.'],
  ['ned', 'USGS 3DEP (NED)'],
  ['arcticdem', 'ArcticDEM · Polar Geospatial Center (NSF-OPP awards 1043681, 1559691, 1542736, 1810976 and 2129685)'],
] as const;

const MIN_SAMPLES = 2;
const MAX_SAMPLES = 10_000;
const MAX_SPACING_KM = 0.251;
const MAX_GRADE_RATIO = 0.15;
const METERS_PER_FOOT = 0.3048;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export type WorldTerrainSourceTag = `${typeof WORLD_SOURCE_PREFIX}${string}`;
export type TerrainFallbackSourceTag =
  | typeof THREE_DEP_SOURCE_TAG
  | typeof IGN_SOURCE_TAG
  | WorldTerrainSourceTag;
export type TerrainFallbackEntry =
  | readonly [hash: string, elevationsFt: readonly number[]]
  | readonly [hash: string, elevationsFt: readonly number[], sourceTag: TerrainFallbackSourceTag];
export type TerrainFallbackMap = Readonly<Record<string, TerrainFallbackEntry>>;

function formatWorldElevationSource(sourceTag: unknown): string | null {
  if (typeof sourceTag !== 'string' || !sourceTag.startsWith(WORLD_SOURCE_PREFIX)) {
    return null;
  }
  const rawParts = sourceTag.slice(WORLD_SOURCE_PREFIX.length).split(',');
  if (rawParts.length === 0) return null;

  const credits: string[] = [];
  let lastIndex = -1;
  for (const part of rawParts) {
    const idx = WORLD_SOURCE_CREDITS.findIndex(([key]) => key === part);
    if (idx <= lastIndex) return null;
    lastIndex = idx;
    credits.push(WORLD_SOURCE_CREDITS[idx][1]);
  }
  return `Mapzen Terrain Tiles · estimate · ${credits.join(', ')}`;
}

export function isWorldTerrainTag(sourceTag: unknown): sourceTag is WorldTerrainSourceTag {
  return formatWorldElevationSource(sourceTag) !== null;
}

export function hasWorldTerrainEntry(data: unknown, routeId: string): boolean {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (!Object.prototype.hasOwnProperty.call(data, routeId)) return false;
  const entry = (data as Record<string, unknown>)[routeId];
  return Array.isArray(entry) && entry.length === 3 && isWorldTerrainTag(entry[2]);
}

function isInUsTerrainBounds(point: LatLng | undefined): boolean {
  return Boolean(
    point &&
      point.lat > 24 &&
      point.lat < 49 &&
      point.lng > -125 &&
      point.lng < -67,
  );
}

export function isTerrainFallbackEligible(
  data: unknown,
  routeId: string,
  geometry: readonly LatLng[],
): boolean {
  if (!Array.isArray(geometry) || geometry.length < 2 || !geometry[0]) return false;
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  if (!Object.prototype.hasOwnProperty.call(data, routeId)) return false;
  const entry = (data as Record<string, unknown>)[routeId];
  if (!Array.isArray(entry)) return false;
  if (entry.length === 2 || (entry.length === 3 && entry[2] === THREE_DEP_SOURCE_TAG)) {
    return isInUsTerrainBounds(geometry[0]);
  }
  if (entry.length === 3 && entry[2] === IGN_SOURCE_TAG) {
    // Metropolitan France, including Corsica.
    for (const point of geometry) {
      if (!isValidLatLng(point) || point.lat < 41 || point.lat > 51.5 ||
          point.lng < -5.5 || point.lng > 10) return false;
    }
    return true;
  }
  return hasWorldTerrainEntry(data, routeId);
}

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
  if (!Array.isArray(entry) || (entry.length !== 2 && entry.length !== 3)) return null;

  const [expectedHash, samples, sourceTag] = entry;
  let elevationSource = ELEVATION_SOURCE;
  let elevationSourceUrl = ELEVATION_SOURCE_URL;
  if (entry.length === 3) {
    if (sourceTag === THREE_DEP_SOURCE_TAG) {
      elevationSource = THREE_DEP_ELEVATION_SOURCE;
      elevationSourceUrl = THREE_DEP_ELEVATION_SOURCE_URL;
    } else if (sourceTag === IGN_SOURCE_TAG) {
      elevationSource = IGN_ELEVATION_SOURCE;
      elevationSourceUrl = IGN_ELEVATION_SOURCE_URL;
    } else {
      const worldSource = formatWorldElevationSource(sourceTag);
      if (!worldSource) return null;
      elevationSource = worldSource;
      elevationSourceUrl = ELEVATION_SOURCE_URL;
    }
  }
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
    sources: [elevationSourceUrl],
    elevationProfile,
    elevationSource,
    elevationSourceUrl,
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
    if (!first) return null;
    const { default: data } = await import('../data/terrain.json');
    if (signal.aborted) return null;
    if (!isTerrainFallbackEligible(data, routeId, geometry)) return null;
    return await resolveTerrainFallback(data, routeId, geometry, distanceKm, signal);
  } catch {
    return null;
  }
}
