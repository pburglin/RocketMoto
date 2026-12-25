import type {
  AppState,
  RouteCompletion,
  RouteItem,
  RouteRating,
} from '../types.ts';

export const PERSONAL_BATCH_SIZE = 100;
export const PERSONAL_MAX_BATCHES = 50;
export const PERSONAL_ROUTE_CHUNK_SIZE = 50;
export const PERSONAL_ROUTE_MAX_IDS = PERSONAL_BATCH_SIZE * PERSONAL_MAX_BATCHES;

export type PersonalScopeKind = 'favorites' | 'my-list' | 'profile';

export interface PersonalScopeStatus {
  active: boolean;
  loading: boolean;
  error: string | null;
  truncated: boolean;
}

export const INITIAL_PERSONAL_SCOPE_STATUS: PersonalScopeStatus = {
  active: false,
  loading: false,
  error: null,
  truncated: false,
};

export interface OwnPersonalCollections {
  userId: string;
  bookmarkIds: string[];
  completions: RouteCompletion[];
  ratings: RouteRating[];
  ownRoutes: RouteItem[];
  truncated: boolean;
}

export function isFavoritesRoute(pathname: string): boolean {
  return /^\/(?:favorites|bookmarks)\/?$/.test(pathname);
}

export function isMyListRoute(pathname: string): boolean {
  return /^\/my-list\/?$/.test(pathname);
}

export function isProfileRoute(pathname: string): boolean {
  return /^\/profile\/?$/.test(pathname);
}

export function getPersonalScopeKind(pathname: string): PersonalScopeKind | null {
  if (isFavoritesRoute(pathname)) return 'favorites';
  if (isMyListRoute(pathname)) return 'my-list';
  if (isProfileRoute(pathname)) return 'profile';
  return null;
}

export function isPersonalScopedRoute(pathname: string): boolean {
  return getPersonalScopeKind(pathname) !== null;
}

export function clampPersonalBatchSize(size?: number): number {
  const raw = typeof size === 'number' && Number.isFinite(size) ? Math.trunc(size) : PERSONAL_BATCH_SIZE;
  return Math.min(Math.max(raw || PERSONAL_BATCH_SIZE, 1), PERSONAL_BATCH_SIZE);
}

export function clampPersonalMaxBatches(maxBatches?: number): number {
  const raw = typeof maxBatches === 'number' && Number.isFinite(maxBatches)
    ? Math.trunc(maxBatches)
    : PERSONAL_MAX_BATCHES;
  return Math.min(Math.max(raw || PERSONAL_MAX_BATCHES, 1), PERSONAL_MAX_BATCHES);
}

export function collectMissingPersonalRouteIds(
  requestedIds: readonly string[],
  existingIds: ReadonlySet<string>,
  maxIds = PERSONAL_ROUTE_MAX_IDS,
): string[] {
  const cap = Math.min(
    Math.max(Math.trunc(Number.isFinite(maxIds) ? maxIds : PERSONAL_ROUTE_MAX_IDS) || PERSONAL_ROUTE_MAX_IDS, 1),
    PERSONAL_ROUTE_MAX_IDS,
  );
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

/**
 * Extracts unique route IDs referenced inside a rider's own trip day JSON payloads.
 */
export function extractTripRouteIds(
  rows: ReadonlyArray<{ days?: unknown }>,
): string[] {
  const seen = new Set<string>();
  for (const row of rows) {
    if (!Array.isArray(row?.days)) continue;
    for (const day of row.days) {
      if (!day || typeof day !== 'object') continue;
      const rides = (day as { rides?: unknown }).rides;
      if (!Array.isArray(rides)) continue;
      for (const ride of rides) {
        if (!ride || typeof ride !== 'object') continue;
        const routeId = (ride as { routeId?: unknown }).routeId;
        if (typeof routeId === 'string') {
          const trimmed = routeId.trim();
          if (trimmed) seen.add(trimmed);
        }
      }
    }
  }
  return Array.from(seen);
}

/**
 * Merges batch-loaded personal route summaries into AppState without overwriting
 * routes that have already been hydrated with full detail records.
 */
export function mergePersonalRoutes(
  prev: AppState,
  incomingRoutes: readonly RouteItem[],
  detailIds: ReadonlySet<string>,
): AppState {
  if (incomingRoutes.length === 0) return prev;
  const existingById = new Map<string, RouteItem>();
  for (const r of prev.routes) existingById.set(r.id, r);

  const nextRoutes = [...prev.routes];
  let changed = false;

  for (const route of incomingRoutes) {
    if (!route?.id) continue;
    if (detailIds.has(route.id)) continue;
    if (existingById.has(route.id)) continue;
    existingById.set(route.id, route);
    nextRoutes.push(route);
    changed = true;
  }

  return changed ? { ...prev, routes: nextRoutes } : prev;
}

/**
 * Merges strictly the signed-in rider's own collections (bookmarks, completions,
 * ratings, and optional own created routes) into AppState.
 * Refuses to commit if expectedUserId does not match both collections.userId and
 * prev.activeUserId so stale async responses can never bleed across accounts.
 */
export function mergeOwnPersonalCollections(
  prev: AppState,
  collections: OwnPersonalCollections,
  expectedUserId: string | null,
  detailIds: ReadonlySet<string>,
  options?: { includeOwnRoutes?: boolean },
): AppState {
  if (!expectedUserId || collections.userId !== expectedUserId || prev.activeUserId !== expectedUserId) {
    return prev;
  }

  const uniqueBookmarks = Array.from(new Set(collections.bookmarkIds));
  const otherCompletions = prev.completions.filter((c) => c.userId !== expectedUserId);
  const otherRatings = prev.ratings.filter((r) => r.userId !== expectedUserId);

  let nextRoutes = prev.routes;
  if (options?.includeOwnRoutes && collections.ownRoutes.length > 0) {
    const merged = mergePersonalRoutes(
      { ...prev, routes: nextRoutes },
      collections.ownRoutes,
      detailIds,
    );
    nextRoutes = merged.routes;
  }

  return {
    ...prev,
    routes: nextRoutes,
    bookmarks: {
      [expectedUserId]: uniqueBookmarks,
    },
    completions: [...collections.completions, ...otherCompletions],
    ratings: [...collections.ratings, ...otherRatings],
  };
}
