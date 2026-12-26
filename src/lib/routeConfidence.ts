import { formatDistance, formatElevation, haversineKm, KM_PER_MILE, polylineDistanceKm } from './geo.ts';
import {
  buildGpxTrackXml,
  isTrailRoute,
  isVerifiedTrailTrack,
  ONE_WAY_ROUTE_WARNING,
} from './trailFidelity.ts';
import { formatTechnicalSectionsForGpx, sanitizeHttpsUrl } from './technicalNotes.ts';
import { assessTrackAlignment } from './trackAlignment.ts';
import type { DistanceUnit, LatLng, RouteItem } from '../types.ts';

export { sanitizeHttpsUrl };

export type ConfidenceTier =
  | 'verified_track'
  | 'calculated_route'
  | 'insufficient_evidence';

export interface RouteProvenanceMeta {
  /** Optional sanitized list of HTTPS source URLs referenced by stage details. */
  sources?: string[] | null;
  /** Optional ISO date string when track accuracy was explicitly verified. */
  verifiedAt?: string | null;
  /** Optional documented source label (e.g. "USFS Motor Vehicle Use Map", "Rider GPX"). */
  provenanceSource?: string | null;
  /** Optional source URL (HTTPS only) for verification evidence. */
  provenanceUrl?: string | null;
  /** Indicates route geometry was imported from a GPX file. */
  importedFromGpx?: boolean;
  importedAt?: string | null;
  originalFilename?: string | null;
  /** Preserved original imported GPX track points (never silently overwritten). */
  preservedTrack?: LatLng[] | null;
  /** Elevation samples extracted from GPX <ele> tags or documented source. */
  elevationProfile?: Array<{ distanceKm: number; elevationFt: number }> | null;
  elevationSource?: string | null;
  elevationSourceUrl?: string | null;
  /** Optional documented surface breakdown summing to ~100%. */
  surfaceBreakdown?: SurfaceBreakdown | null;
  surfaceSourceUrl?: string | null;
  /** Optional documented direction. */
  direction?: 'one_way' | 'out_and_back' | 'loop' | 'either' | null;
  /** Optional documented technical sections. */
  technicalSections?: TechnicalSection[] | null;
  technicalSourceUrl?: string | null;
  /** Optional route last verified reviewer note (non-private). */
  verificationNote?: string | null;
}

export interface SurfaceBreakdown {
  paved?: number;
  mixed?: number;
  gravel?: number;
  dirt?: number;
  unpaved?: number;
  unknown?: number;
}

export interface TechnicalSection {
  id: string;
  label: string;
  description?: string;
  milepost?: string;
  difficulty?: 'Moderate' | 'Technical' | 'Backcountry';
  coords?: LatLng;
}

export interface RouteConfidenceAssessment {
  trackWarning?: string;
  tier: ConfidenceTier;
  badgeLabel: string;
  headline: string;
  detail: string;
  sourceLabel: string;
  verifiedAt: string | null;
  hasImportedGpx: boolean;
  originalFilename: string | null;
  preservedTrackPointCount: number;
  isTrail: boolean;
  isLoop: boolean;
  /** True only when backend explicitly marked trailVerified === true AND track geometry matches. */
  isExplicitlyVerified: boolean;
}

export interface ParsedGpxResult {
  ok: true;
  name: string | null;
  description: string | null;
  trackPoints: LatLng[];
  waypoints: LatLng[];
  shapingWaypoints: LatLng[];
  distanceKm: number;
  isLoop: boolean;
  elevationProfile: Array<{ distanceKm: number; elevationFt: number }>;
  elevationGainFt: number;
  peakElevationFt: number;
  hasElevationData: boolean;
  sourcePointCount: number;
}

export interface ParsedGpxError {
  ok: false;
  error: string;
}

export type ParsedGpxOutcome = ParsedGpxResult | ParsedGpxError;

export interface DeviationSegment {
  startIndex: number;
  endIndex: number;
  maxDeviationKm: number;
  peakPoint: LatLng;
}

export interface NavigationDeviationReport {
  hasDeviation: boolean;
  bypassDetected: boolean;
  loopDetected: boolean;
  maxDeviationKm: number;
  meanDeviationKm: number;
  deviationPercent: number;
  referenceDistanceKm: number;
  candidateDistanceKm: number;
  distanceDeltaKm: number;
  segments: DeviationSegment[];
  summary: string;
}

const LOOP_CLOSURE_KM = 0.5;
const MIN_LOOP_DISTANCE_KM = 1.5;
const DEFAULT_DEVIATION_THRESHOLD_KM = 0.15;
const BYPASS_MIN_POINTS = 2;
const METERS_PER_FOOT = 0.3048;
const METERS_TO_FEET = 1 / METERS_PER_FOOT;
export const MAX_GPX_BYTES = 5 * 1024 * 1024;
const MAX_SHAPING_WAYPOINTS = 18;
export const MAX_PRESERVED_TRACK_POINTS = 5000;
const WPT_ENDPOINT_MATCH_KM = 0.5;

export function isValidLatLng(point: unknown): point is LatLng {
  if (!point || typeof point !== 'object') return false;
  const p = point as Partial<LatLng>;
  return (
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    p.lat >= -90 &&
    p.lat <= 90 &&
    p.lng >= -180 &&
    p.lng <= 180
  );
}

export function isValidTrack(points: unknown): points is LatLng[] {
  if (!Array.isArray(points) || points.length < 2) return false;
  for (const point of points) {
    if (!isValidLatLng(point)) return false;
  }
  return true;
}

export function normalizeIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed)) return null;
  return new Date(parsed).toISOString();
}

const ISO_VERIFICATION_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(?:Z|[+-](\d{2}):(\d{2}))?)?$/i;

/**
 * Strictly validates an ISO verification date: rejects rollover calendar dates
 * (e.g. 2025-02-29, 2025-04-31), out-of-range times, and future timestamps.
 */
export function normalizeVerificationDate(raw: unknown, nowMs = Date.now()): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const match = trimmed.match(ISO_VERIFICATION_DATE_RE);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const checkDate = new Date(Date.UTC(year, month - 1, day));
  if (
    checkDate.getUTCFullYear() !== year ||
    checkDate.getUTCMonth() !== month - 1 ||
    checkDate.getUTCDate() !== day
  ) {
    return null;
  }

  if (match[4] !== undefined) {
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = match[6] !== undefined ? Number(match[6]) : 0;
    if (hour > 23 || minute > 59 || second > 59) return null;
  }
  if (match[7] !== undefined) {
    const tzHour = Number(match[7]);
    const tzMinute = Number(match[8]);
    if (tzHour > 23 || tzMinute > 59) return null;
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isFinite(parsed) || parsed > nowMs) return null;
  return new Date(parsed).toISOString();
}

export function isLoopTrack(points: LatLng[]): boolean {
  if (points.length < 3) return false;
  const totalKm = polylineDistanceKm(points);
  if (totalKm < MIN_LOOP_DISTANCE_KM) return false;
  const gapKm = haversineKm(points[0], points[points.length - 1]);
  return gapKm <= LOOP_CLOSURE_KM;
}

