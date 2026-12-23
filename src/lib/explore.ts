import type { SupabaseClient } from '@supabase/supabase-js';
import type { ComputedRouteStats, DistanceUnit, LatLng, RouteItem, RouteTag } from '../types.ts';
import { milesToKm } from './geo.ts';
import { readRoute } from './legacy.ts';

export const EXPLORE_PAGE_SIZE = 20;
export const EXPLORE_DEBOUNCE_MS = 250;

export type ExploreSortOption = 'distance' | 'routeDistance' | 'popularity' | 'newest';
export type ExploreSurfaceFilter = 'all' | 'paved' | 'mixed' | 'gravel';

export interface ExploreFilters {
  query: string;
  tags: RouteTag[];
  surface: ExploreSurfaceFilter;
  maxFromUser: string;
  maxRouteLength: string;
  sortBy: ExploreSortOption;
  hideCompleted: boolean;
  distanceUnit: DistanceUnit;
  signedIn: boolean;
}

export interface ExploreRouteEntry {
  route: RouteItem;
  stats: ComputedRouteStats;
}

export interface ExplorePageResult {
  items: ExploreRouteEntry[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
}

export function isSearchRoute(pathname: string): boolean {
  return /^\/search\/?$/.test(pathname);
}

export function toKmLimit(raw: string, unit: DistanceUnit): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return unit === 'mi' ? milesToKm(parsed) : parsed;
}

export function dedupeExploreEntries(
  existing: ExploreRouteEntry[],
  incoming: ExploreRouteEntry[],
): ExploreRouteEntry[] {
  if (incoming.length === 0) return existing;
  const seen = new Set<string>(existing.map((entry) => entry.route.id));
  const merged = [...existing];
  for (const entry of incoming) {
    if (!seen.has(entry.route.id)) {
      seen.add(entry.route.id);
      merged.push(entry);
    }
  }
  return merged;
}

