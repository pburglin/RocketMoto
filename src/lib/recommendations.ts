import { formatDistance, haversineKm } from './geo.ts';
import { HOME_RADIUS_KM } from './nearby.ts';
import type {
  DistanceUnit,
  LatLng,
  RouteActivityInfo,
  RouteItem,
  RouteTag,
  SurfaceType,
} from '../types.ts';
import type { BikeSkillLevel, GarageBike, RiderPrivatePrefs } from './riderPrefs.ts';
import type { RideQueueItem } from './rideQueue.ts';
import type { PersistedExplorePrefs } from './explorePreferences.ts';

export type RecommendationMode =
  | 'personalized'
  | 'local-picks'
  | 'personalization-off'
  | 'needs-origin';

export type BikeFitStatus = 'great' | 'good' | 'caution' | 'mismatch';

export interface BikeCompatibility {
  bikeName: string;
  status: BikeFitStatus;
  scoreDelta: number;
  rangeStatus: 'ok' | 'tight' | 'exceeds';
  terrainStatus: 'match' | 'partial' | 'mismatch' | 'unknown';
  skillStatus: 'match' | 'stretch' | 'above' | 'unknown';
  summary: string;
  details: string[];
}

export interface RecommendedRoute {
  route: RouteItem;
  distanceFromUserKm: number;
  score: number;
  reasons: string[];
  compatibility: BikeCompatibility | null;
}

export interface RecommendationResult {
  mode: RecommendationMode;
  hasOrigin: boolean;
  items: RecommendedRoute[];
  eligibleCount: number;
  favoriteSignalCount: number;
  queueSignalCount: number;
  hiddenDismissedCount: number;
}

export interface RecommendationFilters {
  surface?: 'all' | Exclude<SurfaceType, 'unknown'>;
  maxRouteKm?: number | null;
  requiredTags?: RouteTag[];
  difficulty?: 'all' | Exclude<RouteItem['difficulty'], 'Unknown'>;
  includeCompleted?: boolean;
}

const SKILL_RANK: Record<BikeSkillLevel, number> = {
  Beginner: 1,
  Intermediate: 2,
  Advanced: 3,
  Expert: 4,
};

const DIFFICULTY_RANK: Record<Exclude<RouteItem['difficulty'], 'Unknown'>, number> = {
  Easy: 1,
  Moderate: 1,
  Technical: 2,
  Backcountry: 3,
};

interface CollectionSignalProfile {
  count: number;
  surfaces: Map<Exclude<SurfaceType, 'unknown'>, number>;
  tags: Map<RouteTag, number>;
  difficulties: Map<Exclude<RouteItem['difficulty'], 'Unknown'>, number>;
  avgLengthKm: number | null;
}

function buildCollectionProfile(routes: RouteItem[]): CollectionSignalProfile {
  const surfaces = new Map<Exclude<SurfaceType, 'unknown'>, number>();
  const tags = new Map<RouteTag, number>();
  const difficulties = new Map<Exclude<RouteItem['difficulty'], 'Unknown'>, number>();
  let totalKm = 0;
  let lengthCount = 0;

  for (const route of routes) {
    if (route.surface !== 'unknown') {
      surfaces.set(route.surface, (surfaces.get(route.surface) ?? 0) + 1);
    }
    for (const tag of route.tags) {
      tags.set(tag, (tags.get(tag) ?? 0) + 1);
    }
    if (route.difficulty !== 'Unknown') {
      difficulties.set(route.difficulty, (difficulties.get(route.difficulty) ?? 0) + 1);
    }
    if (Number.isFinite(route.distanceKm) && route.distanceKm > 0) {
      totalKm += route.distanceKm;
      lengthCount += 1;
    }
  }

  return {
    count: routes.length,
    surfaces,
    tags,
    difficulties,
    avgLengthKm: lengthCount > 0 ? totalKm / lengthCount : null,
  };
}

function parseTimeMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

/**
 * Evaluates an active garage bike against public route metadata without
 * guessing unknown surface or difficulty fields.
 */