function sanitizeListedSources(rawSources: unknown): string[] | null {
  if (!Array.isArray(rawSources)) return null;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of rawSources) {
    const safeUrl = sanitizeHttpsUrl(entry);
    if (!safeUrl) continue;
    const parsed = new URL(safeUrl);
    if (parsed.username || parsed.password) continue;
    if (seen.has(safeUrl)) continue;
    seen.add(safeUrl);
    out.push(safeUrl);
  }
  return out.length > 0 ? out : null;
}

function pickListedHttpsSourceUrl(rawUrl: unknown, sources: unknown): string | null {
  const candidateUrl = sanitizeHttpsUrl(rawUrl);
  if (!candidateUrl || !Array.isArray(sources)) return null;
  const parsed = new URL(candidateUrl);
  if (parsed.username || parsed.password) return null;
  return sources.some((url) => sanitizeHttpsUrl(url) === candidateUrl) ? candidateUrl : null;
}

/**
 * Extracts and validates optional provenance metadata attached to a route or
 * loaded lazily from route_stages.details. Never invents verification dates or sources.
 */
export function extractRouteProvenance(raw: unknown): RouteProvenanceMeta {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const sources = sanitizeListedSources(obj.sources);
  const preservedRaw = isValidTrack(obj.preservedTrack)
    ? obj.preservedTrack.map(({ lat, lng }) => ({ lat, lng }))
    : null;
  const profileRaw = Array.isArray(obj.elevationProfile)
    ? obj.elevationProfile
        .map((pt) => {
          const item = pt as Record<string, unknown> | null;
          if (!item) return null;
          const distanceKm = Number(item.distanceKm);
          const elevationFt = Number(item.elevationFt);
          if (!Number.isFinite(distanceKm) || !Number.isFinite(elevationFt) || distanceKm < 0) {
            return null;
          }
          return { distanceKm, elevationFt };
        })
        .filter((p): p is { distanceKm: number; elevationFt: number } => p !== null)
    : null;

  const elevationSource = typeof obj.elevationSource === 'string'
    ? obj.elevationSource.trim().slice(0, 160) || null
    : null;
  const elevationSourceUrl = elevationSource
    ? pickListedHttpsSourceUrl(obj.elevationSourceUrl, sources)
    : null;

  let surfaceBreakdown: SurfaceBreakdown | null = null;
  if (obj.surfaceBreakdown && typeof obj.surfaceBreakdown === 'object' && !Array.isArray(obj.surfaceBreakdown)) {
    const sb = obj.surfaceBreakdown as Record<string, unknown>;
    const candidate: SurfaceBreakdown = {};
    for (const key of ['paved', 'mixed', 'gravel', 'dirt', 'unpaved', 'unknown'] as const) {
      const val = sb[key];
      if (typeof val === 'number' && Number.isFinite(val) && val >= 0 && val <= 100) {
        candidate[key] = val;
      }
    }
    const sum = Object.values(candidate).reduce((acc, v) => acc + (v ?? 0), 0);
    if (sum >= 95 && sum <= 105) {
      surfaceBreakdown = candidate;
    }
  }
  const surfaceSourceUrl = surfaceBreakdown
    ? pickListedHttpsSourceUrl(obj.surfaceSourceUrl, sources)
    : null;

  const rawDir = obj.direction;
  const direction =
    rawDir === 'one_way' || rawDir === 'out_and_back' || rawDir === 'loop' || rawDir === 'either'
      ? rawDir
      : null;

  let technicalSections: TechnicalSection[] | null = null;
  if (Array.isArray(obj.technicalSections)) {
    const parsed = obj.technicalSections
      .map((entry, idx): TechnicalSection | null => {
        if (!entry || typeof entry !== 'object') return null;
        const item = entry as Record<string, unknown>;
        const label = typeof item.label === 'string' ? item.label.trim() : '';
        if (!label) return null;
        const difficulty =
          item.difficulty === 'Moderate' || item.difficulty === 'Technical' || item.difficulty === 'Backcountry'
            ? item.difficulty
            : undefined;
        return {
          id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `tech-${idx + 1}`,
          label,
          description: typeof item.description === 'string' && item.description.trim() ? item.description.trim() : undefined,
          milepost: typeof item.milepost === 'string' && item.milepost.trim() ? item.milepost.trim() : undefined,
          difficulty,
          coords: isValidLatLng(item.coords) ? item.coords : undefined,
        };
      })
      .filter((s): s is TechnicalSection => s !== null);
    if (parsed.length > 0) technicalSections = parsed;
  }
  const technicalSourceUrl = technicalSections
    ? pickListedHttpsSourceUrl(obj.technicalSourceUrl, sources)
    : null;

  return {
    sources,
    verifiedAt: normalizeVerificationDate(obj.verifiedAt),
    provenanceSource: typeof obj.provenanceSource === 'string' && obj.provenanceSource.trim()
      ? obj.provenanceSource.trim().slice(0, 160)
      : null,
    provenanceUrl: sanitizeHttpsUrl(obj.provenanceUrl),
    importedFromGpx: obj.importedFromGpx === true,
    importedAt: normalizeIsoDate(obj.importedAt),
    originalFilename: typeof obj.originalFilename === 'string' && obj.originalFilename.trim()
      ? obj.originalFilename.trim().slice(0, 120)
      : null,
    preservedTrack: preservedRaw && preservedRaw.length >= 2 ? preservedRaw : null,
    elevationSource,
    elevationSourceUrl,
    elevationProfile: profileRaw && profileRaw.length >= 2 ? profileRaw : null,
    surfaceBreakdown,
    surfaceSourceUrl,
    direction,
    technicalSections,
    technicalSourceUrl,
    verificationNote: typeof obj.verificationNote === 'string' && obj.verificationNote.trim()
      ? obj.verificationNote.trim().slice(0, 300)
      : null,
  };
}

export type DiscardedInheritedField =
  | 'elevationProfile'
  | 'elevationGainFt'
  | 'peakElevationFt'
  | 'surfaceBreakdown'
  | 'technicalSections';

export interface EditorProvenanceInput {
  mode: 'create' | 'edit';
  existing?: {
    elevationGainFt?: number;
    peakElevationFt?: number;
    trailVerified?: boolean;
  };
  loadedProvenance: RouteProvenanceMeta;
  pathUnchanged: boolean;
  manualRecalc?: boolean;
  gpxReplaced: boolean;
  gpxHasElevation?: boolean;
  elevationGainFt: number;
  peakElevationFt: number;
  elevationProfile: Array<{ distanceKm: number; elevationFt: number }> | null;
  surfaceBreakdown: SurfaceBreakdown | null;
  direction: '' | 'one_way' | 'out_and_back' | 'loop' | 'either';
  technicalSections: TechnicalSection[];
  provenanceSource: string;
  provenanceUrl: string | null;
  importedFromGpx: boolean;
  importedAt: string | null;
  originalFilename: string | null;
  preservedTrack: LatLng[] | null;
}

export interface EditorProvenanceDetails {
  sources?: string[];
  verifiedAt?: string;
  verificationNote?: string;
  provenanceSource?: string;
  provenanceUrl?: string;
  importedFromGpx?: boolean;
  importedAt?: string;
  originalFilename?: string;
  preservedTrack?: LatLng[];
  elevationProfile?: Array<{ distanceKm: number; elevationFt: number }>;
  elevationSource?: string;
  elevationSourceUrl?: string;
  surfaceBreakdown?: SurfaceBreakdown;
  surfaceSourceUrl?: string;
  direction?: 'one_way' | 'out_and_back' | 'loop' | 'either';
  technicalSections?: TechnicalSection[];
  technicalSourceUrl?: string;
}

