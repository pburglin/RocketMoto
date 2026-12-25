import { formatDistance, KM_PER_MILE } from './geo.ts';
import type { DistanceUnit, LatLng, RouteCompletion, RouteItem, SurfaceType } from '../types.ts';

const METERS_PER_FOOT = 0.3048;

export type PassportConditionTag =
  | 'dry'
  | 'wet'
  | 'mud'
  | 'sand'
  | 'snow'
  | 'gravel_loose'
  | 'downed_tree'
  | 'washout'
  | 'traffic'
  | 'closure';

export const PASSPORT_CONDITION_OPTIONS: ReadonlyArray<{ value: PassportConditionTag; label: string }> = [
  { value: 'dry', label: 'Dry' },
  { value: 'wet', label: 'Wet' },
  { value: 'mud', label: 'Mud' },
  { value: 'sand', label: 'Sand' },
  { value: 'snow', label: 'Snow / Ice' },
  { value: 'gravel_loose', label: 'Loose gravel' },
  { value: 'downed_tree', label: 'Downed tree' },
  { value: 'washout', label: 'Washout' },
  { value: 'traffic', label: 'Heavy traffic' },
  { value: 'closure', label: 'Closure' },
];

export type PerceivedDifficulty = 'Moderate' | 'Technical' | 'Backcountry';
export type CheckinVisibility = 'private' | 'public';
export type CheckinModerationStatus = 'not_submitted' | 'pending' | 'approved' | 'rejected';