export function compareExploreIds(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function filterAndSortExploreEntries(
  entries: ExploreRouteEntry[],
  filters: ExploreFilters,
): ExploreRouteEntry[] {
  const q = filters.query.trim().toLowerCase();
  const maxFromKm = toKmLimit(filters.maxFromUser, filters.distanceUnit);
  const maxLenKm = toKmLimit(filters.maxRouteLength, filters.distanceUnit);
  const reqTags = Array.from(new Set(filters.tags.map((t) => t.toLowerCase())));

  const list = entries.filter(({ route, stats }) => {
    if (q) {
      const hay = `${route.title} ${route.subtitle} ${route.region} ${route.description} ${route.surface} ${route.tags.join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (filters.surface !== 'all' && route.surface !== filters.surface) return false;
    if (reqTags.length > 0) {
      const routeTags = new Set(route.tags.map((t) => t.toLowerCase()));
      if (!reqTags.every((tag) => routeTags.has(tag))) return false;
    }
    if (maxLenKm !== null && route.distanceKm > maxLenKm) return false;
    if (
      maxFromKm !== null &&
      stats.distanceFromUserKm !== null &&
      stats.distanceFromUserKm > maxFromKm
    ) {
      return false;
    }
    if (filters.hideCompleted && filters.signedIn && stats.isCompleted) return false;
    return true;
  });

  list.sort((a, b) => {
    let diff = 0;
    if (filters.sortBy === 'distance') {
      const da = a.stats.distanceFromUserKm ?? Number.POSITIVE_INFINITY;
      const db = b.stats.distanceFromUserKm ?? Number.POSITIVE_INFINITY;
      diff = da === db ? 0 : da - db;
    } else if (filters.sortBy === 'routeDistance') {
      diff = a.route.distanceKm - b.route.distanceKm;
    } else if (filters.sortBy === 'popularity') {
      diff = b.stats.score - a.stats.score;
    } else {
      const ta = new Date(a.route.createdAt).getTime();
      const tb = new Date(b.route.createdAt).getTime();
      diff = (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    }
    if (diff !== 0) return diff;
    return compareExploreIds(a.route.id, b.route.id);
  });

  return list;
}

export function paginateExploreMemory(
  entries: ExploreRouteEntry[],
  filters: ExploreFilters,
  offset: number,
  limit = EXPLORE_PAGE_SIZE,
): ExplorePageResult {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || EXPLORE_PAGE_SIZE, 1), 50);
  const safeOffset = Math.max(Math.trunc(offset) || 0, 0);
  const filtered = filterAndSortExploreEntries(entries, filters);
  const slice = filtered.slice(safeOffset, safeOffset + safeLimit);
  return {
    items: slice,
    total: filtered.length,
    limit: safeLimit,
    offset: safeOffset,
    hasMore: safeOffset + slice.length < filtered.length,
  };
}

export interface ExploreRpcRow {
  id: string;
  stage_number?: number | string | null;
  title: string;
  description: string | null;
  start_point: unknown;
  end_point: unknown;
  distance: number | string;
  duration: string;
  created_by: string;
  created_at: string;
  updated_at?: string | null;
  upvotes: number;
  downvotes: number;
  route_tags?: Array<{ tag: string }>;
  details?: Partial<RouteItem>;
  distance_from_user_km?: number | null;
  is_completed?: boolean;
  is_bookmarked?: boolean;
  user_vote?: number;
}

export function mapExploreRpcRow(row: ExploreRpcRow, fallbackIndex: number): ExploreRouteEntry {
  const rawRank = row.stage_number !== undefined && row.stage_number !== null
    ? Number(row.stage_number)
    : Number.NaN;
  const rankIndex = Number.isInteger(rawRank) && rawRank >= 1 ? rawRank - 1 : fallbackIndex;

  let safeDetails: Partial<RouteItem> = {};
  if (row.details && typeof row.details === 'object') {
    const { roadCache: _roadCache, roadGeometry: _roadGeometry, ...rest } = row.details as Partial<RouteItem> & {
      roadGeometry?: unknown;
    };
    safeDetails = rest;
  }

  const route = readRoute(
    {
      id: row.id,
      title: row.title,
      description: row.description,
      created_by: row.created_by,
      created_at: row.created_at,
      start_point: row.start_point,
      end_point: row.end_point,
      distance: row.distance,
      duration: row.duration,
      upvotes: row.upvotes ?? 0,
      downvotes: row.downvotes ?? 0,
      route_tags: Array.isArray(row.route_tags) ? row.route_tags : [],
    },
    rankIndex,
    safeDetails,
  );

  const upvotes = Number(row.upvotes ?? 0);
  const downvotes = Number(row.downvotes ?? 0);
  const rawVote = Number(row.user_vote ?? 0);
  const userVote: 1 | -1 | 0 = rawVote === 1 ? 1 : rawVote === -1 ? -1 : 0;
  const dist =
    typeof row.distance_from_user_km === 'number' && Number.isFinite(row.distance_from_user_km)
      ? row.distance_from_user_km
      : null;

  return {
    route,
    stats: {
      upvotes,
      downvotes,
      score: upvotes - downvotes,
      userVote,
      bookmarkCount: row.is_bookmarked ? 1 : 0,
      isBookmarked: Boolean(row.is_bookmarked),
      completionCount: row.is_completed ? 1 : 0,
      isCompleted: Boolean(row.is_completed),
      distanceFromUserKm: dist,
    },
  };
}

export interface ExplorePageQuery {
  filters: ExploreFilters;
  origin: LatLng | null;
  offset: number;
  limit?: number;
}

export async function fetchExplorePage(
  client: SupabaseClient,
  query: ExplorePageQuery,
): Promise<ExplorePageResult> {
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? EXPLORE_PAGE_SIZE), 1), 50);
  const offset = Math.max(Math.trunc(query.offset) || 0, 0);
  const { filters, origin } = query;
  const trimmedQuery = filters.query.trim();
  const maxFromKm = toKmLimit(filters.maxFromUser, filters.distanceUnit);
  const maxLenKm = toKmLimit(filters.maxRouteLength, filters.distanceUnit);
  const tags = Array.from(new Set(filters.tags)).sort();

  const { data, error } = await client.rpc('explore_routes_page', {
    p_query: trimmedQuery || null,
    p_tags: tags.length > 0 ? tags : null,
    p_surface: filters.surface !== 'all' ? filters.surface : null,
    p_max_from_km: maxFromKm,
    p_max_length_km: maxLenKm,
    p_sort: filters.sortBy,
    p_hide_completed: Boolean(filters.signedIn && filters.hideCompleted),
    p_origin_lat: origin ? origin.lat : null,
    p_origin_lng: origin ? origin.lng : null,
    p_limit: limit,
    p_offset: offset,
  });

  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }

  const payload = (data && typeof data === 'object' ? data : {}) as {
    items?: ExploreRpcRow[];
    total?: number;
    limit?: number;
    offset?: number;
    hasMore?: boolean;
  };

  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems.map((row, idx) => mapExploreRpcRow(row, offset + idx));
  const total = typeof payload.total === 'number' && Number.isFinite(payload.total)
    ? payload.total
    : offset + items.length;
  const hasMore = typeof payload.hasMore === 'boolean'
    ? payload.hasMore
    : offset + items.length < total;

  return { items, total, limit, offset, hasMore };
}

export function createExploreRequestGuard() {
  let latest = 0;
  return {
    next() {
      latest += 1;
      return latest;
    },
    isCurrent(token: number) {
      return token === latest;
    },
    invalidate() {
      latest += 1;
    },
  };
}