export interface EditorProvenanceResult {
  trailVerified: boolean;
  elevationGainFt: number;
  peakElevationFt: number;
  details: EditorProvenanceDetails;
  discardedInherited: DiscardedInheritedField[];
}

function elevationProfilesEqual(
  a: Array<{ distanceKm: number; elevationFt: number }> | null | undefined,
  b: Array<{ distanceKm: number; elevationFt: number }> | null | undefined,
): boolean {
  const listA = Array.isArray(a) && a.length >= 2 ? a : null;
  const listB = Array.isArray(b) && b.length >= 2 ? b : null;
  if (!listA && !listB) return true;
  if (!listA || !listB || listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i += 1) {
    if (listA[i].distanceKm !== listB[i].distanceKm || listA[i].elevationFt !== listB[i].elevationFt) {
      return false;
    }
  }
  return true;
}

function surfaceBreakdownsEqual(
  a: SurfaceBreakdown | null | undefined,
  b: SurfaceBreakdown | null | undefined,
): boolean {
  if (!a && !b) return true;
  if (!a || !b) return false;
  for (const key of ['paved', 'mixed', 'gravel', 'dirt', 'unpaved', 'unknown'] as const) {
    if ((a[key] ?? 0) !== (b[key] ?? 0)) return false;
  }
  return true;
}

function technicalSectionsEqual(
  a: TechnicalSection[] | null | undefined,
  b: TechnicalSection[] | null | undefined,
): boolean {
  const listA = Array.isArray(a) && a.length > 0 ? a : null;
  const listB = Array.isArray(b) && b.length > 0 ? b : null;
  if (!listA && !listB) return true;
  if (!listA || !listB || listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i += 1) {
    const x = listA[i];
    const y = listB[i];
    if (
      x.id !== y.id ||
      x.label !== y.label ||
      (x.description ?? undefined) !== (y.description ?? undefined) ||
      (x.milepost ?? undefined) !== (y.milepost ?? undefined) ||
      (x.difficulty ?? undefined) !== (y.difficulty ?? undefined)
    ) {
      return false;
    }
    const hasCoordsX = isValidLatLng(x.coords);
    const hasCoordsY = isValidLatLng(y.coords);
    if (hasCoordsX !== hasCoordsY) return false;
    if (hasCoordsX && hasCoordsY && (x.coords!.lat !== y.coords!.lat || x.coords!.lng !== y.coords!.lng)) {
      return false;
    }
  }
  return true;
}

/**
 * Pure helper for RouteEditor saves (`save_stage` replaces `details`).
 * - Preserves sanitized listed `sources` when editing an existing route.
 * - Preserves `elevationSource`/`elevationSourceUrl`, `surfaceSourceUrl`, and
 *   `technicalSourceUrl` only when their respective content AND the route path
 *   are unchanged and no GPX replacement occurred.
 * - Drops affected attribution immediately when the path or content is edited.
 * - Never preserves `trailVerified`, `verifiedAt`, or `verificationNote` on
 *   create, path edits, manual recalculation, or GPX replacement (even with
 *   identical waypoints).
 */
export function buildEditorProvenancePayload(input: EditorProvenanceInput): EditorProvenanceResult {
  const isEdit = input.mode === 'edit';
  const pathStable = isEdit && input.pathUnchanged && !input.manualRecalc && !input.gpxReplaced;
  const pathInvalidated = isEdit && !pathStable;
  const hasFreshGpxElevation = input.gpxReplaced && input.gpxHasElevation === true;
  const preserveVerified = pathStable && input.existing?.trailVerified === true;

  const loaded = input.loadedProvenance;
  const sanitizedSources = isEdit ? sanitizeListedSources(loaded.sources) : null;

  const normalizedGain = Math.max(0, input.elevationGainFt);
  const normalizedPeak = Math.max(0, input.peakElevationFt);
  const existingGain = Math.max(0, input.existing?.elevationGainFt ?? 0);
  const existingPeak = Math.max(0, input.existing?.peakElevationFt ?? 0);

  const profileMatchesLoaded = elevationProfilesEqual(loaded.elevationProfile, input.elevationProfile);
  const surfaceMatchesLoaded = surfaceBreakdownsEqual(loaded.surfaceBreakdown, input.surfaceBreakdown);
  const techMatchesLoaded = technicalSectionsEqual(
    loaded.technicalSections,
    input.technicalSections.length > 0 ? input.technicalSections : null,
  );

  const elevationUnchanged =
    pathStable &&
    existingGain === normalizedGain &&
    existingPeak === normalizedPeak &&
    profileMatchesLoaded;

  const surfaceUnchanged = pathStable && surfaceMatchesLoaded;
  const technicalUnchanged = pathStable && techMatchesLoaded;

  const discardedInherited: DiscardedInheritedField[] = [];
  const dropElevationProfile =
    pathInvalidated && !hasFreshGpxElevation && Boolean(loaded.elevationProfile) && profileMatchesLoaded;
  const dropElevationGain =
    pathInvalidated && !hasFreshGpxElevation && existingGain > 0 && normalizedGain === existingGain;
  const dropPeakElevation =
    pathInvalidated && !hasFreshGpxElevation && existingPeak > 0 && normalizedPeak === existingPeak;
  const dropSurfaceBreakdown =
    pathInvalidated && Boolean(loaded.surfaceBreakdown) && surfaceMatchesLoaded;
  const dropTechnicalSections =
    pathInvalidated &&
    Boolean(loaded.technicalSections && loaded.technicalSections.length > 0) &&
    techMatchesLoaded;

  if (dropElevationProfile) discardedInherited.push('elevationProfile');
  if (dropElevationGain) discardedInherited.push('elevationGainFt');
  if (dropPeakElevation) discardedInherited.push('peakElevationFt');
  if (dropSurfaceBreakdown) discardedInherited.push('surfaceBreakdown');
  if (dropTechnicalSections) discardedInherited.push('technicalSections');

  const details: EditorProvenanceDetails = {};

  if (sanitizedSources) {
    details.sources = sanitizedSources;
  }

  if (preserveVerified) {
    if (loaded.verifiedAt) details.verifiedAt = loaded.verifiedAt;
    if (loaded.verificationNote) details.verificationNote = loaded.verificationNote;
  }

  const trimmedSource = input.provenanceSource.trim();
  if (trimmedSource) {
    details.provenanceSource = trimmedSource.slice(0, 160);
  }
  const safeProvUrl = input.provenanceUrl ? sanitizeHttpsUrl(input.provenanceUrl) : null;
  if (safeProvUrl) {
    details.provenanceUrl = safeProvUrl;
  }

  if (input.importedFromGpx) details.importedFromGpx = true;
  if (input.importedAt) details.importedAt = input.importedAt;
  if (input.originalFilename) details.originalFilename = input.originalFilename;
  if (input.preservedTrack && input.preservedTrack.length >= 2) {
    details.preservedTrack = input.preservedTrack;
  }

  if (!dropElevationProfile && input.elevationProfile && input.elevationProfile.length >= 2) {
    details.elevationProfile = input.elevationProfile;
  }
  if (elevationUnchanged && loaded.elevationSource) {
    details.elevationSource = loaded.elevationSource;
    const safeElevationUrl = pickListedHttpsSourceUrl(loaded.elevationSourceUrl, sanitizedSources);
    if (safeElevationUrl) {
      details.elevationSourceUrl = safeElevationUrl;
    }
  }

  if (!dropSurfaceBreakdown && input.surfaceBreakdown) {
    details.surfaceBreakdown = input.surfaceBreakdown;
    if (surfaceUnchanged) {
      const safeSurfaceUrl = pickListedHttpsSourceUrl(loaded.surfaceSourceUrl, sanitizedSources);
      if (safeSurfaceUrl) {
        details.surfaceSourceUrl = safeSurfaceUrl;
      }
    }
  }

  if (input.direction) {
    details.direction = input.direction;
  }

  if (!dropTechnicalSections && input.technicalSections.length > 0) {
    details.technicalSections = input.technicalSections;
    if (technicalUnchanged) {
      const safeTechUrl = pickListedHttpsSourceUrl(loaded.technicalSourceUrl, sanitizedSources);
      if (safeTechUrl) {
        details.technicalSourceUrl = safeTechUrl;
      }
    }
  }

  return {
    trailVerified: preserveVerified,
    elevationGainFt: dropElevationGain ? 0 : normalizedGain,
    peakElevationFt: dropPeakElevation ? 0 : normalizedPeak,
    details,
    discardedInherited,
  };
}

