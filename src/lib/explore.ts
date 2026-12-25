import type { SupabaseClient } from '@supabase/supabase-js';
import type { ComputedRouteStats, DistanceUnit, LatLng, RouteItem, RouteTag, SurfaceType } from '../types.ts';
import { haversineKm, KM_PER_MILE } from './geo.ts';
import { readRoute } from './legacy.ts';
import { isPointInBounds, isValidBounds, type ExploreBounds, type ExploreMapPin } from './exploreMap.ts';

export { KM_PER_MILE };

export const EXPLORE_PAGE_SIZE = 20;
export const EXPLORE_DEBOUNCE_MS = 250;
export const EXPLORE_MAX_MAP_PINS = 400;
const MAX_LEGACY_BOUNDS_SCAN_ROWS = 250;
const LEGACY_PAGE_SIZE = 50;

export type ExploreSortOption = 'distance' | 'routeDistance' | 'popularity' | 'newest';
export type ExploreSurfaceFilter = 'all' | 'paved' | 'mixed' | 'gravel';
export type ExploreQuerySource = 'rpc_bounds' | 'rpc_page' | 'legacy_table' | 'memory';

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
  pins?: ExploreMapPin[];
  pinsTruncated?: boolean;
  source?: ExploreQuerySource;
  notice?: string;
}

export function isSearchRoute(pathname: string): boolean {
  return /^\/search\/?$/.test(pathname);
}

export function getRouteDetailId(pathname: string): string | null {
  const match = pathname.match(/^\/routes\/([^/]+)\/?$/);
  if (!match) return null;
  const raw = match[1].trim();
  if (!raw || raw.toLowerCase() === 'new') return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function isRouteDetailRoute(pathname: string): boolean {
  return getRouteDetailId(pathname) !== null;
}

export function toKmLimit(raw: string, unit: DistanceUnit): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return unit === 'mi' ? parsed * KM_PER_MILE : parsed;
}

export function fromKmLimit(km: number | null | undefined, unit: DistanceUnit, precision = 2): string {
  if (typeof km !== 'number' || !Number.isFinite(km) || km <= 0) return '';
  const value = unit === 'mi' ? km / KM_PER_MILE : km;
  return Number(value.toFixed(precision)).toString();
}

