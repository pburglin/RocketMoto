import { reviewedRoutePins } from '../data/reviewedRoutePins.ts';
import { encodePolyline5 } from './polyline.ts';
import { isValidLatLng } from './routeConfidence.ts';
import type { LatLng } from '../types.ts';

interface ReviewedMapPinConfig {
  readonly hash: string;
  readonly indexes: readonly number[];
}

const REVIEWED_MAP_PIN_CONFIGS: Readonly<Record<string, ReviewedMapPinConfig>> = {
  ...reviewedRoutePins,
  // Walker Lake
  '5b6ee717-b444-4fa3-8f52-ac7cc63f9fa0': {
    hash: 'ad8fc00eb76ad85520e4ddd3e556fca9cd80c2eaca57d840a602fc932dd58334',
    indexes: [0, 109, 308],
  },
  // New Castle
  'f6ffc1a9-918d-4cfa-8b84-70430e39105e': {
    hash: '639bc21573c40bcd0072de45a289cbdcdc24b8cd983aa1909e67bd4050aa42d7',
    indexes: [0, 42, 1027, 1196, 1228, 1898],
  },
  // Rucker
  'faefa0a0-4de3-4d1a-875a-3e5e5652add2': {
    hash: 'b829ff453fe58839ba2c30b6fa0aeda50cea66919bee6a72b28c0f6a8013273b',
    indexes: [0, 227, 694, 1240, 2326],
  },
};

function bytesToLowerHex(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

/**
 * Resolves reviewed map pin coordinates for known public routes whose exact
 * original polyline5 geometry matches the recorded lowercase SHA-256 digest.
 * Returns fresh coordinate copies in stored index order, or null on any mismatch,
 * unknown ID, invalid geometry, abort, or unavailable Web Crypto. Never throws.
 */
export async function resolveReviewedMapPins(
  routeId: string,
  geometry: LatLng[],
  signal?: AbortSignal,
): Promise<LatLng[] | null> {
  try {
    if (signal?.aborted) return null;
    if (typeof routeId !== 'string' || !routeId) return null;
    if (!Object.prototype.hasOwnProperty.call(REVIEWED_MAP_PIN_CONFIGS, routeId)) {
      return null;
    }

    const config = REVIEWED_MAP_PIN_CONFIGS[routeId];
    if (!Array.isArray(geometry) || geometry.length === 0) return null;

    for (let i = 0; i < config.indexes.length; i += 1) {
      const idx = config.indexes[i];
      if (!Number.isInteger(idx) || idx < 0 || idx >= geometry.length) {
        return null;
      }
    }

    for (let i = 0; i < geometry.length; i += 1) {
      if (!isValidLatLng(geometry[i])) return null;
    }

    const subtle = globalThis.crypto?.subtle;
    if (!subtle || typeof subtle.digest !== 'function') return null;

    const encoded = encodePolyline5(geometry);
    if (!encoded) return null;

    if (signal?.aborted) return null;
    const digest = await subtle.digest('SHA-256', new TextEncoder().encode(encoded));
    if (signal?.aborted) return null;

    if (bytesToLowerHex(digest) !== config.hash) return null;

    return config.indexes.map((idx) => ({
      lat: geometry[idx].lat,
      lng: geometry[idx].lng,
    }));
  } catch {
    return null;
  }
}