export function buildRouteDownload(
  route: Pick<RouteItem, 'title' | 'description' | 'surface' | 'tags' | 'waypoints'> &
    Partial<Pick<RouteItem, 'direction'>>,
  road: LatLng[] | null | undefined,
  original: LatLng[] | null | undefined,
  assessment: RouteConfidenceAssessment,
  provenance?: Pick<RouteProvenanceMeta, 'direction' | 'technicalSections' | 'technicalSourceUrl' | 'sources'> | null,
): string {
  const isOneWay = route.direction === 'one_way' || provenance?.direction === 'one_way';
  const technicalGpx = formatTechnicalSectionsForGpx(provenance);
  const withNotices = (description: string | undefined): string => {
    const base = description?.trim() ?? '';
    const oneWayPrefix = isOneWay && !base.includes(ONE_WAY_ROUTE_WARNING) ? ONE_WAY_ROUTE_WARNING : '';
    const techSuffix = technicalGpx && !base.includes(technicalGpx) ? technicalGpx : '';
    return [oneWayPrefix, base, techSuffix].filter(Boolean).join(' ');
  };

  if (isValidTrack(original)) {
    const originalWarning = assessment.trackWarning
      ? `Saved road comparison warning (does not affect this preserved original GPX import): ${assessment.trackWarning}`
      : undefined;
    const baseDesc = originalWarning
      ? `[${originalWarning}] ${route.description || ''}`.trim()
      : route.description;
    return buildGpxTrackXml(
      { ...route, description: withNotices(baseDesc) },
      original,
      route.waypoints,
    );
  }

  const saved = isValidTrack(road);
  const warning = !saved
    ? 'Estimate only. Straight lines connect the saved waypoints.'
    : assessment.trackWarning;
  const baseDesc = warning
    ? `[${warning}] ${route.description || ''}`.trim()
    : route.description;
  const metadata = { ...route, description: withNotices(baseDesc) };
  return buildGpxTrackXml(metadata, saved ? road : route.waypoints, route.waypoints, {
    isEstimate: assessment.isTrail && !assessment.isExplicitlyVerified,
  });
}

export function formatShortOffset(meters: number, unit: DistanceUnit = 'km'): string {
  if (!Number.isFinite(meters) || meters <= 0) {
    return unit === 'mi' ? '0 ft' : '0 m';
  }
  if (unit === 'mi') {
    if (meters >= 0.1 * KM_PER_MILE * 1000) {
      return formatDistance(meters / 1000, 'mi', 2);
    }
    return formatElevation(meters / METERS_PER_FOOT, 'mi');
  }
  if (meters >= 1000) {
    return formatDistance(meters / 1000, 'km', 2);
  }
  return `${Math.round(meters)} m`;
}

/**
 * Classifies route confidence strictly from explicit evidence.
 * NEVER infers verification from a cached OSRM/road path alone.
 */