export interface PassportCheckin {
  id: string;
  userId: string;
  routeId: string;
  completionId: string | null;
  accuracyRating: 1 | 2 | 3 | 4 | 5 | null;
  perceivedDifficulty: PerceivedDifficulty | null;
  conditionsSummary: string;
  conditionsTags: PassportConditionTag[];
  photoUrl: string | null;
  visibility: CheckinVisibility;
  moderationStatus: CheckinModerationStatus;
  pendingSubmissionId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PassportCheckinInput {
  accuracyRating: 1 | 2 | 3 | 4 | 5 | null;
  perceivedDifficulty: PerceivedDifficulty | null;
  conditionsSummary: string;
  conditionsTags: PassportConditionTag[];
  photoUrl: string | null;
  visibility: CheckinVisibility;
}

export interface PassportRegionSummary {
  name: string;
  count: number;
  distanceKm: number;
}

export interface PassportMapTrack {
  routeId: string;
  title: string;
  region: string;
  surface: SurfaceType;
  completedAt: string;
  points: LatLng[];
}

export interface PassportAchievement {
  id: string;
  title: string;
  description: string;
  earned: boolean;
  progress: number;
  target: number;
  unitLabel: string;
}

export interface PassportHistoryEntry {
  completion: RouteCompletion;
  route: RouteItem | null;
  checkin: PassportCheckin | null;
}

export interface PassportSummary {
  totalRides: number;
  uniqueRoutes: number;
  totalDistanceKm: number;
  totalDurationMinutes: number;
  totalElevationGainFt: number;
  regions: PassportRegionSummary[];
  mapTracks: PassportMapTrack[];
  surfaceBreakdown: Record<SurfaceType, number>;
  achievements: PassportAchievement[];
  history: PassportHistoryEntry[];
  checkinCount: number;
}

const VALID_CONDITION_TAGS = new Set<string>(PASSPORT_CONDITION_OPTIONS.map((o) => o.value));
const VALID_DIFFICULTIES = new Set<string>(['Moderate', 'Technical', 'Backcountry']);
const SAFE_HTTP_RE = /^https?:\/\/\S+$/i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i;

export function isValidCheckinPhotoUrl(raw: string | null | undefined): boolean {
  if (!raw || !raw.trim()) return true;
  const trimmed = raw.trim();
  return SAFE_HTTP_RE.test(trimmed) || SAFE_DATA_IMAGE_RE.test(trimmed);
}

export function normalizeCheckinTags(raw: unknown): PassportConditionTag[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<PassportConditionTag>();
  const out: PassportConditionTag[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    if (VALID_CONDITION_TAGS.has(item)) {
      const tag = item as PassportConditionTag;
      if (!seen.has(tag)) {
        seen.add(tag);
        out.push(tag);
      }
    }
  }
  return out;
}

export function validatePassportCheckinInput(
  input: PassportCheckinInput,
): { ok: true; value: PassportCheckinInput } | { ok: false; error: string } {
  let accuracyRating: 1 | 2 | 3 | 4 | 5 | null = null;
  if (input.accuracyRating !== null) {
    if (!Number.isInteger(input.accuracyRating) || input.accuracyRating < 1 || input.accuracyRating > 5) {
      return { ok: false, error: 'Accuracy rating must be between 1 and 5.' };
    }
    accuracyRating = input.accuracyRating as 1 | 2 | 3 | 4 | 5;
  }

  let perceivedDifficulty: PerceivedDifficulty | null = null;
  if (input.perceivedDifficulty !== null) {
    if (!VALID_DIFFICULTIES.has(input.perceivedDifficulty)) {
      return { ok: false, error: 'Choose Moderate, Technical, or Backcountry for difficulty.' };
    }
    perceivedDifficulty = input.perceivedDifficulty;
  }

  const conditionsSummary = input.conditionsSummary.trim();
  if (conditionsSummary.length > 500) {
    return { ok: false, error: 'Conditions summary must be 500 characters or fewer.' };
  }

  const cleanPhoto = input.photoUrl && input.photoUrl.trim() ? input.photoUrl.trim() : null;
  if (cleanPhoto && !isValidCheckinPhotoUrl(cleanPhoto)) {
    return {
      ok: false,
      error: 'Photo must be an HTTP(S) image URL or uploaded image data (blob/javascript links are not allowed).',
    };
  }

  const conditionsTags = normalizeCheckinTags(input.conditionsTags);
  const visibility: CheckinVisibility = input.visibility === 'public' ? 'public' : 'private';

  const hasAnyContent =
    accuracyRating !== null ||
    perceivedDifficulty !== null ||
    conditionsSummary.length > 0 ||
    conditionsTags.length > 0 ||
    cleanPhoto !== null;

  if (!hasAnyContent) {
    return { ok: false, error: 'Add at least one rating, condition note, tag, or photo before saving.' };
  }

  return {
    ok: true,
    value: {
      accuracyRating,
      perceivedDifficulty,
      conditionsSummary,
      conditionsTags,
      photoUrl: cleanPhoto,
      visibility,
    },
  };
}

export function formatPublicConditionPayload(checkin: PassportCheckin): { content: string } {
  const parts: string[] = [];
  if (checkin.accuracyRating !== null) {
    parts.push(`Track accuracy: ${checkin.accuracyRating}/5`);
  }
  if (checkin.perceivedDifficulty) {
    parts.push(`Difficulty: ${checkin.perceivedDifficulty}`);
  }
  if (checkin.conditionsTags.length > 0) {
    const labels = checkin.conditionsTags.map(
      (tag) => PASSPORT_CONDITION_OPTIONS.find((o) => o.value === tag)?.label ?? tag,
    );
    parts.push(`Conditions: ${labels.join(', ')}`);
  }
  if (checkin.conditionsSummary.trim()) {
    parts.push(checkin.conditionsSummary.trim());
  }
  return { content: parts.join(' · ') };
}

/**
 * Strictly returns only check-ins that are explicitly marked public AND approved
 * by moderation. Never leaks private, pending, or rejected rider submissions.
 */
export function filterPublicApprovedCheckins(checkins: PassportCheckin[]): PassportCheckin[] {
  return checkins.filter(
    (c) => c.visibility === 'public' && c.moderationStatus === 'approved',
  );
}

export function canUndoCompletion(completion: RouteCompletion, activeUserId: string | null): boolean {
  return Boolean(activeUserId && completion.userId === activeUserId);
}

export interface UndoCompletionResult {
  removedCompletion: RouteCompletion | null;
  removedCheckins: PassportCheckin[];
  nextCompletions: RouteCompletion[];
  nextCheckins: PassportCheckin[];
}

export function applyUndoCompletion(
  completions: RouteCompletion[],
  checkins: PassportCheckin[],
  completionId: string,
  activeUserId: string | null,
): UndoCompletionResult {
  const target = completions.find((c) => c.id === completionId);
  if (!target || !canUndoCompletion(target, activeUserId)) {
    return {
      removedCompletion: null,
      removedCheckins: [],
      nextCompletions: completions,
      nextCheckins: checkins,
    };
  }
  const removedCheckins = checkins.filter(
    (ch) => ch.userId === activeUserId && ch.completionId === completionId,
  );
  return {
    removedCompletion: target,
    removedCheckins,
    nextCompletions: completions.filter((c) => c.id !== completionId),
    nextCheckins: checkins.filter(
      (ch) => !(ch.userId === activeUserId && ch.completionId === completionId),
    ),
  };
}

export function computePassportAchievements(
  metrics: {
    totalRides: number;
    totalDistanceKm: number;
    totalElevationGainFt: number;
    uniqueRegionCount: number;
    surfaceBreakdown: Record<SurfaceType, number>;
    checkinCount: number;
  },
  unit: DistanceUnit = 'mi',
): PassportAchievement[] {
  const totalMiles = Math.round(metrics.totalDistanceKm / KM_PER_MILE);
  const totalKm = Math.round(metrics.totalDistanceKm);
  const isMetric = unit === 'km';
  const target100Km = Math.round(100 * KM_PER_MILE);
  const target500Km = Math.round(500 * KM_PER_MILE);
  const target100Label = formatDistance(100 * KM_PER_MILE, unit, 0);
  const target500Label = formatDistance(500 * KM_PER_MILE, unit, 0);
  const targetClimbM = Math.round(5000 * METERS_PER_FOOT);
  const hasPaved = metrics.surfaceBreakdown.paved > 0;
  const hasDirt = metrics.surfaceBreakdown.gravel > 0 || metrics.surfaceBreakdown.mixed > 0;
  const mixedCount = (hasPaved ? 1 : 0) + (hasDirt ? 1 : 0);

  return [
    {
      id: 'first-stamp',
      title: 'First Stamp',
      description: 'Log your first completed ride in your Riding Passport.',
      earned: metrics.totalRides >= 1,
      progress: Math.min(metrics.totalRides, 1),
      target: 1,
      unitLabel: 'ride',
    },
    {
      id: 'hundred-club',
      title: isMetric ? `${target100Label} Club` : '100-Mile Club',
      description: isMetric
        ? `Accumulate ${target100Label} across completed rides.`
        : 'Accumulate 100 miles across completed rides.',
      earned: totalMiles >= 100,
      progress: isMetric ? Math.min(totalKm, target100Km) : Math.min(totalMiles, 100),
      target: isMetric ? target100Km : 100,
      unitLabel: isMetric ? 'km' : 'mi',
    },
    {
      id: 'five-hundred-miles',
      title: 'Long-Haul Rider',
      description: isMetric
        ? `Accumulate ${target500Label} across completed rides.`
        : 'Accumulate 500 miles across completed rides.',
      earned: totalMiles >= 500,
      progress: isMetric ? Math.min(totalKm, target500Km) : Math.min(totalMiles, 500),
      target: isMetric ? target500Km : 500,
      unitLabel: isMetric ? 'km' : 'mi',
    },
    {
      id: 'regional-explorer',
      title: 'Regional Explorer',
      description: 'Complete rides in 3 or more distinct regions.',
      earned: metrics.uniqueRegionCount >= 3,
      progress: Math.min(metrics.uniqueRegionCount, 3),
      target: 3,
      unitLabel: 'regions',
    },
    {
      id: 'mixed-terrain',
      title: 'All-Surface',
      description: 'Complete both a paved road and a dirt/mixed route.',
      earned: mixedCount >= 2,
      progress: mixedCount,
      target: 2,
      unitLabel: 'surfaces',
    },
    {
      id: 'high-country',
      title: 'High Country',
      description: isMetric
        ? `Climb ${targetClimbM.toLocaleString()} cumulative meters across completed rides.`
        : 'Climb 5,000 cumulative feet across completed rides.',
      earned: metrics.totalElevationGainFt >= 5000,
      progress: isMetric
        ? Math.min(Math.round(metrics.totalElevationGainFt * METERS_PER_FOOT), targetClimbM)
        : Math.min(Math.round(metrics.totalElevationGainFt), 5000),
      target: isMetric ? targetClimbM : 5000,
      unitLabel: isMetric ? 'm' : 'ft',
    },
    {
      id: 'trail-scout',
      title: 'Trail Scout',
      description: 'Submit an optional post-ride accuracy or conditions check-in.',
      earned: metrics.checkinCount >= 1,
      progress: Math.min(metrics.checkinCount, 1),
      target: 1,
      unitLabel: 'check-in',
    },
    {
      id: 'ten-stamps',
      title: 'Seasoned Passport',
      description: 'Complete 10 logged rides.',
      earned: metrics.totalRides >= 10,
      progress: Math.min(metrics.totalRides, 10),
      target: 10,
      unitLabel: 'rides',
    },
  ];
}

/**
 * Builds a strictly owner-scoped Riding Passport summary.
 * Filters out all completions and check-ins not belonging to `userId`.
 */
export function buildPassportSummary(
  userId: string | null,
  completions: RouteCompletion[],
  routes: RouteItem[],
  checkins: PassportCheckin[],
  unit: DistanceUnit = 'mi',
): PassportSummary {
  const emptySurfaces: Record<SurfaceType, number> = {
    unknown: 0,
    paved: 0,
    mixed: 0,
    gravel: 0,
  };

  if (!userId) {
    return {
      totalRides: 0,
      uniqueRoutes: 0,
      totalDistanceKm: 0,
      totalDurationMinutes: 0,
      totalElevationGainFt: 0,
      regions: [],
      mapTracks: [],
      surfaceBreakdown: emptySurfaces,
      achievements: computePassportAchievements({
        totalRides: 0,
        totalDistanceKm: 0,
        totalElevationGainFt: 0,
        uniqueRegionCount: 0,
        surfaceBreakdown: emptySurfaces,
        checkinCount: 0,
      }, unit),
      history: [],
      checkinCount: 0,
    };
  }

  const routesById = new Map<string, RouteItem>();
  for (const r of routes) {
    routesById.set(r.id, r);
  }

  const ownCheckins = checkins.filter((c) => c.userId === userId);
  const checkinByCompletionId = new Map<string, PassportCheckin>();
  const latestCheckinByRouteId = new Map<string, PassportCheckin>();
  for (const ch of ownCheckins) {
    if (ch.completionId) {
      checkinByCompletionId.set(ch.completionId, ch);
    }
    const prev = latestCheckinByRouteId.get(ch.routeId);
    if (!prev || ch.updatedAt.localeCompare(prev.updatedAt) > 0) {
      latestCheckinByRouteId.set(ch.routeId, ch);
    }
  }

  const ownCompletions = completions
    .filter((c) => c.userId === userId)
    .slice()
    .sort((a, b) => b.completedAt.localeCompare(a.completedAt));

  let totalDistanceKm = 0;
  let totalDurationMinutes = 0;
  let totalElevationGainFt = 0;
  const uniqueRouteIds = new Set<string>();
  const regionMap = new Map<string, { count: number; distanceKm: number }>();
  const surfaceBreakdown: Record<SurfaceType, number> = { ...emptySurfaces };
  const mapTracks: PassportMapTrack[] = [];
  const history: PassportHistoryEntry[] = [];

  for (const completion of ownCompletions) {
    const route = routesById.get(completion.routeId) ?? null;
    const checkin =
      checkinByCompletionId.get(completion.id) ??
      latestCheckinByRouteId.get(completion.routeId) ??
      null;

    history.push({ completion, route, checkin });

    if (!route) continue;
    uniqueRouteIds.add(route.id);
    totalDistanceKm += Math.max(0, route.distanceKm);
    totalDurationMinutes += Math.max(0, route.durationMinutes);
    totalElevationGainFt += Math.max(0, route.elevationGainFt);
    surfaceBreakdown[route.surface] = (surfaceBreakdown[route.surface] ?? 0) + 1;

    const regionName = route.region.trim() || 'Unspecified region';
    const existingRegion = regionMap.get(regionName) ?? { count: 0, distanceKm: 0 };
    existingRegion.count += 1;
    existingRegion.distanceKm = Number((existingRegion.distanceKm + Math.max(0, route.distanceKm)).toFixed(1));
    regionMap.set(regionName, existingRegion);

    const pts = route.waypoints.length > 0 ? route.waypoints : [route.startPoint, route.endPoint];
    if (pts.length > 0) {
      mapTracks.push({
        routeId: route.id,
        title: route.title,
        region: regionName,
        surface: route.surface,
        completedAt: completion.completedAt,
        points: pts,
      });
    }
  }

  const regions: PassportRegionSummary[] = Array.from(regionMap.entries())
    .map(([name, stats]) => ({ name, count: stats.count, distanceKm: stats.distanceKm }))
    .sort((a, b) => b.count - a.count || b.distanceKm - a.distanceKm || a.name.localeCompare(b.name));

  const realRegionCount = regions.filter((r) => r.name !== 'Unspecified region').length;

  return {
    totalRides: ownCompletions.length,
    uniqueRoutes: uniqueRouteIds.size,
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    totalDurationMinutes: Math.round(totalDurationMinutes),
    totalElevationGainFt: Math.round(totalElevationGainFt),
    regions,
    mapTracks,
    surfaceBreakdown,
    achievements: computePassportAchievements({
      totalRides: ownCompletions.length,
      totalDistanceKm,
      totalElevationGainFt,
      uniqueRegionCount: realRegionCount,
      surfaceBreakdown,
      checkinCount: ownCheckins.length,
    }, unit),
    history,
    checkinCount: ownCheckins.length,
  };
}