export function evaluateBikeCompatibility(
  route: RouteItem,
  bike: GarageBike,
  distanceUnit: DistanceUnit = 'mi',
): BikeCompatibility {
  const details: string[] = [];
  let scoreDelta = 0;

  // 1. Range check
  let rangeStatus: BikeCompatibility['rangeStatus'] = 'ok';
  if (Number.isFinite(route.distanceKm) && route.distanceKm > 0 && bike.rangeKm > 0) {
    const ratio = route.distanceKm / bike.rangeKm;
    if (ratio > 1) {
      rangeStatus = 'exceeds';
      scoreDelta -= 28;
      details.push(
        `Exceeds ${bike.name} range (${formatDistance(route.distanceKm, distanceUnit, 0)} vs ${formatDistance(bike.rangeKm, distanceUnit, 0)})`,
      );
    } else if (ratio >= 0.8) {
      rangeStatus = 'tight';
      scoreDelta -= 8;
      details.push(
        `Near ${bike.name} fuel range (${Math.round(ratio * 100)}% of tank)`,
      );
    } else {
      scoreDelta += 6;
      details.push(`Within ${bike.name} range`);
    }
  }

  // 2. Terrain / surface check
  const terrainSet = new Set(bike.terrain.map((t) => t.toLowerCase()));
  let terrainStatus: BikeCompatibility['terrainStatus'] = 'unknown';
  if (terrainSet.size > 0 && route.surface !== 'unknown') {
    const routeTags = route.tags.map((t) => t.toLowerCase());
    const directSurface = terrainSet.has(route.surface);
    const dirtCapable = terrainSet.has('gravel') || terrainSet.has('dirt');
    const pavedCapable = terrainSet.has('paved') || terrainSet.has('street') || terrainSet.has('touring');
    const tagMatches = routeTags.filter((t) => terrainSet.has(t));

    if (directSurface || (route.surface === 'mixed' && dirtCapable && pavedCapable)) {
      terrainStatus = 'match';
      scoreDelta += 14 + Math.min(tagMatches.length * 2, 6);
      details.push(`Matches ${bike.name} ${route.surface} terrain`);
    } else if (route.surface === 'mixed' && (dirtCapable || pavedCapable)) {
      terrainStatus = 'partial';
      scoreDelta += 2;
      details.push(`Partial terrain match for mixed surface`);
    } else if (route.surface === 'gravel' && !dirtCapable) {
      terrainStatus = 'mismatch';
      scoreDelta -= 22;
      details.push(`Gravel surface is outside ${bike.name} terrain setup`);
    } else if (route.surface === 'paved' && !pavedCapable) {
      terrainStatus = 'partial';
      scoreDelta -= 4;
      details.push(`Paved road (bike set to off-pavement focus)`);
    } else if (tagMatches.length > 0) {
      terrainStatus = 'partial';
      scoreDelta += 4;
      details.push(`Matches ${tagMatches.slice(0, 2).join(', ')} preference`);
    }
  }

  // 3. Skill check
  let skillStatus: BikeCompatibility['skillStatus'] = 'unknown';
  if (route.difficulty !== 'Unknown') {
    const bikeLevel = SKILL_RANK[bike.skill];
    const reqLevel = DIFFICULTY_RANK[route.difficulty];
    if (reqLevel <= bikeLevel) {
      skillStatus = 'match';
      scoreDelta += 6;
      details.push(`${route.difficulty} fits ${bike.skill} skill`);
    } else if (reqLevel - bikeLevel === 1) {
      skillStatus = 'stretch';
      scoreDelta -= 6;
      details.push(`${route.difficulty} is a step above ${bike.skill}`);
    } else {
      skillStatus = 'above';
      scoreDelta -= 20;
      details.push(`${route.difficulty} exceeds ${bike.skill} skill preference`);
    }
  }

  let status: BikeFitStatus = 'good';
  if (rangeStatus === 'exceeds' || terrainStatus === 'mismatch' || skillStatus === 'above') {
    status = 'mismatch';
  } else if (rangeStatus === 'tight' || terrainStatus === 'partial' || skillStatus === 'stretch') {
    status = 'caution';
  } else if (terrainStatus === 'match' && rangeStatus === 'ok') {
    status = 'great';
  }

  const summary =
    status === 'great'
      ? `Great fit for ${bike.name}`
      : status === 'good'
        ? `Compatible with ${bike.name}`
        : status === 'caution'
          ? `Check notes for ${bike.name}`
          : `Stretch for ${bike.name}`;

  return {
    bikeName: bike.name,
    status,
    scoreDelta,
    rangeStatus,
    terrainStatus,
    skillStatus,
    summary,
    details,
  };
}