export function assessRouteConfidence(
  route: Pick<RouteItem, 'surface' | 'tags' | 'difficulty' | 'trailVerified' | 'waypoints' | 'updatedAt' | 'createdAt'>,
  roadGeometry: LatLng[] | null | undefined,
  provenance: RouteProvenanceMeta = {},
  unit: DistanceUnit = 'km',
): RouteConfidenceAssessment {
  const isTrail = isTrailRoute(route);
  const hasMatchedRoad = isValidTrack(roadGeometry);
  const activePoints = hasMatchedRoad ? roadGeometry! : route.waypoints;
  const isLoop = isLoopTrack(activePoints);
  const preservedTrack = isValidTrack(provenance.preservedTrack) ? provenance.preservedTrack : null;
  const hasImportedGpx = Boolean(provenance.importedFromGpx || preservedTrack);
  const preservedTrackPointCount = preservedTrack ? preservedTrack.length : 0;
  const verifiedAt = normalizeVerificationDate(provenance.verifiedAt);
  const missingOriginalGpx = provenance.importedFromGpx === true && !preservedTrack;

  if (hasMatchedRoad) {
    const alignment = assessTrackAlignment(route.waypoints, roadGeometry);
    if (!alignment.aligned) {
      const missed = alignment.missedWaypointIndices.map(index => index + 1);
      const trackWarning = [
        'Saved track mismatch.',
        missed.length && `Missed waypoint${missed.length === 1 ? '' : 's'} ${missed.join(', ')}.`,
        alignment.endpointMismatch && 'Start or finish differs.',
        alignment.outOfOrder && 'Waypoints occur out of order.',
        Number.isFinite(alignment.maxOffsetMeters) && alignment.maxOffsetMeters > 0 &&
          `Largest offset about ${formatShortOffset(alignment.maxOffsetMeters, unit)}.`,
      ].filter(Boolean).join(' ');
      return {
        tier: 'insufficient_evidence',
        badgeLabel: 'Track mismatch',
        headline: 'Check the saved track before riding',
        detail: trackWarning,
        trackWarning,
        sourceLabel: provenance.provenanceSource || 'Saved route geometry',
        verifiedAt: null,
        hasImportedGpx,
        originalFilename: provenance.originalFilename ?? null,
        preservedTrackPointCount,
        isTrail,
        isLoop,
        isExplicitlyVerified: false,
      };
    }

    if (preservedTrack && !tracksIdentical(preservedTrack, roadGeometry)) {
      const deviation = detectNavigationDeviations(preservedTrack, roadGeometry, { unit });
      if (deviation.hasDeviation) {
        const trackWarning = `Saved track mismatch. ${deviation.summary}`;
        return {
          tier: 'insufficient_evidence',
          badgeLabel: 'Track mismatch',
          headline: 'Check the saved track before riding',
          detail: trackWarning,
          trackWarning,
          sourceLabel: provenance.provenanceSource || 'Preserved GPX + saved route geometry',
          verifiedAt: null,
          hasImportedGpx,
          originalFilename: provenance.originalFilename ?? null,
          preservedTrackPointCount,
          isTrail,
          isLoop,
          isExplicitlyVerified: false,
        };
      }
    }
  }

  // Explicit verification requires backend trailVerified === true, matching loaded
  // track geometry (including preserved GPX when present), and an explicit valid
  // non-future verifiedAt date on ANY surface. When importedFromGpx is true and
  // preservedTrack is missing, never claim verified.
  const isVerifiedTrail = !missingOriginalGpx && hasMatchedRoad && isVerifiedTrailTrack(route, roadGeometry) && Boolean(verifiedAt);
  const isVerifiedPaved = !missingOriginalGpx && !isTrail && route.trailVerified === true && hasMatchedRoad && Boolean(verifiedAt);
  const isExplicitlyVerified = isVerifiedTrail || isVerifiedPaved;

  if (isExplicitlyVerified) {
    return {
      tier: 'verified_track',
      badgeLabel: 'Verified track',
      headline: isTrail
        ? 'Verified trail track'
        : 'Verified route track',
      detail: 'Matches explicitly verified shaping points and loaded track geometry.',
      sourceLabel: provenance.provenanceSource || (isTrail ? 'Verified trail geometry' : 'Verified track record'),
      verifiedAt,
      hasImportedGpx,
      originalFilename: provenance.originalFilename ?? null,
      preservedTrackPointCount,
      isTrail,
      isLoop,
      isExplicitlyVerified: true,
    };
  }

  // Cached road route is calculated — NEVER promoted to verified.
  if (hasMatchedRoad && !isTrail) {
    return {
      tier: 'calculated_route',
      badgeLabel: 'Calculated route',
      headline: missingOriginalGpx
        ? 'Original GPX missing — cannot verify against import'
        : 'Calculated road route (not independently verified)',
      detail: missingOriginalGpx
        ? 'This route is marked as imported from GPX, but the original imported track is missing. Geometry comes from a cached road calculation (OSRM / OpenStreetMap) matching saved waypoints and cannot be verified against the original import.'
        : 'Geometry comes from a cached road calculation (OSRM / OpenStreetMap) matching saved waypoints. Confirm turns and access before riding.',
      sourceLabel: missingOriginalGpx
        ? (provenance.provenanceSource || 'Cached road calculation (original GPX missing)')
        : (provenance.provenanceSource || 'OSRM / OpenStreetMap driving calculation'),
      verifiedAt: null,
      hasImportedGpx,
      originalFilename: provenance.originalFilename ?? null,
      preservedTrackPointCount,
      isTrail,
      isLoop,
      isExplicitlyVerified: false,
    };
  }

  // Trail with only calculated geometry or anyone with only shaping/endpoint waypoints has insufficient evidence.
  if (hasMatchedRoad && isTrail) {
    return {
      tier: 'calculated_route',
      badgeLabel: 'Calculated estimate',
      headline: missingOriginalGpx
        ? 'Original GPX missing — unverified trail calculation'
        : 'Unverified trail calculation — verify before riding',
      detail: missingOriginalGpx
        ? 'This route is marked as imported from GPX, but the original imported track is missing. Cached geometry cannot be verified against the original import; road routers often bypass unpaved sections, so check land-manager maps.'
        : 'Cached geometry is not explicitly verified as an accurate trail track. Road routers often bypass unpaved sections; check the GPX and land-manager maps.',
      sourceLabel: hasImportedGpx
        ? (provenance.provenanceSource || (missingOriginalGpx
          ? 'Unverified road cache (original GPX missing)'
          : 'Imported GPX + unverified road cache'))
        : (provenance.provenanceSource || 'Unverified cached road calculation'),
      verifiedAt: null,
      hasImportedGpx,
      originalFilename: provenance.originalFilename ?? null,
      preservedTrackPointCount,
      isTrail,
      isLoop,
      isExplicitlyVerified: false,
    };
  }

  return {
    tier: 'insufficient_evidence',
    badgeLabel: 'Insufficient evidence',
    headline: missingOriginalGpx
      ? 'Original GPX missing — insufficient verification evidence'
      : 'Insufficient route verification evidence',
    detail: missingOriginalGpx
      ? 'This route is marked as imported from GPX, but the original imported track is missing and cannot be verified.'
      : hasImportedGpx
        ? 'Original GPX points are preserved, but no verified track record is attached yet.'
        : route.waypoints.length <= 2
          ? 'Only start and end coordinates are available. Actual road or trail geometry is unconfirmed.'
          : 'Only unverified shaping waypoints are available without a matching verified or calculated track.',
    sourceLabel: missingOriginalGpx
      ? (provenance.provenanceSource || 'Imported GPX (original track missing)')
      : hasImportedGpx
        ? (provenance.provenanceSource || 'Imported GPX (unverified)')
        : (provenance.provenanceSource || (route.waypoints.length <= 2 ? 'Endpoints only' : 'Shaping waypoints only')),
    verifiedAt: null,
    hasImportedGpx,
    originalFilename: provenance.originalFilename ?? null,
    preservedTrackPointCount,
    isTrail,
    isLoop,
    isExplicitlyVerified: false,
  };
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/&amp;/g, '&');
}

function extractTagText(xml: string, tag: string): string | null {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, 'i');
  const match = xml.match(re);
  if (!match) return null;
  const raw = match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').trim();
  return raw ? unescapeXml(raw) : null;
}

function stripXmlComments(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, '');
}

function countTagOpenings(xml: string, tag: string): number {
  const re = new RegExp(`<${tag}(?=[\\s/>])`, 'gi');
  return (xml.match(re) ?? []).length;
}

function countNonEmptyContainerBlocks(
  xml: string,
  containerTag: 'trk' | 'trkseg' | 'rte',
  pointTag: 'trkpt' | 'rtept',
): number {
  const re = new RegExp(`<${containerTag}(?:\\s[^>]*?)?(?<!/)>([\\s\\S]*?)</${containerTag}>`, 'gi');
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    if (countTagOpenings(match[1], pointTag) > 0) {
      count += 1;
    }
  }
  return count;
}

