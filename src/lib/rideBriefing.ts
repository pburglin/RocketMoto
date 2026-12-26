import { formatDifficultyLabel, formatSurfaceLabel } from './artwork.ts';
import { estimateDurationMinutes, haversineKm, polylineDistanceKm } from './geo.ts';
import {
  isLoopTrack,
  type RouteProvenanceMeta,
  type SurfaceBreakdown,
  type TechnicalSection,
} from './routeConfidence.ts';
import type { LatLng, RouteItem } from '../types.ts';

export type RouteDirection = 'one_way' | 'out_and_back' | 'loop' | 'either';

export interface ReconciledMetrics {
  rideDistanceKm: number;
  rideDurationMinutes: number;
  source: 'cached_road' | 'route_record';
  hasDistanceDiscrepancy: boolean;
  hasDurationDiscrepancy: boolean;
  storedDistanceKm: number;
  storedDurationMinutes: number;
  roadDistanceKm: number | null;
  roadDurationMinutes: number | null;
  travelToStartKm: number | null;
  travelToStartEstMinutes: number | null;
}

export interface ElevationStats {
  elevationSource?: string;
  elevationSourceUrl?: string | null;
  points: Array<{ distanceKm: number; elevationFt: number }>;
  minFt: number;
  maxFt: number;
  gainFt: number;
  lossFt: number;
  totalDistanceKm: number;
}

export interface BriefingCoverageItem {
  key:
    | 'distance'
    | 'duration'
    | 'surface'
    | 'difficulty'
    | 'elevationGain'
    | 'peakElevation'
    | 'elevationProfile'
    | 'direction'
    | 'surfaceBreakdown'
    | 'technicalSections';
  label: string;
  present: boolean;
}

export interface BriefingCoverageReport {
  items: BriefingCoverageItem[];
  presentCount: number;
  totalCount: number;
  percent: number;
  meetsTarget: boolean;
  targetPercent: number;
}

export interface RideBriefing {
  metrics: ReconciledMetrics;
  surfaceLabel: string | null;
  difficultyLabel: string | null;
  surfaceBreakdown: Array<{ key: string; label: string; percent: number }> | null;
  surfaceSourceUrl?: string | null;
  elevationGainFt: number | null;
  peakElevationFt: number | null;
  elevationProfile: ElevationStats | null;
  direction: RouteDirection | null;
  directionLabel: string | null;
  technicalSections: TechnicalSection[] | null;
  technicalSourceUrl?: string | null;
  coverage: BriefingCoverageReport;
}

export const BRIEFING_COVERAGE_TARGET_PERCENT = 95;

const SURFACE_DISPLAY_ORDER: Array<{ key: keyof SurfaceBreakdown; label: string }> = [
  { key: 'paved', label: 'Paved' },
  { key: 'mixed', label: 'Mixed' },
  { key: 'gravel', label: 'Gravel' },
  { key: 'dirt', label: 'Dirt' },
  { key: 'unpaved', label: 'Unpaved' },
  { key: 'unknown', label: 'Unspecified' },
];

export function formatDirectionLabel(dir: RouteDirection | null): string | null {
  switch (dir) {
    case 'loop':
      return 'Loop';
    case 'out_and_back':
      return 'Out & back';
    case 'one_way':
      return 'One-way';
    case 'either':
      return 'Either direction';
    default:
      return null;
  }
}

/**
 * Shared ride-distance discrepancy check: flags unrounded differences that are
 * strictly greater than 1 km AND strictly greater than 5% (+1e-9 tolerance) of
 * the listing distance. Requires finite positive inputs.
 */
export function hasRideDistanceDiscrepancy(
  listingKm: number,
  roadKm: number | null,
): boolean {
  if (
    roadKm === null ||
    !Number.isFinite(listingKm) ||
    !Number.isFinite(roadKm) ||
    listingKm <= 0 ||
    roadKm <= 0
  ) {
    return false;
  }
  const distDelta = Math.abs(roadKm - listingKm);
  const distRel = distDelta / listingKm;
  return distDelta > 1.0 && distRel > 0.05 + 1e-9;
}

/**
 * Canonical reconciliation of ride distance & duration shared by RouteCard and
 * RouteDetails. Separates travel-to-start from ride telemetry and flags
 * discrepancies whenever cached road geometry disagrees materially with stored values.
 */
