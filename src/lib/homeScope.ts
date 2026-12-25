import type {
  AppState,
  LatLng,
  RouteActivityInfo,
  RouteActivityKind,
  RouteCompletion,
  RouteItem,
  RouteRating,
} from '../types.ts';

export const HOME_NEARBY_LIMIT = 50;
export const HOME_COLLECTION_MAX_IDS = 200;
export const HOME_ACTIVITY_CHUNK_SIZE = 50;
export const HOME_ACTIVITY_MAX_ROWS = 200;

export type HomeNearbySource = 'rpc_bounds' | 'rpc_page' | 'unavailable';

export interface HomeScopeStatus {
  active: boolean;
  nearbyLoading: boolean;
  nearbyError: string | null;
  nearbyOriginKey: string;
  nearbyTotal: number;
  nearbyTruncated: boolean;
  nearbySource: HomeNearbySource | null;
  collectionsLoading: boolean;
  collectionsError: string | null;
  collectionsTruncated: boolean;
}

export const INITIAL_HOME_SCOPE_STATUS: HomeScopeStatus = {
  active: false,
  nearbyLoading: false,
  nearbyError: null,
  nearbyOriginKey: '',
  nearbyTotal: 0,
  nearbyTruncated: false,
  nearbySource: null,
  collectionsLoading: false,
  collectionsError: null,
  collectionsTruncated: false,
};

export interface HomeRouteBuckets {
  nearbyIds: Set<string>;
  collectionIds: Set<string>;
  detailIds: Set<string>;
}

export function createEmptyHomeRouteBuckets(): HomeRouteBuckets {
  return {
    nearbyIds: new Set<string>(),
    collectionIds: new Set<string>(),
    detailIds: new Set<string>(),
  };
}

export function isHomeRoute(pathname: string): boolean {
  return pathname === '/';
}

export function makeHomeOriginKey(coords: LatLng | null | undefined): string {
  if (!coords || !Number.isFinite(coords.lat) || !Number.isFinite(coords.lng)) {
    return '';
  }
  return `${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}`;
}

export function clampHomeNearbyLimit(limit?: number): number {
  const raw = typeof limit === 'number' && Number.isFinite(limit) ? Math.trunc(limit) : HOME_NEARBY_LIMIT;
  return Math.min(Math.max(raw || HOME_NEARBY_LIMIT, 1), HOME_NEARBY_LIMIT);
}

export function clampHomeCollectionMaxIds(maxIds?: number): number {
  const raw = typeof maxIds === 'number' && Number.isFinite(maxIds)
    ? Math.trunc(maxIds)
    : HOME_COLLECTION_MAX_IDS;
  return Math.min(Math.max(raw || HOME_COLLECTION_MAX_IDS, 1), HOME_COLLECTION_MAX_IDS);
}