function surfaceLabel(surface: SurfaceType): string {
  if (surface === 'paved') return 'paved';
  if (surface === 'mixed') return 'mixed-surface';
  if (surface === 'gravel') return 'gravel';
  return 'route';
}

/**
 * Ranks unseen nearby routes for signed-in riders (RM-104 + RM-106 + RM-201).
 * Privacy rule: NEVER inspects private notes from My List, completions, or comments.
 * Ranking runs strictly AFTER applying origin, radius, visibility, completion,
 * My List exclusion, dismissals, and explicit filters.
 */
export function buildRecommendations(input: {
  routes: RouteItem[];
  origin: LatLng | null;
  favoriteIds: string[];
  queueRouteIds: string[];
  completedIds: string[];
  activityMap: Record<string, RouteActivityInfo>;
  prefs: RiderPrivatePrefs;
  activeBike: GarageBike | null;
  distanceUnit?: DistanceUnit;
  radiusKm?: number;
  limit?: number;
  filters?: RecommendationFilters;
}): RecommendationResult {
  const distanceUnit = input.distanceUnit ?? 'mi';
  const radiusKm = input.radiusKm ?? HOME_RADIUS_KM;
  const limit = Math.max(1, Math.min(input.limit ?? 6, 24));
  const filters = input.filters ?? {};

  if (!input.origin) {
    return {
      mode: 'needs-origin',
      hasOrigin: false,
      items: [],
      eligibleCount: 0,
      favoriteSignalCount: 0,
      queueSignalCount: 0,
      hiddenDismissedCount: 0,
    };
  }

  // Deduplicate input catalog by route ID first.
  const routeById = new Map<string, RouteItem>();
  for (const route of input.routes) {
    if (!route?.id || routeById.has(route.id)) continue;
    routeById.set(route.id, route);
  }
  const uniqueRoutes = Array.from(routeById.values());

  const favSet = new Set(input.favoriteIds.filter((id) => routeById.has(id)));
  const queueSet = new Set(input.queueRouteIds.filter((id) => routeById.has(id)));
  const completedSet = new Set(input.completedIds);
  const dismissedSet = new Set(input.prefs.dismissedRouteIds);

  // Build soft down-weight maps from explicitly dismissed route hints ("fewer like this").
  const dismissedSurfacePenalty = new Map<string, number>();
  const dismissedTagPenalty = new Map<string, number>();
  for (const hint of input.prefs.dismissedSignals) {
    if (hint.surface) {
      dismissedSurfacePenalty.set(
        hint.surface,
        (dismissedSurfacePenalty.get(hint.surface) ?? 0) + 1,
      );
    }
    for (const tag of hint.tags) {
      dismissedTagPenalty.set(tag, (dismissedTagPenalty.get(tag) ?? 0) + 1);
    }
  }

  // Build independent signal profiles from Favorites and My List (public route fields only).
  const favoriteRoutes = Array.from(favSet)
    .map((id) => routeById.get(id)!)
    .filter(Boolean);
  const queueRoutes = Array.from(queueSet)
    .map((id) => routeById.get(id)!)
    .filter(Boolean);

  const favProfile = buildCollectionProfile(favoriteRoutes);
  const queueProfile = buildCollectionProfile(queueRoutes);
  const hasCollectionSignals = favProfile.count > 0 || queueProfile.count > 0;

  const requiredTags = (filters.requiredTags ?? []).map((t) => t.toLowerCase());

  // 1. Apply hard eligibility & explicit filters BEFORE ranking.
  let hiddenDismissedCount = 0;
  const eligible: Array<{ route: RouteItem; distanceFromUserKm: number }> = [];

  for (const route of uniqueRoutes) {
    const distanceFromUserKm = haversineKm(input.origin, route.startPoint);
    if (!Number.isFinite(distanceFromUserKm) || distanceFromUserKm > radiusKm) continue;
    if (queueSet.has(route.id)) continue; // Already queued rides stay in RM-105.
    if (favSet.has(route.id)) continue; // Recommend unseen routes only.
    if (!filters.includeCompleted && completedSet.has(route.id)) continue;
    if (dismissedSet.has(route.id)) {
      hiddenDismissedCount += 1;
      continue;
    }

    // Explicit filters
    if (filters.surface && filters.surface !== 'all' && route.surface !== filters.surface) {
      continue;
    }
    if (
      typeof filters.maxRouteKm === 'number' &&
      Number.isFinite(filters.maxRouteKm) &&
      filters.maxRouteKm > 0 &&
      route.distanceKm > filters.maxRouteKm
    ) {
      continue;
    }
    if (
      filters.difficulty &&
      filters.difficulty !== 'all' &&
      route.difficulty !== filters.difficulty
    ) {
      continue;
    }
    if (requiredTags.length > 0) {
      const routeTagSet = new Set(route.tags.map((t) => t.toLowerCase()));
      if (!requiredTags.every((t) => routeTagSet.has(t))) continue;
    }

    eligible.push({ route, distanceFromUserKm });
  }

  const mode: RecommendationMode = !input.prefs.personalizationEnabled
    ? 'personalization-off'
    : hasCollectionSignals
      ? 'personalized'
      : 'local-picks';

  // 2. Score eligible candidates transparently using actual signals.
  const scored: RecommendedRoute[] = eligible.map(({ route, distanceFromUserKm }) => {
    const reasons: string[] = [];
    let score = 0;

    // Gentle proximity bonus (max 10 pts)
    const proximityBonus = Math.max(0, 10 * (1 - distanceFromUserKm / Math.max(radiusKm, 1)));
    score += proximityBonus;

    // Community freshness / score baseline for tie-breaking & empty-account local picks
    const baseNetVotes = route.baseUpvotes - route.baseDownvotes;
    const activityMs = parseTimeMs(
      input.activityMap[route.id]?.lastActivityAt ?? route.updatedAt ?? route.createdAt,
    );
    const voteBonus = Math.min(Math.max(baseNetVotes * 0.12, -4), 8);
    score += voteBonus;

    if (mode === 'personalized') {
      // Surface signals (separate attribution for Favorites vs My List)
      if (route.surface !== 'unknown') {
        const favSurf = favProfile.surfaces.get(route.surface) ?? 0;
        const queueSurf = queueProfile.surfaces.get(route.surface) ?? 0;
        if (favSurf > 0) {
          score += 14 * (favSurf / favProfile.count);
        }
        if (queueSurf > 0) {
          score += 16 * (queueSurf / queueProfile.count);
        }
        if (favSurf > 0 && queueSurf > 0) {
          reasons.push(`Matches ${surfaceLabel(route.surface)} rides in Favorites & My list`);
        } else if (queueSurf > 0) {
          reasons.push(`Matches ${surfaceLabel(route.surface)} rides in My list`);
        } else if (favSurf > 0) {
          reasons.push(`Matches ${surfaceLabel(route.surface)} rides in Favorites`);
        }
      }

      // Tag signals (weighted independently per collection)
      const matchedFavTags: string[] = [];
      const matchedQueueTags: string[] = [];
      for (const tag of route.tags) {
        const fCount = favProfile.tags.get(tag) ?? 0;
        const qCount = queueProfile.tags.get(tag) ?? 0;
        if (fCount > 0) {
          score += 6 * (fCount / favProfile.count);
          matchedFavTags.push(tag);
        }
        if (qCount > 0) {
          score += 7 * (qCount / queueProfile.count);
          matchedQueueTags.push(tag);
        }
      }
      if (matchedQueueTags.length > 0 && matchedFavTags.length > 0) {
        const shared = Array.from(new Set([...matchedQueueTags, ...matchedFavTags])).slice(0, 2);
        reasons.push(`Shares ${shared.join(', ')} with your saved rides`);
      } else if (matchedQueueTags.length > 0) {
        reasons.push(`Shares ${matchedQueueTags.slice(0, 2).join(', ')} with My list`);
      } else if (matchedFavTags.length > 0) {
        reasons.push(`Shares ${matchedFavTags.slice(0, 2).join(', ')} with Favorites`);
      }

      // Difficulty signals (separate attribution for Favorites vs My List)
      if (route.difficulty !== 'Unknown') {
        const fDiff = favProfile.difficulties.get(route.difficulty) ?? 0;
        const qDiff = queueProfile.difficulties.get(route.difficulty) ?? 0;
        if (fDiff > 0) score += 8 * (fDiff / favProfile.count);
        if (qDiff > 0) score += 9 * (qDiff / queueProfile.count);
        if (fDiff > 0 && qDiff > 0) {
          reasons.push(`${route.difficulty} difficulty aligns with Favorites & My list`);
        } else if (qDiff > 0) {
          reasons.push(`${route.difficulty} difficulty aligns with My list`);
        } else if (fDiff > 0) {
          reasons.push(`${route.difficulty} difficulty aligns with Favorites`);
        }
      }

      // Length similarity signal
      const targetLengths: number[] = [];
      if (favProfile.avgLengthKm !== null) targetLengths.push(favProfile.avgLengthKm);
      if (queueProfile.avgLengthKm !== null) targetLengths.push(queueProfile.avgLengthKm);
      if (targetLengths.length > 0 && route.distanceKm > 0) {
        const avgTarget =
          targetLengths.reduce((acc, v) => acc + v, 0) / targetLengths.length;
        const relDiff = Math.abs(route.distanceKm - avgTarget) / Math.max(avgTarget, 10);
        if (relDiff <= 0.35) {
          score += 8 * (1 - relDiff);
          reasons.push(`Similar length (~${formatDistance(route.distanceKm, distanceUnit, 0)})`);
        }
      }

      // Soft penalty from "fewer like this" signals (RM-106)
      if (route.surface !== 'unknown') {
        const surfPen = dismissedSurfacePenalty.get(route.surface) ?? 0;
        if (surfPen > 0) score -= Math.min(surfPen * 4, 12);
      }
      for (const tag of route.tags) {
        const tagPen = dismissedTagPenalty.get(tag) ?? 0;
        if (tagPen > 0) score -= Math.min(tagPen * 1.5, 6);
      }
    } else {
      // Neutral local picks: rank by community activity, votes, and proximity
      if (activityMs > 0) {
        score += 4;
      }
      reasons.push(`Local pick · ${formatDistance(distanceFromUserKm, distanceUnit, 0)} from origin`);
    }

    // Active garage bike compatibility (RM-201)
    let compatibility: BikeCompatibility | null = null;
    if (input.activeBike) {
      compatibility = evaluateBikeCompatibility(route, input.activeBike, distanceUnit);
      score += compatibility.scoreDelta;
      if (compatibility.status === 'great' || compatibility.status === 'mismatch') {
        reasons.push(compatibility.summary);
      }
    }

    if (reasons.length === 0) {
      reasons.push(`Nearby route · ${formatDistance(distanceFromUserKm, distanceUnit, 0)} from origin`);
    }

    return {
      route,
      distanceFromUserKm,
      score: Math.round(score * 100) / 100,
      reasons: reasons.slice(0, 3),
      compatibility,
    };
  });

  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.distanceFromUserKm - b.distanceFromUserKm ||
      a.route.id.localeCompare(b.route.id),
  );

  return {
    mode,
    hasOrigin: true,
    items: scored.slice(0, limit),
    eligibleCount: eligible.length,
    favoriteSignalCount: favProfile.count,
    queueSignalCount: queueProfile.count,
    hiddenDismissedCount,
  };
}