export function reconcileBriefingMetrics(
  route: Pick<RouteItem, 'distanceKm' | 'durationMinutes' | 'surface' | 'waypoints'>,
  road: { geometry: LatLng[]; distanceKm: number; durationMinutes: number } | null | undefined,
  distanceFromUserKm: number | null,
): ReconciledMetrics {
  const storedDistanceKm = Number.isFinite(route.distanceKm) && route.distanceKm > 0 ? route.distanceKm : 0;
  const storedDurationMinutes =
    Number.isFinite(route.durationMinutes) && route.durationMinutes > 0 ? route.durationMinutes : 0;

  const hasValidRoad =
    Boolean(road) &&
    Array.isArray(road?.geometry) &&
    road!.geometry.length >= 2 &&
    Number.isFinite(road!.distanceKm) &&
    road!.distanceKm > 0 &&
    Number.isFinite(road!.durationMinutes) &&
    road!.durationMinutes > 0;

  const roadDistanceKm = hasValidRoad ? road!.distanceKm : null;
  const roadDurationMinutes = hasValidRoad ? Math.max(1, Math.round(road!.durationMinutes)) : null;

  const hasDistanceDiscrepancy = hasRideDistanceDiscrepancy(storedDistanceKm, roadDistanceKm);

  const durDelta = roadDurationMinutes !== null ? Math.abs(roadDurationMinutes - storedDurationMinutes) : 0;
  const durRel = storedDurationMinutes > 0 ? durDelta / storedDurationMinutes : 0;
  const hasDurationDiscrepancy =
    roadDurationMinutes !== null && storedDurationMinutes > 0 && durDelta > 10 && durRel > 0.15;

  const rideDistanceKm = storedDistanceKm > 0
    ? storedDistanceKm
    : roadDistanceKm ?? Number(polylineDistanceKm(route.waypoints).toFixed(1));
  const rideDurationMinutes = storedDurationMinutes > 0
    ? storedDurationMinutes
    : roadDurationMinutes ?? estimateDurationMinutes(rideDistanceKm, route.surface);

  const travelToStartKm =
    distanceFromUserKm !== null && Number.isFinite(distanceFromUserKm) && distanceFromUserKm >= 0
      ? distanceFromUserKm
      : null;
  // Rough highway connector estimate (~75 km/h avg) labeled clearly as travel estimate.
  const travelToStartEstMinutes =
    travelToStartKm !== null && travelToStartKm >= 0.5
      ? Math.max(2, Math.round((travelToStartKm / 75) * 60))
      : null;

  return {
    rideDistanceKm,
    rideDurationMinutes,
    source: hasValidRoad && storedDistanceKm === 0 ? 'cached_road' : 'route_record',
    hasDistanceDiscrepancy,
    hasDurationDiscrepancy,
    storedDistanceKm,
    storedDurationMinutes,
    roadDistanceKm,
    roadDurationMinutes,
    travelToStartKm,
    travelToStartEstMinutes,
  };
}

export function buildElevationStats(
  rawProfile: Array<{ distanceKm: number; elevationFt: number }> | null | undefined,
  options: { reversed?: boolean } = {},
): ElevationStats | null {
  if (!Array.isArray(rawProfile) || rawProfile.length < 2) return null;
  const clean = rawProfile
    .filter(
      (pt) =>
        pt &&
        typeof pt.distanceKm === 'number' &&
        typeof pt.elevationFt === 'number' &&
        Number.isFinite(pt.distanceKm) &&
        Number.isFinite(pt.elevationFt) &&
        pt.distanceKm >= 0,
    )
    .map((pt) => ({ distanceKm: pt.distanceKm, elevationFt: pt.elevationFt }))
    .sort((a, b) => a.distanceKm - b.distanceKm);

  if (clean.length < 2) return null;

  const forwardTotalDistanceKm = clean[clean.length - 1].distanceKm;
  if (forwardTotalDistanceKm <= 0) return null;

  const points = options.reversed
    ? [...clean].reverse().map((pt) => {
        const remapped = forwardTotalDistanceKm - pt.distanceKm;
        return {
          distanceKm: remapped <= 0 ? 0 : remapped,
          elevationFt: pt.elevationFt,
        };
      })
    : clean;

  let minFt = points[0].elevationFt;
  let maxFt = points[0].elevationFt;
  let gainFt = 0;
  let lossFt = 0;
  for (let i = 1; i < points.length; i += 1) {
    const ele = points[i].elevationFt;
    if (ele < minFt) minFt = ele;
    if (ele > maxFt) maxFt = ele;
    const delta = ele - points[i - 1].elevationFt;
    if (delta >= 3) gainFt += delta;
    else if (delta <= -3) lossFt += Math.abs(delta);
  }
  const totalDistanceKm = points[points.length - 1].distanceKm;
  if (totalDistanceKm <= 0) return null;

  return {
    points,
    minFt: Math.round(minFt),
    maxFt: Math.round(maxFt),
    gainFt: Math.round(gainFt),
    lossFt: Math.round(lossFt),
    totalDistanceKm,
  };
}