export function convertDistanceFilterValue(
  raw: string,
  fromUnit: DistanceUnit,
  toUnit: DistanceUnit,
  precision = 2,
): string {
  if (fromUnit === toUnit) return raw;
  const km = toKmLimit(raw, fromUnit);
  if (km === null) return '';
  return fromKmLimit(km, toUnit, precision);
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

export function entryToMapPin(entry: ExploreRouteEntry): ExploreMapPin {
  return {
    id: entry.route.id,
    title: entry.route.title,
    lat: entry.route.startPoint.lat,
    lng: entry.route.startPoint.lng,
    surface: entry.route.surface,
    distanceKm: entry.route.distanceKm,
    score: entry.stats.score,
    distanceFromUserKm: entry.stats.distanceFromUserKm,
    isCompleted: entry.stats.isCompleted,
    isBookmarked: entry.stats.isBookmarked,
  };
}

export function filterEntriesByBounds(
  entries: ExploreRouteEntry[],
  bounds?: ExploreBounds | null,
): ExploreRouteEntry[] {
  if (!bounds || !isValidBounds(bounds)) return entries;
  return entries.filter(({ route }) =>
    isPointInBounds(route.startPoint.lat, route.startPoint.lng, bounds),
  );
}

export function filterAndSortExploreEntries(
  entries: ExploreRouteEntry[],
  filters: ExploreFilters,
  bounds?: ExploreBounds | null,
): ExploreRouteEntry[] {
  const q = filters.query.trim().toLowerCase();
  const maxFromKm = toKmLimit(filters.maxFromUser, filters.distanceUnit);
  const maxLenKm = toKmLimit(filters.maxRouteLength, filters.distanceUnit);
  const reqTags = Array.from(new Set(filters.tags.map((t) => t.toLowerCase())));
  const hasBounds = Boolean(bounds && isValidBounds(bounds));

  const list = entries.filter(({ route, stats }) => {
    if (hasBounds && !isPointInBounds(route.startPoint.lat, route.startPoint.lng, bounds!)) {
      return false;
    }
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
  options?: {
    bounds?: ExploreBounds | null;
    includeMapPins?: boolean;
    maxPins?: number;
  },
): ExplorePageResult {
  const safeLimit = Math.min(Math.max(Math.trunc(limit) || EXPLORE_PAGE_SIZE, 1), 50);
  const safeOffset = Math.max(Math.trunc(offset) || 0, 0);
  const filtered = filterAndSortExploreEntries(entries, filters, options?.bounds);
  const slice = filtered.slice(safeOffset, safeOffset + safeLimit);
  const result: ExplorePageResult = {
    items: slice,
    total: filtered.length,
    limit: safeLimit,
    offset: safeOffset,
    hasMore: safeOffset + slice.length < filtered.length,
    source: 'memory',
  };
  if (options?.includeMapPins) {
    const maxPins = Math.min(Math.max(Math.trunc(options.maxPins ?? EXPLORE_MAX_MAP_PINS), 1), 1000);
    result.pins = filtered.slice(0, maxPins).map(entryToMapPin);
    result.pinsTruncated = filtered.length > maxPins;
  }
  return result;
}

export interface ExploreRpcRow {
  id: string;
  stage_number?: number | string | null;
  page_rank?: number | string | null;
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

interface RawExplorePin {
  id?: unknown;
  title?: unknown;
  lat?: unknown;
  lng?: unknown;
  surface?: unknown;
  distance_km?: unknown;
  score?: unknown;
  distance_from_user_km?: unknown;
  is_completed?: unknown;
  is_bookmarked?: unknown;
}

function mapSurface(raw: unknown): SurfaceType {
  if (raw === 'paved' || raw === 'mixed' || raw === 'gravel' || raw === 'unknown') return raw;
  return 'unknown';
}

function mapExplorePinRow(raw: RawExplorePin): ExploreMapPin | null {
  const id = typeof raw?.id === 'string' ? raw.id : '';
  const lat = Number(raw?.lat);
  const lng = Number(raw?.lng);
  if (!id || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null;
  }
  const dist =
    typeof raw.distance_from_user_km === 'number' && Number.isFinite(raw.distance_from_user_km)
      ? raw.distance_from_user_km
      : null;
  return {
    id,
    title: typeof raw.title === 'string' ? raw.title : id,
    lat,
    lng,
    surface: mapSurface(raw.surface),
    distanceKm: Number.isFinite(Number(raw.distance_km)) ? Number(raw.distance_km) : 0,
    score: Number.isFinite(Number(raw.score)) ? Number(raw.score) : 0,
    distanceFromUserKm: dist,
    isCompleted: Boolean(raw.is_completed),
    isBookmarked: Boolean(raw.is_bookmarked),
  };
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
  bounds?: ExploreBounds | null;
  includeMapPins?: boolean;
  maxPins?: number;
  allowLegacyFallback?: boolean;
}

export function isMissingRpcError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && ['42883', '42P01', 'PGRST202', 'PGRST205'].includes(code)) {
    return true;
  }
  const message = (err as { message?: unknown }).message;
  return typeof message === 'string' && /could not find the function|does not exist/i.test(message);
}

/**
 * Legacy RPC call (`explore_routes_page`) preserving the exact 11-argument contract.
 */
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

  return {
    items,
    total,
    limit,
    offset,
    hasMore,
    source: 'rpc_page',
    ...(query.includeMapPins
      ? {
          pins: items.map(entryToMapPin),
          pinsTruncated: hasMore,
        }
      : {}),
  };
}

/**
 * Bounded PostgREST fallback when neither RPC exists in a legacy database.
 * Caps reads strictly at MAX_LEGACY_BOUNDS_SCAN_ROWS and never fetches roadCache.
 */
async function fetchLegacyTableExplore(
  client: SupabaseClient,
  query: ExplorePageQuery,
): Promise<ExplorePageResult> {
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? EXPLORE_PAGE_SIZE), 1), 50);
  const offset = Math.max(Math.trunc(query.offset) || 0, 0);
  const bounds = query.bounds && isValidBounds(query.bounds) ? query.bounds : null;
  const orderCol = query.filters.sortBy === 'routeDistance' ? 'distance' : 'created_at';
  const ascending = query.filters.sortBy === 'routeDistance';

  const { data: rawRoutes, count, error } = await client
    .from('routes')
    .select('id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)', { count: 'exact' })
    .order(orderCol, { ascending })
    .order('id', { ascending: true })
    .range(0, MAX_LEGACY_BOUNDS_SCAN_ROWS - 1);

  if (error) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }

  const routeRows = (rawRoutes as Record<string, any>[] | null) ?? [];
  const routeIds = routeRows.map((r) => String(r.id)).filter(Boolean);

  // Optional route_stages lookup for surface/subtitle/region (never fails on legacy schemas).
  const stageMap = new Map<string, Partial<RouteItem>>();
  if (routeIds.length > 0) {
    const { data: stages, error: stageErr } = await client
      .from('route_stages')
      .select('route_id,details')
      .in('route_id', routeIds);
    if (stageErr) {
      if (!['42P01', 'PGRST205'].includes(stageErr.code ?? '')) {
        throw Object.assign(new Error(stageErr.message), { code: stageErr.code });
      }
    } else if (Array.isArray(stages)) {
      for (const s of stages as Record<string, any>[]) {
        if (typeof s.route_id === 'string' && s.details && typeof s.details === 'object') {
          const { roadCache: _rc, roadGeometry: _rg, ...rest } = s.details as Partial<RouteItem> & {
            roadGeometry?: unknown;
          };
          stageMap.set(s.route_id, rest);
        }
      }
    }
  }

  const entries: ExploreRouteEntry[] = [];
  for (let i = 0; i < routeRows.length; i += 1) {
    const row = routeRows[i];
    const details = stageMap.get(String(row.id)) ?? {};
    try {
      const route = readRoute(row as Parameters<typeof readRoute>[0], i, details);
      const dist = query.origin ? haversineKm(query.origin, route.startPoint) : null;
      const upvotes = Number(row.upvotes ?? 0);
      const downvotes = Number(row.downvotes ?? 0);
      entries.push({
        route,
        stats: {
          upvotes,
          downvotes,
          score: upvotes - downvotes,
          userVote: 0,
          bookmarkCount: 0,
          isBookmarked: false,
          completionCount: 0,
          isCompleted: false,
          distanceFromUserKm: dist,
        },
      });
    } catch {
      // Skip malformed legacy row safely without crashing Explore.
    }
  }

  const mem = paginateExploreMemory(entries, query.filters, offset, limit, {
    bounds,
    includeMapPins: query.includeMapPins,
    maxPins: query.maxPins ?? EXPLORE_MAX_MAP_PINS,
  });

  const serverTotal = typeof count === 'number' && Number.isFinite(count) ? count : routeRows.length;
  const truncated = serverTotal > MAX_LEGACY_BOUNDS_SCAN_ROWS;

  return {
    ...mem,
    source: 'legacy_table',
    pinsTruncated: Boolean(mem.pinsTruncated || truncated),
    notice: truncated
      ? `Bounded legacy fallback active: scanned first ${MAX_LEGACY_BOUNDS_SCAN_ROWS} of ${serverTotal} routes. Apply the Explore bounds migration for full 10k+ search.`
      : 'Bounded legacy fallback active (Explore RPC unavailable). Apply the latest migration for server-side filtering and full map pins.',
  };
}