function extractPointElements(
  xml: string,
  tag: 'trkpt' | 'rtept' | 'wpt',
): Array<{ lat: number; lng: number; eleMeters: number | null }> {
  const results: Array<{ lat: number; lng: number; eleMeters: number | null }> = [];
  const re = new RegExp(`<${tag}\\s+([^>]*?)(?:/>|>([\\s\\S]*?)</${tag}>)`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    const attrs = match[1];
    const inner = match[2] ?? '';
    const latMatch = attrs.match(/\blat\s*=\s*["'](-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)["']/i);
    const lonMatch = attrs.match(/\blon\s*=\s*["'](-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)["']/i);
    if (!latMatch || !lonMatch) continue;
    const lat = Number.parseFloat(latMatch[1]);
    const lng = Number.parseFloat(lonMatch[1]);
    if (!isValidLatLng({ lat, lng })) continue;
    const eleStr = extractTagText(inner, 'ele');
    const eleVal = eleStr !== null ? Number.parseFloat(eleStr) : Number.NaN;
    results.push({
      lat,
      lng,
      eleMeters: Number.isFinite(eleVal) && eleVal > -500 && eleVal < 9000 ? eleVal : null,
    });
  }
  return results;
}

/**
 * Evenly samples shaping waypoints from a dense track while ALWAYS preserving
 * the exact first and last points (including loops where first ≈ last).
 */
export function sampleShapingWaypoints(points: LatLng[], maxPoints = MAX_SHAPING_WAYPOINTS): LatLng[] {
  if (points.length <= maxPoints) {
    return points.map((p) => ({ lat: p.lat, lng: p.lng }));
  }
  const safeMax = Math.max(2, Math.trunc(maxPoints));
  const out: LatLng[] = [];
  const step = (points.length - 1) / (safeMax - 1);
  for (let i = 0; i < safeMax; i += 1) {
    const pt = points[Math.round(i * step)];
    out.push({ lat: pt.lat, lng: pt.lng });
  }
  return out;
}

/**
 * Parses GPX 1.1 XML safely in both browser and Node environments.
 * Prefers <trkpt>, then <rtept>, then <wpt>. Rejects multi-track / multi-segment
 * files, invalid coordinates, and tracks over MAX_PRESERVED_TRACK_POINTS instead
 * of silently truncating or collapsing track breaks.
 */
export function parseGpxXml(xml: string): ParsedGpxOutcome {
  if (typeof xml !== 'string' || !xml.trim()) {
    return { ok: false, error: 'GPX file is empty.' };
  }
  const byteLength = new TextEncoder().encode(xml).byteLength;
  if (byteLength > MAX_GPX_BYTES) {
    return { ok: false, error: 'GPX file exceeds the 5 MB safety limit. No track was imported.' };
  }
  const cleanXml = stripXmlComments(xml);
  if (!/<gpx[\s>]/i.test(cleanXml)) {
    return { ok: false, error: 'File does not look like valid GPX XML (missing <gpx> root element).' };
  }

  const metadataBlock = cleanXml.match(/<metadata(?:\s[^>]*)?>([\s\S]*?)<\/metadata>/i)?.[1] ?? '';
  const trkBlock = cleanXml.match(/<trk(?:\s[^>]*)?>([\s\S]*?)<\/trk>/i)?.[1] ?? '';
  const rteBlock = cleanXml.match(/<rte(?:\s[^>]*)?>([\s\S]*?)<\/rte>/i)?.[1] ?? '';
  const name =
    extractTagText(trkBlock, 'name') ??
    extractTagText(rteBlock, 'name') ??
    extractTagText(metadataBlock, 'name');
  const description =
    extractTagText(trkBlock, 'desc') ??
    extractTagText(rteBlock, 'desc') ??
    extractTagText(metadataBlock, 'desc');

  const rawTrkPtCount = countTagOpenings(cleanXml, 'trkpt');
  const rawRtePtCount = countTagOpenings(cleanXml, 'rtept');
  const rawWptPtCount = countTagOpenings(cleanXml, 'wpt');

  const nonEmptyTrkCount = countNonEmptyContainerBlocks(cleanXml, 'trk', 'trkpt');
  const nonEmptyTrkSegCount = countNonEmptyContainerBlocks(cleanXml, 'trkseg', 'trkpt');
  if (nonEmptyTrkCount > 1 || nonEmptyTrkSegCount > 1) {
    return {
      ok: false,
      error: `GPX file contains ${nonEmptyTrkCount > 1 ? `${nonEmptyTrkCount} separate tracks` : `${nonEmptyTrkSegCount} separate track segments`}. Multi-segment imports with track breaks are not supported yet because joining them would distort the route. Export a single continuous track segment before importing.`,
    };
  }

  const trkPts = extractPointElements(cleanXml, 'trkpt');
  const rtePts = extractPointElements(cleanXml, 'rtept');
  const wptPts = extractPointElements(cleanXml, 'wpt');

  if (trkPts.length === 0 && rawTrkPtCount === 0) {
    const nonEmptyRteCount = countNonEmptyContainerBlocks(cleanXml, 'rte', 'rtept');
    if (nonEmptyRteCount > 1) {
      return {
        ok: false,
        error: `GPX file contains ${nonEmptyRteCount} separate <rte> routes. Export a single continuous route or track segment before importing.`,
      };
    }
  }

  const sourceTag: 'trkpt' | 'rtept' | 'wpt' =
    rawTrkPtCount > 0 || trkPts.length >= 2
      ? 'trkpt'
      : rawRtePtCount > 0 || rtePts.length >= 2
        ? 'rtept'
        : 'wpt';
  const rawSourceCount =
    sourceTag === 'trkpt' ? rawTrkPtCount : sourceTag === 'rtept' ? rawRtePtCount : rawWptPtCount;
  const sourcePts =
    sourceTag === 'trkpt' ? trkPts : sourceTag === 'rtept' ? rtePts : wptPts;

  if (sourcePts.length < 2) {
    return { ok: false, error: 'GPX file must contain at least 2 valid track, route, or waypoint coordinates.' };
  }
  if (rawSourceCount > sourcePts.length) {
    const dropped = rawSourceCount - sourcePts.length;
    return {
      ok: false,
      error: `GPX file contains ${dropped} invalid or unreadable <${sourceTag}> coordinate${dropped === 1 ? '' : 's'}. Fix or remove invalid points before importing so geometry is not silently altered.`,
    };
  }
  if (sourcePts.length > MAX_PRESERVED_TRACK_POINTS) {
    return {
      ok: false,
      error: `GPX file has ${sourcePts.length.toLocaleString('en-US')} track points, exceeding the ${MAX_PRESERVED_TRACK_POINTS.toLocaleString('en-US')}-point limit. Simplify or split the track before importing so geometry is not silently truncated.`,
    };
  }

  const trackPoints: LatLng[] = sourcePts.map((p) => ({
    lat: p.lat,
    lng: p.lng,
  }));
  const waypoints: LatLng[] = wptPts.map((p) => ({ lat: p.lat, lng: p.lng }));
  const wptsMatchTrackEndpoints =
    waypoints.length >= 2 &&
    waypoints.length <= MAX_SHAPING_WAYPOINTS &&
    haversineKm(waypoints[0], trackPoints[0]) <= WPT_ENDPOINT_MATCH_KM &&
    haversineKm(waypoints[waypoints.length - 1], trackPoints[trackPoints.length - 1]) <= WPT_ENDPOINT_MATCH_KM;
  const shapingWaypoints = wptsMatchTrackEndpoints
    ? waypoints
    : sampleShapingWaypoints(trackPoints, MAX_SHAPING_WAYPOINTS);

  const distanceKm = polylineDistanceKm(trackPoints);
  const isLoop = isLoopTrack(trackPoints);

  // Extract elevation profile only when real <ele> samples exist
  const elevationProfile: Array<{ distanceKm: number; elevationFt: number }> = [];
  let runningDistKm = 0;
  let elevationGainFt = 0;
  let peakElevationFt = 0;
  let prevEleFt: number | null = null;
  let validEleCount = 0;

  for (let i = 0; i < sourcePts.length; i += 1) {
    if (i > 0) {
      runningDistKm += haversineKm(sourcePts[i - 1], sourcePts[i]);
    }
    const eleM = sourcePts[i].eleMeters;
    if (eleM !== null) {
      validEleCount += 1;
      const eleFt = eleM * METERS_TO_FEET;
      if (eleFt > peakElevationFt) peakElevationFt = eleFt;
      if (prevEleFt !== null && eleFt > prevEleFt) {
        // Ignore tiny sub-3ft jitter
        const delta = eleFt - prevEleFt;
        if (delta >= 3) elevationGainFt += delta;
      }
      prevEleFt = eleFt;
      elevationProfile.push({
        distanceKm: Number(runningDistKm.toFixed(3)),
        elevationFt: Math.round(eleFt),
      });
    }
  }

  const hasElevationData = validEleCount >= 2;
  return {
    ok: true,
    name,
    description,
    trackPoints,
    waypoints,
    shapingWaypoints,
    distanceKm,
    isLoop,
    elevationProfile: hasElevationData ? downsampleProfile(elevationProfile, 120) : [],
    elevationGainFt: hasElevationData ? Math.round(elevationGainFt) : 0,
    peakElevationFt: hasElevationData ? Math.round(peakElevationFt) : 0,
    hasElevationData,
    sourcePointCount: sourcePts.length,
  };
}

export function downsampleProfile(
  profile: Array<{ distanceKm: number; elevationFt: number }>,
  maxPoints: number,
): Array<{ distanceKm: number; elevationFt: number }> {
  if (profile.length <= maxPoints) return profile;
  const out: Array<{ distanceKm: number; elevationFt: number }> = [];
  const step = (profile.length - 1) / (maxPoints - 1);
  for (let i = 0; i < maxPoints; i += 1) {
    out.push(profile[Math.round(i * step)]);
  }
  return out;
}

/**
 * Shortest distance in km from point `p` to line segment `a` -> `b` using
 * local equirectangular projection (accurate for regional moto segments).
 */
export function pointToSegmentDistanceKm(p: LatLng, a: LatLng, b: LatLng): number {
  const cosLat = Math.cos(((a.lat + b.lat + p.lat) / 3) * (Math.PI / 180));
  const kmPerDegLat = 111.32;
  const kmPerDegLng = 111.32 * cosLat;

  const ax = (a.lng - p.lng) * kmPerDegLng;
  const ay = (a.lat - p.lat) * kmPerDegLat;
  const bx = (b.lng - p.lng) * kmPerDegLng;
  const by = (b.lat - p.lat) * kmPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-12) {
    return haversineKm(p, a);
  }
  const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  const projX = ax + t * dx;
  const projY = ay + t * dy;
  return Math.sqrt(projX * projX + projY * projY);
}

export function pointToPolylineDistanceKm(p: LatLng, polyline: LatLng[]): number {
  if (polyline.length === 0) return Number.POSITIVE_INFINITY;
  if (polyline.length === 1) return haversineKm(p, polyline[0]);
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < polyline.length; i += 1) {
    const dist = pointToSegmentDistanceKm(p, polyline[i - 1], polyline[i]);
    if (dist < best) best = dist;
  }
  return best;
}

export function formatNavigationDeviationSummary(
  report: Pick<
    NavigationDeviationReport,
    'hasDeviation' | 'bypassDetected' | 'loopDetected' | 'maxDeviationKm' | 'deviationPercent'
  >,
  unit: DistanceUnit = 'km',
): string {
  const maxDist = formatDistance(report.maxDeviationKm, unit, 2);
  if (report.bypassDetected) {
    return report.loopDetected
      ? `Loop / trail bypass detected: path diverges up to ${maxDist} (${report.deviationPercent}% of track) while start and finish match.`
      : `Trail bypass detected: path diverges up to ${maxDist} (${report.deviationPercent}% of track) from the reference line.`;
  }
  if (report.hasDeviation) {
    return `Navigation deviation up to ${maxDist} (${report.deviationPercent}% of track differs from reference).`;
  }
  return 'Tracks align within tolerance.';
}

const MIN_KM_PER_DEG_LAT = 110.5;
const DEG_TO_RAD = Math.PI / 180;

interface SegmentBounds {
  minLat: Float64Array;
  maxLat: Float64Array;
  minLng: Float64Array;
  maxLng: Float64Array;
  wrapsLng: Uint8Array;
}

function tracksIdentical(a: readonly LatLng[], b: readonly LatLng[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].lat !== b[i].lat || a[i].lng !== b[i].lng) return false;
  }
  return true;
}