export function formatSurfaceBreakdownList(
  raw: SurfaceBreakdown | null | undefined,
): Array<{ key: string; label: string; percent: number }> | null {
  if (!raw || typeof raw !== 'object') return null;
  const list: Array<{ key: string; label: string; percent: number }> = [];
  let sum = 0;
  for (const entry of SURFACE_DISPLAY_ORDER) {
    const value = raw[entry.key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 100) {
      const pct = Math.round(value);
      list.push({ key: entry.key, label: entry.label, percent: pct });
      sum += value;
    }
  }
  if (list.length === 0 || sum < 95 || sum > 105) return null;
  return list;
}

const RETRACE_SAMPLE_COUNT = 64;
const RETRACE_MIN_MATCH_RATIO = 0.9;
const RETRACE_MAX_THRESHOLD_KM = 0.35;
const RETRACE_MIN_THRESHOLD_KM = 0.05;
const RETRACE_RELATIVE_THRESHOLD = 0.02;

function interpolateLatLng(a: LatLng, b: LatLng, fraction: number): LatLng {
  let dLng = b.lng - a.lng;
  if (dLng > 180) dLng -= 360;
  else if (dLng < -180) dLng += 360;
  let lng = a.lng + dLng * fraction;
  if (lng > 180) lng -= 360;
  else if (lng < -180) lng += 360;
  return {
    lat: a.lat + (b.lat - a.lat) * fraction,
    lng,
  };
}

/**
 * Detects closed routes that simply retrace the outbound path in reverse
 * using bounded O(n) distance-based sampling paired from both ends.
 */
function isRetracedOutAndBack(points: LatLng[]): boolean {
  if (points.length < 3) return false;
  const totalKm = polylineDistanceKm(points);
  if (!Number.isFinite(totalKm) || totalKm <= 0) return false;

  const halfKm = totalKm / 2;
  const thresholdKm = Math.min(
    RETRACE_MAX_THRESHOLD_KM,
    Math.max(RETRACE_MIN_THRESHOLD_KM, totalKm * RETRACE_RELATIVE_THRESHOLD),
  );

  let forwardIdx = 0;
  let forwardDist = 0;
  let forwardSegLen = haversineKm(points[0], points[1]);

  let backwardIdx = points.length - 1;
  let backwardDist = 0;
  let backwardSegLen = haversineKm(points[backwardIdx], points[backwardIdx - 1]);

  let matched = 0;
  for (let s = 1; s <= RETRACE_SAMPLE_COUNT; s += 1) {
    const targetKm = (s / (RETRACE_SAMPLE_COUNT + 1)) * halfKm;

    while (forwardIdx < points.length - 2 && forwardDist + forwardSegLen < targetKm) {
      forwardDist += forwardSegLen;
      forwardIdx += 1;
      forwardSegLen = haversineKm(points[forwardIdx], points[forwardIdx + 1]);
    }
    const forwardFraction =
      forwardSegLen > 0
        ? Math.max(0, Math.min(1, (targetKm - forwardDist) / forwardSegLen))
        : 0;
    const pOut = interpolateLatLng(points[forwardIdx], points[forwardIdx + 1], forwardFraction);

    while (backwardIdx > 1 && backwardDist + backwardSegLen < targetKm) {
      backwardDist += backwardSegLen;
      backwardIdx -= 1;
      backwardSegLen = haversineKm(points[backwardIdx], points[backwardIdx - 1]);
    }
    const backwardFraction =
      backwardSegLen > 0
        ? Math.max(0, Math.min(1, (targetKm - backwardDist) / backwardSegLen))
        : 0;
    const pBack = interpolateLatLng(points[backwardIdx], points[backwardIdx - 1], backwardFraction);

    if (haversineKm(pOut, pBack) <= thresholdKm) {
      matched += 1;
    }
  }

  return matched / RETRACE_SAMPLE_COUNT >= RETRACE_MIN_MATCH_RATIO;
}

