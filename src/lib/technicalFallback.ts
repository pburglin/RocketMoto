import { formatDistance } from './geo.ts';
import { encodePolyline5 } from './polyline.ts';
import { isValidLatLng, sanitizeHttpsUrl, type TechnicalSection } from './routeConfidence.ts';
import type { DistanceUnit, LatLng } from '../types.ts';

export const TECHNICAL_SOURCE_URL =
  'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/17';

const SHA256_HEX_RE = /^[0-9a-f]{64}$/;

export interface TechnicalFallbackSection {
  readonly id: string;
  readonly label: string;
  readonly description: string;
  readonly startKm: number;
  readonly endKm: number;
}

export interface TechnicalFallbackEntry {
  readonly hash: string;
  readonly reviewedDistanceKm?: number;
  readonly sourceUrl: string;
  readonly sections: readonly TechnicalFallbackSection[];
}

export type TechnicalFallbackMap = Readonly<Record<string, TechnicalFallbackEntry>>;

export interface ResolvedTechnicalFallback {
  readonly sourceUrl: string;
  readonly sections: readonly TechnicalFallbackSection[];
}

export const TECHNICAL_FALLBACK_DATA: TechnicalFallbackMap = {
  'af7a1540-5980-4676-a2be-c293038b7706': {
    reviewedDistanceKm: 27.374,
    hash: '2ef1be427acefcf5ebcd6f39f48f48c9baeffcfae6cd6b0ed259971eeac4a340',
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: [
      {
        id: 'sr88-linked-tight-curves',
        label: 'SR 88 linked tight curves',
        startKm: 13.4,
        endKm: 14.6,
        description:
          'Six tight bends follow in quick succession. One turns through more than a right angle.',
      },
      {
        id: 'sr88-bend-series',
        label: 'SR 88 bend series',
        startKm: 16.2,
        endKm: 17.2,
        description:
          'Three distinct bends include a turn of roughly 90 degrees.',
      },
    ],
  },
  'bcaea0c6-8a5c-4d1f-ac91-4259731839cb': {
    reviewedDistanceKm: 96.957,
    hash: '02699f2881b6f6adac215b8606a9517c05702cd8d703aece92f943e42b98cc3c',
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: [
      {
        id: 'sr89-bend-series',
        label: 'SR 89 bend series',
        startKm: 79.5,
        endKm: 80.2,
        description:
          'Two sharp bends interrupt this stretch of SR 89.',
      },
      {
        id: 'sr89-closely-spaced-curves',
        label: 'SR 89 closely spaced curves',
        startKm: 84.1,
        endKm: 85.7,
        description:
          'Three bends stand out here, with two close together near the Prescott end of the section.',
      },
    ],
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

function isValidSection(
  raw: unknown,
  distanceKm: number,
): raw is TechnicalFallbackSection {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const candidate = raw as Record<string, unknown>;
  if (typeof candidate.id !== 'string' || !candidate.id.trim()) return false;
  if (typeof candidate.label !== 'string' || !candidate.label.trim()) return false;
  if (typeof candidate.description !== 'string' || !candidate.description.trim()) return false;
  if (typeof candidate.startKm !== 'number' || !Number.isFinite(candidate.startKm)) return false;
  if (typeof candidate.endKm !== 'number' || !Number.isFinite(candidate.endKm)) return false;
  if (candidate.startKm < 0 || candidate.startKm >= candidate.endKm || candidate.endKm > distanceKm) {
    return false;
  }
  return true;
}

/**
 * Pure validator/resolver for derived read-only technical section fallbacks.
 * Verifies abort state, coordinate validity, finite route distance, section bounds
 * within [0, distanceKm], distinct IDs/labels, and SHA-256 of UTF-8 encodePolyline5(geometry).
 * Fails closed to null on any invalid, stale, or unavailable input.
 */
export async function resolveTechnicalFallback(
  data: unknown,
  routeId: string,
  geometry: LatLng[],
  distanceKm: number,
  signal?: AbortSignal,
): Promise<ResolvedTechnicalFallback | null> {
  if (signal?.aborted) return null;
  if (typeof routeId !== 'string' || !routeId.trim()) return null;
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  if (!Object.prototype.hasOwnProperty.call(data, routeId)) return null;

  const entry = (data as Record<string, unknown>)[routeId];
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return null;

  const { hash: expectedHash, sourceUrl, sections, reviewedDistanceKm } = entry as Record<string, unknown>;
  // Reverse offsets depend on the reviewed length even when the geometry is unchanged.
  if (reviewedDistanceKm !== undefined && (typeof reviewedDistanceKm !== 'number' ||
      !Number.isFinite(reviewedDistanceKm) || Math.abs(reviewedDistanceKm - distanceKm) > 0.01)) return null;
  if (typeof expectedHash !== 'string' || !SHA256_HEX_RE.test(expectedHash)) return null;
  if (typeof sourceUrl !== 'string' || !sourceUrl.startsWith('https://')) return null;
  if (!Array.isArray(sections) || sections.length === 0) return null;

  const seenIds = new Set<string>();
  const seenLabels = new Set<string>();
  const validatedSections: TechnicalFallbackSection[] = [];
  for (let i = 0; i < sections.length; i += 1) {
    const section = sections[i];
    if (!isValidSection(section, distanceKm)) return null;
    const id = section.id.trim();
    const label = section.label.trim();
    if (seenIds.has(id) || seenLabels.has(label)) return null;
    seenIds.add(id);
    seenLabels.add(label);
    validatedSections.push({
      id,
      label,
      description: section.description.trim(),
      startKm: section.startKm,
      endKm: section.endKm,
    });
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

  return {
    sourceUrl,
    sections: validatedSections,
  };
}

/**
 * Loads derived read-only technical section fallback data for the 2 known public routes.
 * Performs no external network requests and keeps unknown/private route IDs local.
 * Fails closed to null when unavailable, missing, stale, invalid, or aborted.
 */
export async function loadTechnicalFallback(
  routeId: string,
  geometry: LatLng[],
  distanceKm: number,
  signal?: AbortSignal,
): Promise<ResolvedTechnicalFallback | null> {
  if (signal?.aborted || typeof routeId !== 'string' || !routeId.trim()) {
    return null;
  }
  if (!Object.prototype.hasOwnProperty.call(TECHNICAL_FALLBACK_DATA, routeId)) {
    return null;
  }

  try {
    return await resolveTechnicalFallback(
      TECHNICAL_FALLBACK_DATA,
      routeId,
      geometry,
      distanceKm,
      signal,
    );
  } catch {
    return null;
  }
}

/**
 * Builds ordered, distance-remapped technical section entries from a resolved
 * fallback, reversing section order and km offsets when viewing in reverse.
 * Validates the source URL, distance, and every section entry.
 */
export function buildDerivedTechnicalProvenance(
  fallback: ResolvedTechnicalFallback,
  distanceKm: number,
  reversed = false,
): { technicalSections: TechnicalFallbackSection[]; technicalSourceUrl: string } | null {
  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return null;
  }
  if (!fallback || !Array.isArray(fallback.sections) || fallback.sections.length === 0) {
    return null;
  }
  const sourceUrl = sanitizeHttpsUrl(fallback.sourceUrl);
  if (!sourceUrl) return null;

  const ordered = reversed ? [...fallback.sections].reverse() : [...fallback.sections];
  const technicalSections: TechnicalFallbackSection[] = [];

  for (let i = 0; i < ordered.length; i += 1) {
    const sec = ordered[i];
    if (!isValidSection(sec, distanceKm)) return null;
    const rawStartKm = reversed ? distanceKm - sec.endKm : sec.startKm;
    const rawEndKm = reversed ? distanceKm - sec.startKm : sec.endKm;
    const startKm = Math.max(0, rawStartKm);
    const endKm = Math.min(distanceKm, rawEndKm);
    if (!Number.isFinite(startKm) || !Number.isFinite(endKm) || startKm >= endKm) {
      return null;
    }
    technicalSections.push({
      id: sec.id.trim(),
      label: sec.label.trim(),
      description: sec.description.trim(),
      startKm,
      endKm,
    });
  }

  return {
    technicalSections,
    technicalSourceUrl: sourceUrl,
  };
}

/**
 * Formats resolved technical fallback sections for RideBriefing using the active
 * distance unit. Reverses order and remaps km offsets relative to the current start
 * when viewing the route in reverse. Omits mileposts, difficulty ratings, and speed advice.
 */
export function formatTechnicalFallbackSections(
  fallback: ResolvedTechnicalFallback,
  distanceKm: number,
  distanceUnit: DistanceUnit,
  reversed = false,
): { technicalSections: TechnicalSection[]; technicalSourceUrl: string } | null {
  const derived = buildDerivedTechnicalProvenance(fallback, distanceKm, reversed);
  if (!derived) return null;

  return {
    technicalSections: derived.technicalSections.map((sec) => {
      const startLabel = formatDistance(sec.startKm, distanceUnit);
      const endLabel = formatDistance(sec.endKm, distanceUnit);
      return {
        id: sec.id,
        label: sec.label,
        description: `Est. ${startLabel}–${endLabel} from current start. ${sec.description}`,
      };
    }),
    technicalSourceUrl: derived.technicalSourceUrl,
  };
}