function buildSegmentBounds(polyline: readonly LatLng[]): SegmentBounds {
  const segCount = Math.max(0, polyline.length - 1);
  const minLat = new Float64Array(segCount);
  const maxLat = new Float64Array(segCount);
  const minLng = new Float64Array(segCount);
  const maxLng = new Float64Array(segCount);
  const wrapsLng = new Uint8Array(segCount);
  for (let i = 0; i < segCount; i += 1) {
    const a = polyline[i];
    const b = polyline[i + 1];
    minLat[i] = a.lat < b.lat ? a.lat : b.lat;
    maxLat[i] = a.lat > b.lat ? a.lat : b.lat;
    minLng[i] = a.lng < b.lng ? a.lng : b.lng;
    maxLng[i] = a.lng > b.lng ? a.lng : b.lng;
    wrapsLng[i] = maxLng[i] - minLng[i] > 180 ? 1 : 0;
  }
  return { minLat, maxLat, minLng, maxLng, wrapsLng };
}

function nearestSegmentDistanceKm(
  p: LatLng,
  polyline: readonly LatLng[],
  bounds: SegmentBounds,
  hintIndex: number,
): { distKm: number; segIndex: number } {
  const segCount = polyline.length - 1;
  if (segCount <= 0) {
    return {
      distKm: polyline.length === 1 ? haversineKm(p, polyline[0]) : Number.POSITIVE_INFINITY,
      segIndex: 0,
    };
  }

  let bestIdx = hintIndex >= 0 && hintIndex < segCount ? hintIndex : 0;
  let best = pointToSegmentDistanceKm(p, polyline[bestIdx], polyline[bestIdx + 1]);
  if (bestIdx + 1 < segCount) {
    const nextDist = pointToSegmentDistanceKm(p, polyline[bestIdx + 1], polyline[bestIdx + 2]);
    if (nextDist < best) {
      best = nextDist;
      bestIdx += 1;
    }
  }
  if (best === 0) return { distKm: 0, segIndex: bestIdx };

  const { minLat, maxLat, minLng, maxLng, wrapsLng } = bounds;
  const pLat = p.lat;
  const pLng = p.lng;
  let latTol = best / MIN_KM_PER_DEG_LAT;
  let cosBound = Math.max(0.01, Math.cos(Math.min(89.5, Math.abs(pLat) + latTol) * DEG_TO_RAD));
  let lngTol = best / (MIN_KM_PER_DEG_LAT * cosBound);
  let checkLng = Math.abs(pLat) + latTol < 89.5 && pLng - lngTol >= -180 && pLng + lngTol <= 180;

  for (let i = 0; i < segCount; i += 1) {
    if (!wrapsLng[i]) {
      if (maxLat[i] < pLat - latTol || minLat[i] > pLat + latTol) continue;
      if (checkLng && (maxLng[i] < pLng - lngTol || minLng[i] > pLng + lngTol)) continue;
    }
    const dist = pointToSegmentDistanceKm(p, polyline[i], polyline[i + 1]);
    if (dist < best) {
      best = dist;
      bestIdx = i;
      if (best === 0) break;
      latTol = best / MIN_KM_PER_DEG_LAT;
      cosBound = Math.max(0.01, Math.cos(Math.min(89.5, Math.abs(pLat) + latTol) * DEG_TO_RAD));
      lngTol = best / (MIN_KM_PER_DEG_LAT * cosBound);
      checkLng = Math.abs(pLat) + latTol < 89.5 && pLng - lngTol >= -180 && pLng + lngTol <= 180;
    }
  }

  return { distKm: best, segIndex: bestIdx };
}