/**
 * Primary RM-102/RM-103 fetcher with safe staged fallback:
 * 1. `explore_routes_in_bounds` (spatial bbox + radius + compact pins + pagination)
 * 2. `explore_routes_page` (legacy RPC with optional bounded client bbox scan up to 250 rows)
 * 3. Bounded `routes` table query (max 250 rows, strips roadCache)
 */
export async function fetchExploreBoundedPage(
  client: SupabaseClient,
  query: ExplorePageQuery,
): Promise<ExplorePageResult> {
  const limit = Math.min(Math.max(Math.trunc(query.limit ?? EXPLORE_PAGE_SIZE), 1), 50);
  const offset = Math.max(Math.trunc(query.offset) || 0, 0);
  const maxPins = Math.min(Math.max(Math.trunc(query.maxPins ?? EXPLORE_MAX_MAP_PINS), 1), 1000);
  const { filters, origin } = query;
  const bounds = query.bounds && isValidBounds(query.bounds) ? query.bounds : null;
  const trimmedQuery = filters.query.trim();
  const maxFromKm = toKmLimit(filters.maxFromUser, filters.distanceUnit);
  const maxLenKm = toKmLimit(filters.maxRouteLength, filters.distanceUnit);
  const tags = Array.from(new Set(filters.tags)).sort();
  const includeMapPins = Boolean(query.includeMapPins);

  // Stage 1: spatial bounded RPC
  const { data, error } = await client.rpc('explore_routes_in_bounds', {
    p_query: trimmedQuery || null,
    p_tags: tags.length > 0 ? tags : null,
    p_surface: filters.surface !== 'all' ? filters.surface : null,
    p_max_from_km: maxFromKm,
    p_max_length_km: maxLenKm,
    p_sort: filters.sortBy,
    p_hide_completed: Boolean(filters.signedIn && filters.hideCompleted),
    p_origin_lat: origin ? origin.lat : null,
    p_origin_lng: origin ? origin.lng : null,
    p_south: bounds ? bounds.south : null,
    p_west: bounds ? bounds.west : null,
    p_north: bounds ? bounds.north : null,
    p_east: bounds ? bounds.east : null,
    p_limit: limit,
    p_offset: offset,
    p_include_map_pins: includeMapPins,
    p_max_pins: maxPins,
  });

  if (!error) {
    const payload = (data && typeof data === 'object' ? data : {}) as {
      items?: ExploreRpcRow[];
      total?: number;
      limit?: number;
      offset?: number;
      hasMore?: boolean;
      pins?: RawExplorePin[];
      pinsTruncated?: boolean;
    };

    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const items = rawItems.map((row, idx) => mapExploreRpcRow(row, offset + idx));
    const total = typeof payload.total === 'number' && Number.isFinite(payload.total)
      ? payload.total
      : offset + items.length;
    const hasMore = typeof payload.hasMore === 'boolean'
      ? payload.hasMore
      : offset + items.length < total;
    const pins = includeMapPins && Array.isArray(payload.pins)
      ? payload.pins.map(mapExplorePinRow).filter((p): p is ExploreMapPin => p !== null)
      : undefined;

    return {
      items,
      total,
      limit,
      offset,
      hasMore,
      pins,
      pinsTruncated: includeMapPins ? Boolean(payload.pinsTruncated) : undefined,
      source: 'rpc_bounds',
    };
  }

  if (!isMissingRpcError(error) || query.allowLegacyFallback === false) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }

  // Stage 2: fall back to legacy explore_routes_page RPC
  try {
    if (!bounds) {
      const legacy = await fetchExplorePage(client, {
        ...query,
        limit,
        offset,
        includeMapPins,
      });
      return {
        ...legacy,
        notice: includeMapPins
          ? 'Map pins reflect loaded pages until the Explore bounds migration is applied.'
          : undefined,
      };
    }

    // With active map bounds and legacy RPC only, scan a bounded window (<= 250 rows).
    let collected: ExploreRouteEntry[] = [];
    let cursor = 0;
    let totalOnServer = 0;
    let scanned = 0;

    while (scanned < MAX_LEGACY_BOUNDS_SCAN_ROWS) {
      const page = await fetchExplorePage(client, {
        ...query,
        limit: LEGACY_PAGE_SIZE,
        offset: cursor,
        includeMapPins: false,
      });
      totalOnServer = page.total;
      scanned += page.items.length;
      cursor += page.items.length;
      const inBounds = filterEntriesByBounds(page.items, bounds);
      collected = dedupeExploreEntries(collected, inBounds);
      if (!page.hasMore || page.items.length === 0) break;
    }

    const mem = paginateExploreMemory(collected, filters, offset, limit, {
      bounds,
      includeMapPins,
      maxPins,
    });
    const truncated = totalOnServer > scanned;
    return {
      ...mem,
      source: 'rpc_page',
      pinsTruncated: Boolean(mem.pinsTruncated || truncated),
      notice: truncated
        ? `Showing area matches from the first ${scanned} of ${totalOnServer} routes. Apply the Explore bounds migration for full geographic search.`
        : 'Area filtering is running in compatibility mode until the Explore bounds migration is applied.',
    };
  } catch (legacyErr) {
    if (!isMissingRpcError(legacyErr)) {
      throw legacyErr;
    }
  }

  // Stage 3: bounded table fallback
  return fetchLegacyTableExplore(client, {
    ...query,
    limit,
    offset,
    bounds,
    includeMapPins,
    maxPins,
  });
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