export interface ResumeSummary {
  nextRoute: RouteItem | null;
  nextPosition: number; // 1-based position in My List, or 0 if none
  nextDistanceFromUserKm: number | null;
  queueTotalCount: number;
  completedCount: number;
  unavailableCount: number;
  favoritesCount: number;
  favoritePreviews: Array<{ id: string; title: string }>;
  lastExploreLink: { href: string; label: string } | null;
}

/**
 * Builds the RM-105 "Pick up where I left off" summary for signed-in Home.
 * Skips completed and unavailable routes without mutating My List order.
 * Strictly excludes private queue notes so shared-device Home never leaks notes.
 */
export function buildResumeSummary(input: {
  queueItems: RideQueueItem[];
  routes: RouteItem[];
  favoriteIds: string[];
  completedIds?: string[];
  origin: LatLng | null;
  explorePrefs: PersistedExplorePrefs | null;
}): ResumeSummary {
  const routeById = new Map<string, RouteItem>();
  for (const r of input.routes) {
    if (r?.id) routeById.set(r.id, r);
  }
  const completedSet = new Set(input.completedIds ?? []);

  let nextRoute: RouteItem | null = null;
  let nextPosition = 0;
  let completedCount = 0;
  let unavailableCount = 0;

  for (let i = 0; i < input.queueItems.length; i += 1) {
    const found = routeById.get(input.queueItems[i].routeId);
    if (!found) {
      unavailableCount += 1;
      continue;
    }
    if (completedSet.has(found.id)) {
      completedCount += 1;
      continue;
    }
    if (!nextRoute) {
      nextRoute = found;
      nextPosition = i + 1;
    }
  }

  const nextDistanceFromUserKm =
    nextRoute && input.origin ? haversineKm(input.origin, nextRoute.startPoint) : null;

  const uniqueFavIds = Array.from(new Set(input.favoriteIds)).filter((id) =>
    routeById.has(id),
  );
  const favoritePreviews = uniqueFavIds.slice(0, 3).map((id) => {
    const r = routeById.get(id)!;
    return { id: r.id, title: r.shortTitle || r.title };
  });

  const lastExploreLink = buildLastExploreLink(input.explorePrefs);

  return {
    nextRoute,
    nextPosition,
    nextDistanceFromUserKm,
    queueTotalCount: input.queueItems.length,
    completedCount,
    unavailableCount,
    favoritesCount: uniqueFavIds.length,
    favoritePreviews,
    lastExploreLink,
  };
}