export function resolveRouteDirection(
  points: LatLng[],
  documented: RouteDirection | null | undefined,
): RouteDirection | null {
  if (documented) return documented;
  // Derive ONLY 'loop' when geometry strongly closes back onto the start
  // without simply retracing the outbound path in reverse.
  // Never guess 'one_way' vs 'out_and_back' without explicit metadata.
  if (isLoopTrack(points) && !isRetracedOutAndBack(points)) return 'loop';
  return null;
}

/**
 * Builds an evidence-only ride briefing. Unsupported fields are returned as null
 * so the UI suppresses them instead of fabricating values.
 */
export function buildRideBriefing(
  route: Pick<
    RouteItem,
    'distanceKm' | 'durationMinutes' | 'surface' | 'difficulty' | 'elevationGainFt' | 'peakElevationFt' | 'waypoints'
  >,
  options: {
    road?: { geometry: LatLng[]; distanceKm: number; durationMinutes: number } | null;
    distanceFromUserKm?: number | null;
    provenance?: RouteProvenanceMeta;
    reversed?: boolean;
  } = {},
): RideBriefing {
  const provenance = options.provenance ?? {};
  const reversed = Boolean(options.reversed);
  const metrics = reconcileBriefingMetrics(
    route,
    options.road ?? null,
    options.distanceFromUserKm ?? null,
  );
  const surfaceLabel = formatSurfaceLabel(route.surface);
  const difficultyLabel = formatDifficultyLabel(route.difficulty);
  const surfaceBreakdown = formatSurfaceBreakdownList(provenance.surfaceBreakdown);
  const surfaceSourceUrl = surfaceBreakdown ? provenance.surfaceSourceUrl ?? null : null;
  const elevationProfile = buildElevationStats(provenance.elevationProfile, { reversed });
  if (elevationProfile && provenance.elevationSource) {
    elevationProfile.elevationSource = provenance.elevationSource;
    elevationProfile.elevationSourceUrl = provenance.elevationSourceUrl;
  }
  const elevationGainFt = reversed
    ? elevationProfile && elevationProfile.gainFt > 0
      ? elevationProfile.gainFt
      : null
    : route.elevationGainFt > 0
      ? Math.round(route.elevationGainFt)
      : elevationProfile && elevationProfile.gainFt > 0
        ? elevationProfile.gainFt
        : null;
  const peakElevationFt = route.peakElevationFt > 0
    ? Math.round(route.peakElevationFt)
    : elevationProfile && elevationProfile.maxFt > 0
      ? elevationProfile.maxFt
      : null;

  const activePoints = options.road?.geometry?.length
    ? options.road.geometry
    : route.waypoints;
  const direction = resolveRouteDirection(activePoints, provenance.direction);
  const directionLabel = formatDirectionLabel(direction);
  const technicalSections =
    provenance.technicalSections && provenance.technicalSections.length > 0
      ? provenance.technicalSections
      : null;
  const technicalSourceUrl = technicalSections ? provenance.technicalSourceUrl ?? null : null;

  const items: BriefingCoverageItem[] = [
    { key: 'distance', label: 'Distance', present: metrics.rideDistanceKm > 0 },
    { key: 'duration', label: 'Est. ride time', present: metrics.rideDurationMinutes > 0 },
    { key: 'surface', label: 'Surface', present: Boolean(surfaceLabel) },
    { key: 'difficulty', label: 'Difficulty', present: Boolean(difficultyLabel) },
    { key: 'elevationGain', label: 'Elevation gain', present: elevationGainFt !== null },
    { key: 'peakElevation', label: 'Peak elevation', present: peakElevationFt !== null },
    { key: 'elevationProfile', label: 'Elevation profile', present: elevationProfile !== null },
    { key: 'direction', label: 'Direction', present: direction !== null },
    { key: 'surfaceBreakdown', label: 'Surface breakdown', present: surfaceBreakdown !== null },
    { key: 'technicalSections', label: 'Technical sections', present: technicalSections !== null },
  ];

  const presentCount = items.filter((i) => i.present).length;
  const totalCount = items.length;
  const percent = Math.round((presentCount / totalCount) * 100);

  return {
    metrics,
    surfaceLabel,
    difficultyLabel,
    surfaceBreakdown,
    surfaceSourceUrl,
    elevationGainFt,
    peakElevationFt,
    elevationProfile,
    direction,
    directionLabel,
    technicalSections,
    technicalSourceUrl,
    coverage: {
      items,
      presentCount,
      totalCount,
      percent,
      meetsTarget: percent >= BRIEFING_COVERAGE_TARGET_PERCENT,
      targetPercent: BRIEFING_COVERAGE_TARGET_PERCENT,
    },
  };
}