export function collectMissingHomeRouteIds(
  requestedIds: readonly string[],
  existingIds: ReadonlySet<string>,
  maxIds = HOME_COLLECTION_MAX_IDS,
): string[] {
  const cap = clampHomeCollectionMaxIds(maxIds);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of requestedIds) {
    if (out.length >= cap) break;
    if (typeof raw !== 'string') continue;
    const id = raw.trim();
    if (!id || seen.has(id) || existingIds.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function parseTimeMs(iso?: string | null): number {
  if (!iso || typeof iso !== 'string') return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

export function buildScopedActivityMap(
  commentRows: ReadonlyArray<{ route_id?: unknown; created_at?: unknown }>,
  completionRows: ReadonlyArray<{ route_id?: unknown; completed_at?: unknown }>,
): Record<string, RouteActivityInfo> {
  const best = new Map<string, { ms: number; at: string; kind: RouteActivityKind }>();

  const consider = (routeId: unknown, iso: unknown, kind: RouteActivityKind) => {
    if (typeof routeId !== 'string' || !routeId || typeof iso !== 'string' || !iso) return;
    const ms = parseTimeMs(iso);
    if (ms <= 0) return;
    const prev = best.get(routeId);
    if (!prev || ms > prev.ms) {
      best.set(routeId, { ms, at: iso, kind });
    }
  };

  for (const row of commentRows) {
    consider(row.route_id, row.created_at, 'comment');
  }
  for (const row of completionRows) {
    consider(row.route_id, row.completed_at, 'completed');
  }

  const out: Record<string, RouteActivityInfo> = {};
  for (const [routeId, entry] of best.entries()) {
    out[routeId] = {
      lastActivityAt: entry.at,
      kind: entry.kind,
    };
  }
  return out;
}

/**
 * Merges a new bounded nearby batch for the active origin into AppState.
 * Prunes routes that belonged ONLY to the previous origin's nearby batch
 * while keeping hydrated collection (Favorites/My List) and detail routes.
 */
export function mergeHomeNearbyState(
  prev: AppState,
  buckets: HomeRouteBuckets,
  nearbyRoutes: readonly RouteItem[],
  scopedActivity?: Record<string, RouteActivityInfo>,
): { state: AppState; buckets: HomeRouteBuckets } {
  const nextNearbyIds = new Set<string>();
  const incomingById = new Map<string, RouteItem>();
  for (const route of nearbyRoutes) {
    if (!route?.id || incomingById.has(route.id)) continue;
    incomingById.set(route.id, route);
    nextNearbyIds.add(route.id);
  }

  const nextRoutes: RouteItem[] = [];
  const keptIds = new Set<string>();

  for (const existing of prev.routes) {
    const id = existing.id;
    const keepForOtherBucket = buckets.collectionIds.has(id) || buckets.detailIds.has(id);
    if (buckets.detailIds.has(id)) {
      // Never overwrite a full detail-hydrated route with a card summary.
      nextRoutes.push(existing);
      keptIds.add(id);
      continue;
    }
    const replacement = incomingById.get(id);
    if (replacement) {
      nextRoutes.push(replacement);
      keptIds.add(id);
      continue;
    }
    if (keepForOtherBucket || !buckets.nearbyIds.has(id)) {
      nextRoutes.push(existing);
      keptIds.add(id);
    }
  }

  for (const [id, route] of incomingById.entries()) {
    if (!keptIds.has(id)) {
      nextRoutes.push(route);
      keptIds.add(id);
    }
  }

  // Keep serverActivity bounded to currently retained route IDs plus incoming activity.
  const nextActivity: Record<string, RouteActivityInfo> = {};
  if (prev.serverActivity) {
    for (const [routeId, info] of Object.entries(prev.serverActivity)) {
      if (keptIds.has(routeId)) {
        nextActivity[routeId] = info;
      }
    }
  }
  if (scopedActivity) {
    for (const [routeId, info] of Object.entries(scopedActivity)) {
      if (keptIds.has(routeId)) {
        nextActivity[routeId] = info;
      }
    }
  }

  return {
    state: {
      ...prev,
      routes: nextRoutes,
      serverActivity: nextActivity,
      manualLocation: prev.manualLocation,
    },
    buckets: {
      nearbyIds: nextNearbyIds,
      collectionIds: new Set(buckets.collectionIds),
      detailIds: new Set(buckets.detailIds),
    },
  };
}

/**
 * Merges capped batch-loaded collection route summaries (Favorites / My List)
 * without overwriting detail-hydrated routes or dropping current nearby routes.
 */
export function mergeHomeCollectionRoutes(
  prev: AppState,
  buckets: HomeRouteBuckets,
  collectionRoutes: readonly RouteItem[],
): { state: AppState; buckets: HomeRouteBuckets } {
  if (collectionRoutes.length === 0) {
    return { state: prev, buckets };
  }
  const nextCollectionIds = new Set(buckets.collectionIds);
  const existingById = new Map<string, RouteItem>();
  for (const r of prev.routes) existingById.set(r.id, r);

  const nextRoutes = [...prev.routes];
  let changed = false;

  for (const route of collectionRoutes) {
    if (!route?.id) continue;
    nextCollectionIds.add(route.id);
    if (buckets.detailIds.has(route.id)) continue;
    if (existingById.has(route.id)) continue;
    existingById.set(route.id, route);
    nextRoutes.push(route);
    changed = true;
  }

  return {
    state: changed ? { ...prev, routes: nextRoutes } : prev,
    buckets: {
      nearbyIds: new Set(buckets.nearbyIds),
      collectionIds: nextCollectionIds,
      detailIds: new Set(buckets.detailIds),
    },
  };
}

export interface OwnHomeCollections {
  userId: string;
  bookmarkIds: string[];
  completions: RouteCompletion[];
  ratings: RouteRating[];
  truncated: boolean;
}

/**
 * Merges the signed-in rider's own capped collections into AppState.
 * Refuses to commit if activeUserId does not match collections.userId so
 * stale responses from another rider can never bleed across accounts.
 */
export function mergeHomeOwnCollections(
  prev: AppState,
  collections: OwnHomeCollections,
  expectedUserId: string | null,
): AppState {
  if (!expectedUserId || collections.userId !== expectedUserId || prev.activeUserId !== expectedUserId) {
    return prev;
  }
  const uniqueBookmarks = Array.from(new Set(collections.bookmarkIds));
  const otherCompletions = prev.completions.filter((c) => c.userId !== expectedUserId);
  const otherRatings = prev.ratings.filter((r) => r.userId !== expectedUserId);

  return {
    ...prev,
    bookmarks: {
      [expectedUserId]: uniqueBookmarks,
    },
    completions: [...collections.completions, ...otherCompletions],
    ratings: [...collections.ratings, ...otherRatings],
  };
}