/**
 * Detects navigation deviations between a reference track (e.g. preserved GPX or
 * verified trail track) and a candidate track (e.g. calculated road route or
 * proposed correction). Symmetric check catches BOTH:
 * - Trail bypasses (candidate leaves the reference trail in the middle)
 * - Missing loop legs (reference visits a loop branch absent from candidate)
 */
export function detectNavigationDeviations(
  referenceTrack: LatLng[],
  candidateTrack: LatLng[],
  options: { thresholdKm?: number; unit?: DistanceUnit } = {},
): NavigationDeviationReport {
  const thresholdKm = options.thresholdKm ?? DEFAULT_DEVIATION_THRESHOLD_KM;
  const unit: DistanceUnit = options.unit ?? 'km';
  const refPts = isValidTrack(referenceTrack) ? referenceTrack : [];
  const candPts = isValidTrack(candidateTrack) ? candidateTrack : [];
  const referenceDistanceKm = polylineDistanceKm(refPts);
  const sameTrack = refPts.length >= 2 && tracksIdentical(refPts, candPts);
  const candidateDistanceKm = sameTrack ? referenceDistanceKm : polylineDistanceKm(candPts);
  const distanceDeltaKm = candidateDistanceKm - referenceDistanceKm;
  const loopDetected = isLoopTrack(refPts) || (!sameTrack && isLoopTrack(candPts));

  if (refPts.length < 2 || candPts.length < 2) {
    return {
      hasDeviation: false,
      bypassDetected: false,
      loopDetected,
      maxDeviationKm: 0,
      meanDeviationKm: 0,
      deviationPercent: 0,
      referenceDistanceKm,
      candidateDistanceKm,
      distanceDeltaKm,
      segments: [],
      summary: 'Need at least two track points on both tracks to check deviations.',
    };
  }

  if (sameTrack) {
    return {
      hasDeviation: false,
      bypassDetected: false,
      loopDetected,
      maxDeviationKm: 0,
      meanDeviationKm: 0,
      deviationPercent: 0,
      referenceDistanceKm: Number(referenceDistanceKm.toFixed(2)),
      candidateDistanceKm: Number(candidateDistanceKm.toFixed(2)),
      distanceDeltaKm: 0,
      segments: [],
      summary: formatNavigationDeviationSummary(
        {
          hasDeviation: false,
          bypassDetected: false,
          loopDetected,
          maxDeviationKm: 0,
          deviationPercent: 0,
        },
        unit,
      ),
    };
  }

  let maxDev = 0;
  let totalDev = 0;
  let deviatedCount = 0;
  const segments: DeviationSegment[] = [];
  let activeSeg: DeviationSegment | null = null;

  // 1. Check candidate points against reference polyline (detects reroutes/bypasses)
  const refBounds = buildSegmentBounds(refPts);
  let refHint = 0;
  for (let idx = 0; idx < candPts.length; idx += 1) {
    const pt = candPts[idx];
    const nearest = nearestSegmentDistanceKm(pt, refPts, refBounds, refHint);
    refHint = nearest.segIndex;
    const dist = nearest.distKm;
    totalDev += dist;
    if (dist > maxDev) maxDev = dist;
    if (dist > thresholdKm) {
      deviatedCount += 1;
      if (!activeSeg) {
        activeSeg = { startIndex: idx, endIndex: idx, maxDeviationKm: dist, peakPoint: pt };
      } else {
        activeSeg.endIndex = idx;
        if (dist > activeSeg.maxDeviationKm) {
          activeSeg.maxDeviationKm = dist;
          activeSeg.peakPoint = pt;
        }
      }
    } else if (activeSeg) {
      segments.push(activeSeg);
      activeSeg = null;
    }
  }
  if (activeSeg) segments.push(activeSeg);

  // 2. Reverse check: reference points against candidate polyline (detects bypassed/dropped trail or loop legs)
  const candBounds = buildSegmentBounds(candPts);
  let candHint = 0;
  let reverseMax = 0;
  let reverseDeviated = 0;
  for (const refPt of refPts) {
    const nearest = nearestSegmentDistanceKm(refPt, candPts, candBounds, candHint);
    candHint = nearest.segIndex;
    const dist = nearest.distKm;
    if (dist > reverseMax) reverseMax = dist;
    if (dist > thresholdKm) reverseDeviated += 1;
  }
  if (reverseMax > maxDev) maxDev = reverseMax;

  const meanDeviationKm = totalDev / candPts.length;
  const deviationPercent = Math.round(
    Math.max(deviatedCount / candPts.length, reverseDeviated / refPts.length) * 100,
  );
  const hasDeviation = maxDev > thresholdKm;

  const endpointsMatch =
    haversineKm(refPts[0], candPts[0]) <= 0.35 &&
    haversineKm(refPts[refPts.length - 1], candPts[candPts.length - 1]) <= 0.35;
  const bypassDetected =
    hasDeviation &&
    endpointsMatch &&
    (reverseDeviated >= BYPASS_MIN_POINTS || segments.length > 0);

  const summary = formatNavigationDeviationSummary(
    {
      hasDeviation,
      bypassDetected,
      loopDetected,
      maxDeviationKm: maxDev,
      deviationPercent,
    },
    unit,
  );

  return {
    hasDeviation,
    bypassDetected,
    loopDetected,
    maxDeviationKm: Number(maxDev.toFixed(3)),
    meanDeviationKm: Number(meanDeviationKm.toFixed(3)),
    deviationPercent,
    referenceDistanceKm: Number(referenceDistanceKm.toFixed(2)),
    candidateDistanceKm: Number(candidateDistanceKm.toFixed(2)),
    distanceDeltaKm: Number(distanceDeltaKm.toFixed(2)),
    segments,
    summary,
  };
}

export function formatCorrectionReportDetails(params: {
  note: string;
  proposedPoints: LatLng[];
  deviation: NavigationDeviationReport | null;
  unit?: DistanceUnit;
}): string {
  const coords = params.proposedPoints
    .map((p, idx) => `${idx + 1}: ${p.lat.toFixed(5)},${p.lng.toFixed(5)}`)
    .join('; ');
  const deviationSummary = params.deviation
    ? params.unit
      ? formatNavigationDeviationSummary(params.deviation, params.unit)
      : params.deviation.summary
    : '';
  const parts = [
    'Map-based track correction proposal',
    params.note.trim(),
    params.proposedPoints.length > 0 ? `Proposed points (${params.proposedPoints.length}): ${coords}` : '',
    deviationSummary ? `Deviation check: ${deviationSummary}` : '',
  ].filter(Boolean);
  return parts.join(' | ');
}