export function buildLastExploreLink(
  prefs: PersistedExplorePrefs | null,
): { href: string; label: string } | null {
  if (!prefs) return null;
  const params = new URLSearchParams();
  const labels: string[] = [];

  if (prefs.query.trim()) {
    params.set('q', prefs.query.trim());
    labels.push(`"${prefs.query.trim()}"`);
  }
  if (prefs.origin?.mode === 'manual' && prefs.origin.label) {
    labels.push(prefs.origin.label);
  } else if (prefs.origin?.mode === 'near_me') {
    labels.push('Near me');
  }
  if (prefs.surface && prefs.surface !== 'all') {
    params.set('surface', prefs.surface);
    labels.push(prefs.surface);
  }
  if (prefs.tags && prefs.tags.length > 0) {
    for (const tag of prefs.tags) params.append('tag', tag);
    labels.push(prefs.tags.slice(0, 2).join(', '));
  }
  // The rider's persisted Explore state restores map bounds privately.
  if (prefs.bounds) labels.push('Saved map area');
  if ((prefs.maxFromUser || prefs.maxRouteLength) && prefs.distanceUnit) {
    params.set('unit', prefs.distanceUnit);
  }
  if (prefs.maxFromUser) {
    params.set('radius', prefs.maxFromUser);
  }
  if (prefs.maxRouteLength) {
    params.set('maxLen', prefs.maxRouteLength);
  }
  if (prefs.sortBy && prefs.sortBy !== 'distance') {
    params.set('sort', prefs.sortBy);
  }
  if (prefs.hideCompleted) {
    params.set('hideDone', '1');
  }
  if (prefs.viewMode && prefs.viewMode !== 'split') {
    params.set('view', prefs.viewMode);
  }

  const hasCriteria = labels.length > 0 || params.toString().length > 0;
  if (!hasCriteria) return null;

  const qs = params.toString();
  return {
    href: qs ? `/search?${qs}` : '/search',
    label: labels.slice(0, 3).join(' · ') || 'Saved filters',
  };
}
