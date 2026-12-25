import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { AppState, LatLng, RiderProfile, RouteActivityInfo, RouteActivityKind, RouteItem, RoutePhoto } from '../types.ts';
import { readRoute, validPoint } from './legacy.ts';
import { normalizePhotoSource } from './artwork.ts';
import { isYouTubeUrl, normalizeMediaSource } from './video.ts';
import { haversineKm } from './geo.ts';
import { fetchExploreBoundedPage, fetchExplorePage, isMissingRpcError, type ExploreSurfaceFilter } from './explore.ts';
import type { ExploreBounds } from './exploreMap.ts';
import { parseRoadCacheRow, type RoadCacheRow } from './polyline.ts';
import type { CoverPhotoEntry } from './photoLoader.ts';
import {
  buildScopedActivityMap,
  clampHomeCollectionMaxIds,
  clampHomeNearbyLimit,
  HOME_ACTIVITY_CHUNK_SIZE,
  HOME_ACTIVITY_MAX_ROWS,
  HOME_COLLECTION_MAX_IDS,
  HOME_NEARBY_LIMIT,
  type HomeNearbySource,
  type OwnHomeCollections,
} from './homeScope.ts';
import {
  clampPersonalBatchSize,
  clampPersonalMaxBatches,
  extractTripRouteIds,
  PERSONAL_BATCH_SIZE,
  PERSONAL_MAX_BATCHES,
  PERSONAL_ROUTE_CHUNK_SIZE,
  PERSONAL_ROUTE_MAX_IDS,
  type OwnPersonalCollections,
} from './personalScope.ts';

export async function checked<T>(query: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>) {
  const { data, error } = await query;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
}

// Page with a stable order even if the project's row cap is lower than ours.
async function rowsWhere(
  client: SupabaseClient,
  table: string,
  fields: string,
  filters: Array<[string, string]> = [],
  order = 'id',
) {
  const result = [];
  for (; ;) {
    let query = client.from(table).select(fields, { count: 'exact' }).order(order);
    for (const [col, val] of filters) {
      query = query.eq(col, val);
    }
    const { data, count, error } = await query.range(result.length, result.length + 499);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    if (!data?.length) break;
    result.push(...data);
    if (count !== null && result.length >= count) break;
  }
  return result as Record<string, any>[];
}

async function rows(client: SupabaseClient, table: string, fields: string, filter?: [string, string], order = 'id') {
  return rowsWhere(client, table, fields, filter ? [filter] : [], order);
}

const ACTIVITY_KINDS = new Set<RouteActivityKind>([
  'completed', 'comment', 'save', 'vote', 'photo', 'updated', 'created',
]);

export async function photosFor(client: SupabaseClient, id: string): Promise<RoutePhoto[]> {
  const photos = await rows(client, 'route_photos', 'id,photo_blob,photo_url,caption,created_at,order', ['route_id', id]);
  return photos
    .sort((a, b) => (Number(a.order ?? 0) - Number(b.order ?? 0)))
    .map(p => ({
      id: p.id,
      routeId: id,
      url: normalizePhotoSource(p.photo_blob) ?? normalizeMediaSource(p.photo_url)?.url ?? '',
      caption: p.caption ?? '',
      uploadedBy: '',
      createdAt: p.created_at,
    }))
    .filter(p => p.url.length > 0);
}

/**
 * Bounded cover-photo fetch for card/hero photo-first display.
 * Skips YouTube video links so real photos are always preferred as covers,
 * falling back to route illustrations when only videos exist.
 */
export async function coverPhotoFor(client: SupabaseClient, routeId: string): Promise<CoverPhotoEntry | null> {
  const { data, error } = await client
    .from('route_photos')
    .select('id,photo_blob,photo_url,caption,created_at,order')
    .eq('route_id', routeId)
    .order('order', { ascending: true })
    .limit(20);
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  const list = (data as Record<string, any>[] | null) ?? [];
  const valid = list
    .map((row) => ({
      url: normalizePhotoSource(row.photo_blob) ?? normalizePhotoSource(row.photo_url),
      caption: typeof row.caption === 'string' ? row.caption : '',
    }))
    .filter((item): item is { url: string; caption: string } => Boolean(item.url) && !isYouTubeUrl(item.url));
  if (valid.length === 0) return null;
  return {
    url: valid[0].url,
    caption: valid[0].caption,
    candidates: valid.slice(0, 5).map((item) => item.url),
  };
}

export async function loadLeaderboardDemoRiders(
  client: SupabaseClient,
): Promise<Array<{ position: number; username: string }>> {
  try {
    const { data, error } = await client
      .from('leaderboard_demo_riders')
      .select('position,username')
      .order('position', { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return (data as Record<string, unknown>[])
      .filter(
        (row): row is { position: number; username: string } =>
          typeof row?.position === 'number' &&
          Number.isFinite(row.position) &&
          typeof row?.username === 'string' &&
          row.username.trim().length > 0,
      )
      .map((row) => ({ position: row.position, username: row.username.trim() }));
  } catch {
    return [];
  }
}

export async function loadServerActivity(client: SupabaseClient): Promise<Record<string, RouteActivityInfo> | null> {
  const { data, error } = await client.rpc('route_activity_timestamps');
  if (error) {
    if (['42883', '42P01', 'PGRST202', 'PGRST205'].includes(error.code ?? '')) {
      return null;
    }
    throw Object.assign(new Error(error.message), { code: error.code });
  }
  if (!Array.isArray(data)) return {};
  const map: Record<string, RouteActivityInfo> = {};
  for (const row of data as Record<string, any>[]) {
    if (typeof row?.route_id !== 'string') continue;
    const rawKind = typeof row.last_activity_kind === 'string' ? row.last_activity_kind : undefined;
    const kind = rawKind && ACTIVITY_KINDS.has(rawKind as RouteActivityKind)
      ? (rawKind as RouteActivityKind)
      : undefined;
    map[row.route_id] = {
      lastActivityAt: typeof row.last_activity_at === 'string' ? row.last_activity_at : null,
      kind,
      hasPhotos: typeof row.has_photos === 'boolean' ? row.has_photos : undefined,
    };
  }
  return map;
}

function mapOwnProfile(user: User, profile: Record<string, any>): RiderProfile {
  const meta = user.user_metadata ?? {};
  const [lat, lng] = String(profile.location ?? '').split(',').map(Number);
  const coords = validPoint({ lat, lng }) ? { lat, lng } : null;
  const label = (name: string) => typeof meta[name] === 'string' ? meta[name] : '';
  const username = typeof profile.username === 'string' && profile.username.trim()
    ? profile.username
    : (typeof meta.username === 'string' ? meta.username : 'rider');
  return {
    id: user.id,
    username,
    displayName: label('displayName') || username,
    avatarInitials: username.slice(0, 2).toUpperCase(),
    accentColor: '#996127',
    createdAt: typeof profile.created_at === 'string' ? profile.created_at : user.created_at,
    homeCoords: coords,
    homeBase: label('homeBase') || profile.location || '',
    bike: label('bike'),
    bio: label('bio'),
    theme: profile.theme === 'light' ? 'light' : 'dark',
    distanceUnit: profile.distance_unit === 'km' ? 'km' : 'mi',
    useCurrentLocation: typeof meta.useCurrentLocation === 'boolean' ? meta.useCurrentLocation : true,
    autoRoadRouting: typeof meta.autoRoadRouting === 'boolean' ? meta.autoRoadRouting : false,
  };
}

function isMissingCurrentProfileRpcError(
  err: { code?: string; message?: string } | null | undefined,
): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err.code === '42883' || err.code === 'PGRST202') return true;
  return (
    typeof err.message === 'string' &&
    /could not find the function.*current_rider_profile|function\s+(?:public\.)?current_rider_profile\s*\(\s*\)\s+does not exist/i.test(
      err.message,
    )
  );
}

async function fetchOwnProfileRow(
  client: SupabaseClient,
  userId: string,
  fallbackFields: 'id,username,created_at,location,theme,distance_unit' | 'location,theme,distance_unit',
): Promise<Record<string, any> | null> {
  const { data, error } = await client.rpc('current_rider_profile');
  if (!error) {
    const row = Array.isArray(data)
      ? (data[0] && typeof data[0] === 'object' ? (data[0] as Record<string, any>) : null)
      : (data && typeof data === 'object' ? (data as Record<string, any>) : null);
    if (row && typeof row.id === 'string' && row.id !== userId) {
      throw new Error('Profile identity mismatch');
    }
    return row;
  }

  // Narrow fallback ONLY when current_rider_profile() is absent on an existing v1 DB.
  if (!isMissingCurrentProfileRpcError(error)) {
    throw Object.assign(new Error(error.message), { code: error.code });
  }

  return checked(
    client.from('users').select(fallbackFields).eq('id', userId).maybeSingle(),
  ) as Promise<Record<string, any> | null>;
}

/**
 * Minimal scoped loader for Explore (/search) so direct loads and writes there
 * never pull global routes, route_stages, server activity, or all user profiles.
 */
export async function loadOwnProfile(client: SupabaseClient, user: User): Promise<RiderProfile> {
  const profile = await fetchOwnProfileRow(
    client,
    user.id,
    'id,username,created_at,location,theme,distance_unit',
  );
  if (!profile) throw new Error('Profile missing');
  return mapOwnProfile(user, profile);
}

export async function loadMinimalState(client: SupabaseClient, user: User | null): Promise<AppState> {
  const ownProfile = user ? await loadOwnProfile(client, user) : null;
  return {
    version: 2,
    activeUserId: user?.id ?? null,
    manualLocation: null,
    routes: [],
    users: ownProfile ? [ownProfile] : [],
    ratings: [],
    bookmarks: {},
    completions: [],
    comments: [],
    reports: [],
    photos: [],
  };
}

/**
 * Lightweight indexed primary-key check so missing/bad links do not trigger
 * a full catalog refetch. Throws on backend errors so callers can offer Retry.
 */
export async function routeExistsById(client: SupabaseClient, id: string): Promise<boolean> {
  const row = await checked(
    client.from('routes').select('id').eq('id', id).maybeSingle(),
  );
  return Boolean(row && typeof row.id === 'string');
}

const HEAVY_STAGE_DETAIL_KEYS = new Set([
  'roadCache',
  'roadGeometry',
  'preservedTrack',
  'elevationProfile',
]);

/**
 * PostgREST JSONB projection for bulk/catalog `route_stages` reads so startup and
 * batch queries never transfer huge `preservedTrack`, `elevationProfile`, `roadCache`,
 * or `roadGeometry` arrays over the network. Single-route detail reads retain `details`
 * so GPX export and elevation profiles stay intact.
 */
export const ROUTE_STAGE_CARD_PROJECTION = [
  'route_id',
  'short_title:details->shortTitle',
  'subtitle:details->subtitle',
  'region:details->region',
  'road_notes:details->roadNotes',
  'surface:details->surface',
  'difficulty:details->difficulty',
  'elevation_gain_ft:details->elevationGainFt',
  'peak_elevation_ft:details->peakElevationFt',
  'hero_image:details->heroImage',
  'has_custom_artwork:details->hasCustomArtwork',
  'waypoints:details->waypoints',
  'updated_at:details->updatedAt',
  'trail_verified:details->trailVerified',
  'verified_at:details->verifiedAt',
  'imported_from_gpx:details->importedFromGpx',
  'direction:details->direction',
].join(',');

const PROJECTED_STAGE_KEY_MAP: ReadonlyArray<[string, keyof RouteItem]> = [
  ['short_title', 'shortTitle'],
  ['subtitle', 'subtitle'],
  ['region', 'region'],
  ['road_notes', 'roadNotes'],
  ['surface', 'surface'],
  ['difficulty', 'difficulty'],
  ['elevation_gain_ft', 'elevationGainFt'],
  ['peak_elevation_ft', 'peakElevationFt'],
  ['hero_image', 'heroImage'],
  ['has_custom_artwork', 'hasCustomArtwork'],
  ['waypoints', 'waypoints'],
  ['updated_at', 'updatedAt'],
  ['trail_verified', 'trailVerified'],
  ['verified_at', 'verifiedAt'],
  ['imported_from_gpx', 'importedFromGpx'],
  ['direction', 'direction'],
];

function stripHeavyRouteDetails(raw: unknown): Partial<RouteItem> {
  if (!raw || typeof raw !== 'object') return {};
  const cleaned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (HEAVY_STAGE_DETAIL_KEYS.has(key)) continue;
    cleaned[key] = value;
  }
  return cleaned as Partial<RouteItem>;
}

export function readStageCardDetails(row: Record<string, any> | null | undefined): Partial<RouteItem> {
  if (!row || typeof row !== 'object') return {};
  // Support legacy backends or mocks returning the raw `details` object.
  if (row.details && typeof row.details === 'object') {
    return stripHeavyRouteDetails(row.details);
  }
  const out: Record<string, unknown> = {};
  for (const [alias, targetKey] of PROJECTED_STAGE_KEY_MAP) {
    const value = row[alias] !== undefined ? row[alias] : row[targetKey];
    if (value !== undefined && value !== null) {
      out[targetKey] = value;
    }
  }
  return out as Partial<RouteItem>;
}

export const LOCAL_ALTERNATIVES_DEFAULT_RADIUS_KM = 100;
export const LOCAL_ALTERNATIVES_MAX_RADIUS_KM = 250;
export const LOCAL_ALTERNATIVES_DEFAULT_LIMIT = 30;
export const LOCAL_ALTERNATIVES_MAX_LIMIT = 50;
export const MAX_HYDRATED_ROAD_CACHE_CANDIDATES = 12;

export interface LocalAlternativesOptions {
  origin: LatLng;
  radiusKm?: number;
  surface?: ExploreSurfaceFilter;
  limit?: number;
  excludeIds?: readonly string[];
  signal?: AbortSignal;
}

export interface LocalAlternativesResult {
  routes: RouteItem[];
  source: 'rpc_bounds' | 'rpc_page' | 'unavailable';
  total: number;
  truncated: boolean;
}

export function buildOriginBoundingBox(origin: LatLng, radiusKm: number): ExploreBounds | null {
  if (!validPoint(origin) || !Number.isFinite(radiusKm) || radiusKm <= 0) return null;
  const clampedRadius = Math.min(Math.max(radiusKm, 1), LOCAL_ALTERNATIVES_MAX_RADIUS_KM);
  const latDelta = Math.min(89, clampedRadius / 111.32);
  const cosLat = Math.max(0.05, Math.cos((origin.lat * Math.PI) / 180));
  const lngDelta = Math.min(179, clampedRadius / (111.32 * cosLat));
  const south = Math.max(-90, origin.lat - latDelta);
  const north = Math.min(90, origin.lat + latDelta);
  const west = Math.max(-180, origin.lng - lngDelta);
  const east = Math.min(180, origin.lng + lngDelta);
  if (south >= north || west === east) return null;
  return { south, west, north, east };
}

/**
 * Loads bounded local public route alternatives on demand via existing Explore RPCs
 * (`explore_routes_in_bounds`, falling back only to `explore_routes_page` when missing).
 * Never triggers global catalog reads, legacy table scans, or private rider fields.
 */
export async function loadLocalAlternativeRoutes(
  client: SupabaseClient,
  options: LocalAlternativesOptions,
): Promise<LocalAlternativesResult> {
  const { origin, signal } = options;
  if (signal?.aborted || !validPoint(origin)) {
    return { routes: [], source: 'unavailable', total: 0, truncated: false };
  }

  const radiusKm = Math.min(
    Math.max(Number.isFinite(options.radiusKm) ? Number(options.radiusKm) : LOCAL_ALTERNATIVES_DEFAULT_RADIUS_KM, 1),
    LOCAL_ALTERNATIVES_MAX_RADIUS_KM,
  );
  const limit = Math.min(
    Math.max(Math.trunc(options.limit ?? LOCAL_ALTERNATIVES_DEFAULT_LIMIT) || LOCAL_ALTERNATIVES_DEFAULT_LIMIT, 1),
    LOCAL_ALTERNATIVES_MAX_LIMIT,
  );
  const surface: ExploreSurfaceFilter = options.surface ?? 'all';
  const excluded = new Set((options.excludeIds ?? []).filter((id) => typeof id === 'string' && id.length > 0));
  const bounds = buildOriginBoundingBox(origin, radiusKm);

  const queryBase = {
    filters: {
      query: '',
      tags: [],
      surface,
      maxFromUser: String(radiusKm),
      maxRouteLength: '',
      sortBy: 'distance' as const,
      hideCompleted: false,
      distanceUnit: 'km' as const,
      signedIn: false,
    },
    origin,
    offset: 0,
    limit,
    includeMapPins: false,
  };

  const toPublicRoutes = (
    items: Array<{ route: RouteItem; stats: { distanceFromUserKm: number | null } }>,
  ): RouteItem[] => {
    const seen = new Set<string>();
    const out: RouteItem[] = [];
    for (const entry of items) {
      const r = entry.route;
      if (!r || !r.id || seen.has(r.id) || excluded.has(r.id)) continue;
      if (!validPoint(r.startPoint)) continue;
      const distKm = entry.stats.distanceFromUserKm !== null && Number.isFinite(entry.stats.distanceFromUserKm)
        ? entry.stats.distanceFromUserKm
        : haversineKm(origin, r.startPoint);
      if (!Number.isFinite(distKm) || distKm > radiusKm) continue;
      seen.add(r.id);
      const copy: RouteItem = { ...r };
      delete copy.roadCache;
      out.push(copy);
    }
    return out;
  };

  try {
    const page = await fetchExploreBoundedPage(client, {
      ...queryBase,
      bounds,
      allowLegacyFallback: false,
    });
    if (signal?.aborted) {
      return { routes: [], source: 'rpc_bounds', total: 0, truncated: false };
    }
    return {
      routes: toPublicRoutes(page.items),
      source: 'rpc_bounds',
      total: page.total,
      truncated: page.hasMore,
    };
  } catch (err) {
    if (signal?.aborted) {
      return { routes: [], source: 'unavailable', total: 0, truncated: false };
    }
    if (!isMissingRpcError(err)) {
      throw err;
    }
  }

  try {
    const legacyPage = await fetchExplorePage(client, queryBase);
    if (signal?.aborted) {
      return { routes: [], source: 'rpc_page', total: 0, truncated: false };
    }
    return {
      routes: toPublicRoutes(legacyPage.items),
      source: 'rpc_page',
      total: legacyPage.total,
      truncated: legacyPage.hasMore,
    };
  } catch (legacyErr) {
    if (signal?.aborted) {
      return { routes: [], source: 'unavailable', total: 0, truncated: false };
    }
    if (isMissingRpcError(legacyErr)) {
      return { routes: [], source: 'unavailable', total: 0, truncated: false };
    }
    throw legacyErr;
  }
}

function hasValidRoadCache(route: RouteItem): boolean {
  const cache = route.roadCache;
  return Boolean(
    cache &&
    typeof cache.polyline === 'string' &&
    cache.polyline.length > 0 &&
    Array.isArray(cache.waypoints) &&
    cache.waypoints.length >= 2,
  );
}

/**
 * Hydrates `route_road_cache` for a strictly capped list of candidate routes in a
 * single batched `.in('route_id', ...)` query so planning can distinguish saved/verified
 * road paths from approximate corridors before routing road connectors.
 * Never sets `trailVerified` and degrades cleanly on cache read errors.
 */
export async function hydrateRouteRoadCaches(
  client: SupabaseClient,
  routes: readonly RouteItem[],
  options?: {
    maxCandidates?: number;
    signal?: AbortSignal;
  },
): Promise<RouteItem[]> {
  if (routes.length === 0 || options?.signal?.aborted) {
    return [...routes];
  }

  const maxCandidates = Math.min(
    Math.max(
      Math.trunc(options?.maxCandidates ?? MAX_HYDRATED_ROAD_CACHE_CANDIDATES) || MAX_HYDRATED_ROAD_CACHE_CANDIDATES,
      1,
    ),
    MAX_HYDRATED_ROAD_CACHE_CANDIDATES,
  );

  const candidateById = new Map<string, RouteItem>();
  const idsToFetch: string[] = [];
  for (const route of routes) {
    if (idsToFetch.length >= maxCandidates) break;
    if (!route?.id || candidateById.has(route.id)) continue;
    if (hasValidRoadCache(route)) continue;
    if (!Array.isArray(route.waypoints) || route.waypoints.length < 2) continue;
    candidateById.set(route.id, route);
    idsToFetch.push(route.id);
  }

  if (idsToFetch.length === 0) {
    return [...routes];
  }

  try {
    const { data, error } = await client
      .from('route_road_cache')
      .select('route_id,waypoints,polyline,distance_km,duration_minutes')
      .in('route_id', idsToFetch);

    if (options?.signal?.aborted || error || !Array.isArray(data)) {
      return [...routes];
    }

    const cacheById = new Map<string, NonNullable<RouteItem['roadCache']>>();
    for (const raw of data as Array<RoadCacheRow & { route_id?: unknown }>) {
      if (typeof raw?.route_id !== 'string') continue;
      const target = candidateById.get(raw.route_id);
      if (!target) continue;
      const parsed = parseRoadCacheRow(raw, target.waypoints);
      if (!parsed || typeof raw.polyline !== 'string') continue;
      cacheById.set(raw.route_id, {
        waypoints: target.waypoints.map((p) => ({ lat: p.lat, lng: p.lng })),
        polyline: raw.polyline,
        distanceKm: parsed.distanceKm,
        durationMinutes: parsed.durationMinutes,
      });
    }

    if (cacheById.size === 0) {
      return [...routes];
    }

    return routes.map((route) => {
      const hydrated = cacheById.get(route.id);
      return hydrated ? { ...route, roadCache: hydrated } : route;
    });
  } catch {
    return [...routes];
  }
}

/**
 * Matches the Explore RPC global ordering: `created_at DESC NULLS LAST, id ASC`.
 */
export function compareRoutesGlobalOrder(
  a: { created_at?: string | null; id: string },
  b: { created_at?: string | null; id: string },
): number {
  const aHas = typeof a.created_at === 'string' && a.created_at.length > 0;
  const bHas = typeof b.created_at === 'string' && b.created_at.length > 0;
  if (aHas && bHas) {
    const ta = Date.parse(a.created_at!);
    const tb = Date.parse(b.created_at!);
    if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
      return tb - ta;
    }
    const cmp = a.created_at!.localeCompare(b.created_at!);
    if (cmp !== 0) return -cmp;
  } else if (aHas !== bHas) {
    return aHas ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/**
 * Computes the 0-based global route index matching `created_at DESC NULLS LAST, id ASC`
 * using two zero-row HEAD exact count queries so cold detail links show stable numbering
 * without scanning the catalog.
 */
export async function computeRouteGlobalIndex(
  client: SupabaseClient,
  createdAt: string | null | undefined,
  id: string,
): Promise<number> {
  try {
    if (typeof createdAt === 'string' && createdAt.trim().length > 0) {
      const [newerRes, tieRes] = await Promise.all([
        client.from('routes').select('id', { count: 'exact', head: true }).gt('created_at', createdAt),
        client.from('routes').select('id', { count: 'exact', head: true }).eq('created_at', createdAt).lt('id', id),
      ]);
      if (newerRes.error || tieRes.error) return 0;
      const newer = typeof newerRes.count === 'number' && Number.isFinite(newerRes.count) ? newerRes.count : 0;
      const tiesBefore = typeof tieRes.count === 'number' && Number.isFinite(tieRes.count) ? tieRes.count : 0;
      return Math.max(0, newer + tiesBefore);
    }
    const [nonNullRes, nullTieRes] = await Promise.all([
      client.from('routes').select('id', { count: 'exact', head: true }).not('created_at', 'is', null),
      client.from('routes').select('id', { count: 'exact', head: true }).is('created_at', null).lt('id', id),
    ]);
    if (nonNullRes.error || nullTieRes.error) return 0;
    const nonNull = typeof nonNullRes.count === 'number' && Number.isFinite(nonNullRes.count) ? nonNullRes.count : 0;
    const nullTies = typeof nullTieRes.count === 'number' && Number.isFinite(nullTieRes.count) ? nullTieRes.count : 0;
    return Math.max(0, nonNull + nullTies);
  } catch {
    return 0;
  }
}

export interface RouteDetailSlice {
  route: RouteItem;
  stageSupport: boolean;
  users: RiderProfile[];
  ratings: AppState['ratings'];
  bookmarked: boolean;
  completions: AppState['completions'];
  comments: AppState['comments'];
  reports: AppState['reports'];
}

/**
 * Bounded single-route detail read by indexed primary key with stable global numbering.
 * Falls back cleanly when legacy databases do not have `route_stages`.
 */
export async function loadRouteById(client: SupabaseClient, id: string): Promise<RouteItem | null> {
  const row = await checked(
    client
      .from('routes')
      .select('id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)')
      .eq('id', id)
      .maybeSingle(),
  );
  if (!row) return null;

  const [stageRes, globalIndex] = await Promise.all([
    client.from('route_stages').select('details').eq('route_id', id).maybeSingle(),
    computeRouteGlobalIndex(client, row.created_at as string | null | undefined, String(row.id)),
  ]);

  let extra: Partial<RouteItem> = {};
  if (stageRes.error) {
    if (!['42P01', 'PGRST205'].includes(stageRes.error.code ?? '')) {
      throw Object.assign(new Error(stageRes.error.message), { code: stageRes.error.code });
    }
  } else if (stageRes.data && typeof stageRes.data === 'object') {
    extra = stripHeavyRouteDetails((stageRes.data as Record<string, unknown>).details);
  }

  return readRoute(row as Parameters<typeof readRoute>[0], globalIndex, extra);
}

/**
 * Scoped route detail loader for cold `/routes/:id` links and Explore -> Detail transitions.
 * Fetches only the requested route, its stable global rank count, scoped interactions,
 * and public author identities (never other riders' private fields).
 */
export async function loadRouteDetailState(
  client: SupabaseClient,
  user: User | null,
  routeId: string,
): Promise<RouteDetailSlice | null> {
  const row = await checked(
    client
      .from('routes')
      .select('id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)')
      .eq('id', routeId)
      .maybeSingle(),
  );
  if (!row) return null;

  const [stageRes, globalIndex, ratingsRaw, bookmarkRaw, completionRows, commentRows, reportRows] =
    await Promise.all([
      client.from('route_stages').select('details').eq('route_id', routeId).maybeSingle(),
      computeRouteGlobalIndex(client, row.created_at as string | null | undefined, String(row.id)),
      user
        ? checked(
            client
              .from('route_ratings')
              .select('id,route_id,rating,rating_type')
              .eq('route_id', routeId)
              .eq('user_id', user.id),
          )
        : Promise.resolve([]),
      user
        ? checked(
            client
              .from('route_bookmarks')
              .select('id,route_id')
              .eq('route_id', routeId)
              .eq('user_id', user.id)
              .maybeSingle(),
          )
        : Promise.resolve(null),
      rowsWhere(client, 'completed_routes', 'id,route_id,user_id,completed_at', [['route_id', routeId]]),
      rowsWhere(client, 'route_comments', 'id,route_id,user_id,content,created_at', [['route_id', routeId]]),
      user
        ? rowsWhere(
            client,
            'route_reports',
            'id,route_id,details,created_at',
            [['route_id', routeId], ['user_id', user.id]],
          )
        : Promise.resolve([]),
    ]);

  let stageSupport = true;
  let extra: Partial<RouteItem> = {};
  if (stageRes.error) {
    if (['42P01', 'PGRST205'].includes(stageRes.error.code ?? '')) {
      stageSupport = false;
    } else {
      throw Object.assign(new Error(stageRes.error.message), { code: stageRes.error.code });
    }
  } else if (stageRes.data && typeof stageRes.data === 'object') {
    extra = stripHeavyRouteDetails((stageRes.data as Record<string, unknown>).details);
  }

  const authorIds = Array.from(
    new Set(
      [
        typeof row.created_by === 'string' ? row.created_by : '',
        ...commentRows.map((c) => (typeof c.user_id === 'string' ? c.user_id : '')),
      ].filter((uid) => uid.length > 0 && uid !== user?.id),
    ),
  );

  const publicUsers: RiderProfile[] = [];
  for (let i = 0; i < authorIds.length; i += 50) {
    const chunk = authorIds.slice(i, i + 50);
    const data = await checked(
      client.from('users').select('id,username,created_at').in('id', chunk),
    );
    for (const u of ((data as Record<string, any>[] | null) ?? [])) {
      if (typeof u?.id !== 'string' || typeof u?.username !== 'string') continue;
      publicUsers.push({
        id: u.id,
        username: u.username,
        displayName: u.username,
        avatarInitials: u.username.slice(0, 2).toUpperCase(),
        accentColor: '#996127',
        createdAt: u.created_at,
        homeCoords: null,
        homeBase: '',
        bike: '',
        bio: '',
        theme: 'dark',
        distanceUnit: 'mi',
        useCurrentLocation: true,
        autoRoadRouting: false,
      });
    }
  }

  const ratingsRows = (ratingsRaw as Record<string, any>[] | null) ?? [];
  const bookmarkRow = bookmarkRaw as Record<string, any> | null;

  return {
    route: readRoute(row as Parameters<typeof readRoute>[0], globalIndex, extra),
    stageSupport,
    users: publicUsers,
    ratings: user
      ? ratingsRows.map((r) => ({
          routeId: r.route_id,
          userId: user.id,
          value: ((r.rating_type ? r.rating_type === 'up' : r.rating) ? 1 : -1) as 1 | -1,
        }))
      : [],
    bookmarked: Boolean(user && bookmarkRow && typeof bookmarkRow.route_id === 'string'),
    completions: completionRows.map((r) => ({
      id: r.id,
      routeId: r.route_id,
      userId: r.user_id,
      completedAt: r.completed_at,
    })),
    comments: commentRows.map((c) => ({
      id: c.id,
      routeId: c.route_id,
      userId: c.user_id,
      createdAt: c.created_at,
      content: c.content,
    })),
    reports: user
      ? reportRows.map((r) => ({
          id: r.id,
          routeId: r.route_id,
          userId: user.id,
          reason: 'other' as const,
          details: r.details,
          createdAt: r.created_at,
        }))
      : [],
  };
}

/**
 * Merges a scoped route detail slice into AppState without overwriting other routes,
 * the active rider's private profile fields, or losing unrelated user-scoped state.
 */
export function mergeRouteDetailState(
  prev: AppState,
  slice: RouteDetailSlice,
  activeUserId: string | null,
): AppState {
  const routeId = slice.route.id;
  const existingRouteIdx = prev.routes.findIndex((r) => r.id === routeId);
  const nextRoutes =
    existingRouteIdx >= 0
      ? prev.routes.map((r, i) => (i === existingRouteIdx ? slice.route : r))
      : [...prev.routes, slice.route];

  const usersById = new Map<string, RiderProfile>();
  for (const u of prev.users) usersById.set(u.id, u);
  for (const u of slice.users) {
    if (activeUserId && u.id === activeUserId && usersById.has(u.id)) continue;
    if (!usersById.has(u.id)) {
      usersById.set(u.id, u);
    }
  }

  const nextRatings = [
    ...prev.ratings.filter((r) => !(r.routeId === routeId && (!activeUserId || r.userId === activeUserId))),
    ...slice.ratings,
  ];

  let nextBookmarks = prev.bookmarks;
  if (activeUserId) {
    const currentIds = prev.bookmarks[activeUserId] ?? [];
    const has = currentIds.includes(routeId);
    if (slice.bookmarked && !has) {
      nextBookmarks = { ...prev.bookmarks, [activeUserId]: [routeId, ...currentIds] };
    } else if (!slice.bookmarked && has) {
      nextBookmarks = { ...prev.bookmarks, [activeUserId]: currentIds.filter((id) => id !== routeId) };
    }
  }

  const nextCompletions = [
    ...prev.completions.filter((c) => c.routeId !== routeId),
    ...slice.completions,
  ];
  const nextComments = [
    ...prev.comments.filter((c) => c.routeId !== routeId),
    ...slice.comments,
  ];
  const nextReports = activeUserId
    ? [
        ...prev.reports.filter((rep) => !(rep.routeId === routeId && rep.userId === activeUserId)),
        ...slice.reports,
      ]
    : prev.reports;

  return {
    ...prev,
    stageSupport: prev.stageSupport ?? slice.stageSupport,
    routes: nextRoutes,
    users: Array.from(usersById.values()),
    ratings: nextRatings,
    bookmarks: nextBookmarks,
    completions: nextCompletions,
    comments: nextComments,
    reports: nextReports,
    manualLocation: prev.manualLocation,
  };
}

/**
 * Bounded batch lookup for Favorites / My List style views without global table scans.
 * Caps total IDs at 200 and fetches in chunks of 50.
 */
export async function loadRoutesByIds(
  client: SupabaseClient,
  ids: string[],
  options?: { maxIds?: number },
): Promise<RouteItem[]> {
  const maxIds = Math.min(Math.max(Math.trunc(options?.maxIds ?? 200), 1), 200);
  const uniqueIds = Array.from(new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0))).slice(0, maxIds);
  if (uniqueIds.length === 0) return [];

  const chunkSize = 50;
  const routes: RouteItem[] = [];
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const data = await checked(
      client
        .from('routes')
        .select('id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)')
        .in('id', chunk),
    );
    const rowsList = (data as Record<string, any>[] | null) ?? [];
    const stageMap = new Map<string, Partial<RouteItem>>();
    if (rowsList.length > 0) {
      const { data: stages, error: stageErr } = await client
        .from('route_stages')
        .select(ROUTE_STAGE_CARD_PROJECTION)
        .in('route_id', rowsList.map((r) => String(r.id)));
      if (stageErr) {
        if (!['42P01', 'PGRST205'].includes(stageErr.code ?? '')) {
          throw Object.assign(new Error(stageErr.message), { code: stageErr.code });
        }
      } else if (Array.isArray(stages)) {
        for (const s of stages as Record<string, any>[]) {
          if (typeof s.route_id === 'string') {
            stageMap.set(s.route_id, readStageCardDetails(s));
          }
        }
      }
    }
    for (let j = 0; j < rowsList.length; j += 1) {
      const r = rowsList[j];
      routes.push(readRoute(r as Parameters<typeof readRoute>[0], i + j, stageMap.get(String(r.id)) ?? {}));
    }
  }
  return routes;
}

export interface HomeNearbyResult {
  routes: RouteItem[];
  total: number;
  truncated: boolean;
  source: HomeNearbySource;
}

/**
 * Loads bounded nearby public route summaries for live Home using existing
 * Explore RPCs (`explore_routes_in_bounds`, falling back only to `explore_routes_page`
 * when missing). Never scans global tables, users, comments, or completions.
 */
export async function loadHomeNearbyRoutes(
  client: SupabaseClient,
  options: {
    origin: LatLng;
    radiusKm?: number;
    limit?: number;
    signal?: AbortSignal;
  },
): Promise<HomeNearbyResult> {
  const { origin, signal } = options;
  if (signal?.aborted || !validPoint(origin)) {
    return { routes: [], total: 0, truncated: false, source: 'unavailable' };
  }

  const radiusKm = Math.min(
    Math.max(Number.isFinite(options.radiusKm) ? Number(options.radiusKm) : LOCAL_ALTERNATIVES_DEFAULT_RADIUS_KM, 1),
    LOCAL_ALTERNATIVES_MAX_RADIUS_KM,
  );
  const limit = clampHomeNearbyLimit(options.limit ?? HOME_NEARBY_LIMIT);
  const bounds = buildOriginBoundingBox(origin, radiusKm);

  const queryBase = {
    filters: {
      query: '',
      tags: [],
      surface: 'all' as ExploreSurfaceFilter,
      maxFromUser: String(radiusKm),
      maxRouteLength: '',
      sortBy: 'distance' as const,
      hideCompleted: false,
      distanceUnit: 'km' as const,
      signedIn: false,
    },
    origin,
    offset: 0,
    limit,
    includeMapPins: false,
  };

  const toNearbyRoutes = (
    items: Array<{ route: RouteItem; stats: { distanceFromUserKm: number | null } }>,
  ): RouteItem[] => {
    const seen = new Set<string>();
    const out: RouteItem[] = [];
    for (const entry of items) {
      const r = entry.route;
      if (!r || !r.id || seen.has(r.id) || !validPoint(r.startPoint)) continue;
      const distKm =
        entry.stats.distanceFromUserKm !== null && Number.isFinite(entry.stats.distanceFromUserKm)
          ? entry.stats.distanceFromUserKm
          : haversineKm(origin, r.startPoint);
      if (!Number.isFinite(distKm) || distKm > radiusKm) continue;
      seen.add(r.id);
      const copy: RouteItem = { ...r };
      delete copy.roadCache;
      out.push(copy);
    }
    return out;
  };

  try {
    const page = await fetchExploreBoundedPage(client, {
      ...queryBase,
      bounds,
      allowLegacyFallback: false,
    });
    if (signal?.aborted) {
      return { routes: [], total: 0, truncated: false, source: 'rpc_bounds' };
    }
    const routes = toNearbyRoutes(page.items);
    return {
      routes,
      total: page.total,
      truncated: page.hasMore,
      source: 'rpc_bounds',
    };
  } catch (err) {
    if (signal?.aborted) {
      return { routes: [], total: 0, truncated: false, source: 'unavailable' };
    }
    if (!isMissingRpcError(err)) {
      throw err;
    }
  }

  try {
    const legacyPage = await fetchExplorePage(client, queryBase);
    if (signal?.aborted) {
      return { routes: [], total: 0, truncated: false, source: 'rpc_page' };
    }
    const routes = toNearbyRoutes(legacyPage.items);
    return {
      routes,
      total: legacyPage.total,
      truncated: legacyPage.hasMore,
      source: 'rpc_page',
    };
  } catch (legacyErr) {
    if (signal?.aborted) {
      return { routes: [], total: 0, truncated: false, source: 'unavailable' };
    }
    if (isMissingRpcError(legacyErr)) {
      return { routes: [], total: 0, truncated: false, source: 'unavailable' };
    }
    throw legacyErr;
  }
}

/**
 * Fetches latest public activity timestamps and photo flags ONLY for a capped set
 * of route IDs. Tries the aggregate `route_activity_timestamps` RPC with PostgREST
 * `.in('route_id', uniqueIds).limit(uniqueIds.length)` filtering and a strict ID
 * allowlist (preserving saves, votes, photos, rides, comments, and `hasPhotos`
 * with no voter/user IDs and no global client fetch). Falls back to scoped
 * `route_comments` / `completed_routes` selects only when the RPC is missing or
 * cannot be filtered. Degrades gracefully on errors or RLS denials.
 */
export async function loadScopedRouteActivity(
  client: SupabaseClient,
  routeIds: readonly string[],
  options?: {
    maxRows?: number;
    signal?: AbortSignal;
  },
): Promise<Record<string, RouteActivityInfo>> {
  if (options?.signal?.aborted) return {};
  const uniqueIds = Array.from(
    new Set(routeIds.filter((id) => typeof id === 'string' && id.trim().length > 0)),
  ).slice(0, HOME_ACTIVITY_CHUNK_SIZE);
  if (uniqueIds.length === 0) return {};
  const allowedIds = new Set(uniqueIds);

  let shouldFallback = false;
  if (typeof client.rpc === 'function') {
    try {
      const rpcQuery = client.rpc('route_activity_timestamps') as unknown as {
        in?: (
          column: string,
          values: readonly string[],
        ) => {
          limit?: (
            count: number,
          ) => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
        };
      } | null | undefined;
      if (typeof rpcQuery?.in === 'function') {
        const filtered = rpcQuery.in('route_id', uniqueIds);
        if (typeof filtered?.limit === 'function') {
          const { data, error } = await filtered.limit(uniqueIds.length);
          if (options?.signal?.aborted) return {};
          if (error) {
            if (isMissingRpcError(error)) {
              shouldFallback = true;
            } else {
              return {};
            }
          } else if (Array.isArray(data)) {
            const map: Record<string, RouteActivityInfo> = {};
            for (const row of data as Record<string, any>[]) {
              if (typeof row?.route_id !== 'string' || !allowedIds.has(row.route_id)) continue;
              const rawKind = typeof row.last_activity_kind === 'string' ? row.last_activity_kind : undefined;
              const kind = rawKind && ACTIVITY_KINDS.has(rawKind as RouteActivityKind)
                ? (rawKind as RouteActivityKind)
                : undefined;
              map[row.route_id] = {
                lastActivityAt: typeof row.last_activity_at === 'string' ? row.last_activity_at : null,
                kind,
                hasPhotos: typeof row.has_photos === 'boolean' ? row.has_photos : undefined,
              };
            }
            return map;
          } else {
            return {};
          }
        } else {
          shouldFallback = true;
        }
      } else {
        shouldFallback = true;
      }
    } catch (err) {
      if (options?.signal?.aborted) return {};
      if (isMissingRpcError(err)) {
        shouldFallback = true;
      } else {
        return {};
      }
    }
  } else {
    shouldFallback = true;
  }

  if (!shouldFallback || options?.signal?.aborted) return {};

  const maxRows = Math.min(
    Math.max(Math.trunc(options?.maxRows ?? HOME_ACTIVITY_MAX_ROWS) || HOME_ACTIVITY_MAX_ROWS, 1),
    HOME_ACTIVITY_MAX_ROWS,
  );

  const safeSelect = async (
    table: 'route_comments' | 'completed_routes',
    fields: string,
    orderCol: string,
  ): Promise<Record<string, unknown>[]> => {
    try {
      const { data, error } = await client
        .from(table)
        .select(fields)
        .in('route_id', uniqueIds)
        .order(orderCol, { ascending: false })
        .limit(maxRows);
      if (error) {
        if (['42P01', 'PGRST205', '42501'].includes(error.code ?? '')) {
          return [];
        }
        return [];
      }
      const rows: unknown = data;
      if (!Array.isArray(rows)) {
        return [];
      }
      const isRecord = (item: unknown): item is Record<string, unknown> =>
        typeof item === 'object' && item !== null && !Array.isArray(item);
      return rows.filter(isRecord);
    } catch {
      return [];
    }
  };

  const [commentRows, completionRows] = await Promise.all([
    safeSelect('route_comments', 'route_id,created_at', 'created_at'),
    safeSelect('completed_routes', 'route_id,completed_at', 'completed_at'),
  ]);

  if (options?.signal?.aborted) return {};
  return buildScopedActivityMap(commentRows, completionRows);
}

/**
 * Loads strictly the signed-in rider's own bookmarks, completions, and ratings
 * in capped batches (never other riders' records or global tables).
 */
export async function loadOwnHomeCollections(
  client: SupabaseClient,
  userId: string,
  options?: {
    maxIds?: number;
    signal?: AbortSignal;
  },
): Promise<OwnHomeCollections> {
  const maxIds = clampHomeCollectionMaxIds(options?.maxIds ?? HOME_COLLECTION_MAX_IDS);
  if (!userId || options?.signal?.aborted) {
    return {
      userId,
      bookmarkIds: [],
      completions: [],
      ratings: [],
      truncated: false,
    };
  }

  const [marksRaw, ridesRaw, ratingsRaw] = await Promise.all([
    checked(
      client
        .from('route_bookmarks')
        .select('id,route_id')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(0, maxIds - 1),
    ),
    checked(
      client
        .from('completed_routes')
        .select('id,route_id,user_id,completed_at')
        .eq('user_id', userId)
        .order('completed_at', { ascending: false })
        .range(0, maxIds - 1),
    ),
    checked(
      client
        .from('route_ratings')
        .select('id,route_id,rating,rating_type')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(0, maxIds - 1),
    ),
  ]);

  if (options?.signal?.aborted) {
    return {
      userId,
      bookmarkIds: [],
      completions: [],
      ratings: [],
      truncated: false,
    };
  }

  const marks = (marksRaw as Record<string, any>[] | null) ?? [];
  const rides = (ridesRaw as Record<string, any>[] | null) ?? [];
  const ratingsRows = (ratingsRaw as Record<string, any>[] | null) ?? [];

  const bookmarkIds = Array.from(
    new Set(
      marks
        .map((m) => (typeof m?.route_id === 'string' ? m.route_id : ''))
        .filter(Boolean),
    ),
  );

  return {
    userId,
    bookmarkIds,
    completions: rides.map((r) => ({
      id: r.id,
      routeId: r.route_id,
      userId: r.user_id,
      completedAt: r.completed_at,
    })),
    ratings: ratingsRows.map((r) => ({
      routeId: r.route_id,
      userId,
      value: ((r.rating_type ? r.rating_type === 'up' : r.rating) ? 1 : -1) as 1 | -1,
    })),
    truncated: marks.length >= maxIds || rides.length >= maxIds || ratingsRows.length >= maxIds,
  };
}

/**
 * Bounded, owner-scoped batch pager using deterministic ordering so older
 * rides, saves, ratings, and created routes are not truncated by a single page.
 */
async function pagedRowsWhere(
  client: SupabaseClient,
  table: string,
  fields: string,
  filters: ReadonlyArray<[string, string]>,
  options?: {
    orderBy?: string;
    ascending?: boolean;
    batchSize?: number;
    maxBatches?: number;
    signal?: AbortSignal;
  },
): Promise<{ rows: Record<string, any>[]; truncated: boolean }> {
  const batchSize = clampPersonalBatchSize(options?.batchSize ?? PERSONAL_BATCH_SIZE);
  const maxBatches = clampPersonalMaxBatches(options?.maxBatches ?? PERSONAL_MAX_BATCHES);
  const orderBy = options?.orderBy ?? 'id';
  const ascending = options?.ascending ?? true;

  const result: Record<string, any>[] = [];
  let truncated = false;

  for (let batch = 0; batch < maxBatches; batch += 1) {
    if (options?.signal?.aborted) break;
    const from = batch * batchSize;
    const to = from + batchSize - 1;
    let query = client.from(table).select(fields);
    for (const [col, val] of filters) {
      query = query.eq(col, val);
    }
    query = query.order(orderBy, { ascending });
    if (orderBy !== 'id') {
      query = query.order('id', { ascending: true });
    }
    const { data, error } = await query.range(from, to);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    const rowsList = Array.isArray(data) ? (data as Record<string, any>[]) : [];
    if (rowsList.length === 0) break;
    result.push(...rowsList);
    if (rowsList.length < batchSize) break;
    if (batch === maxBatches - 1) {
      truncated = true;
    }
  }

  return { rows: result, truncated };
}

/**
 * Bounded batch route loader for Favorites, Profile/Passport, and My List.
 * Pages through unique IDs in chunks of at most 50, uses the lightweight
 * `route_stages` card projection (never heavy geometry/tracks), and tolerates
 * legacy schemas missing `route_stages`.
 */
export async function loadRoutesByIdsBatched(
  client: SupabaseClient,
  ids: readonly string[],
  options?: {
    maxIds?: number;
    chunkSize?: number;
    signal?: AbortSignal;
  },
): Promise<{ routes: RouteItem[]; truncated: boolean }> {
  const maxIds = Math.min(
    Math.max(Math.trunc(options?.maxIds ?? PERSONAL_ROUTE_MAX_IDS) || PERSONAL_ROUTE_MAX_IDS, 1),
    PERSONAL_ROUTE_MAX_IDS,
  );
  const chunkSize = Math.min(
    Math.max(Math.trunc(options?.chunkSize ?? PERSONAL_ROUTE_CHUNK_SIZE) || PERSONAL_ROUTE_CHUNK_SIZE, 1),
    PERSONAL_ROUTE_CHUNK_SIZE,
  );

  const uniqueAll = Array.from(
    new Set(ids.filter((id) => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim())),
  );
  const truncated = uniqueAll.length > maxIds;
  const uniqueIds = uniqueAll.slice(0, maxIds);

  if (uniqueIds.length === 0 || options?.signal?.aborted) {
    return { routes: [], truncated: false };
  }

  const routes: RouteItem[] = [];
  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    if (options?.signal?.aborted) break;
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const data = await checked(
      client
        .from('routes')
        .select('id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)')
        .in('id', chunk),
    );
    const rowsList = (data as Record<string, any>[] | null) ?? [];
    if (rowsList.length === 0) continue;

    const stageMap = new Map<string, Partial<RouteItem>>();
    const { data: stages, error: stageErr } = await client
      .from('route_stages')
      .select(ROUTE_STAGE_CARD_PROJECTION)
      .in('route_id', rowsList.map((r) => String(r.id)));
    if (stageErr) {
      if (!['42P01', 'PGRST205'].includes(stageErr.code ?? '')) {
        throw Object.assign(new Error(stageErr.message), { code: stageErr.code });
      }
    } else if (Array.isArray(stages)) {
      for (const s of stages as Record<string, any>[]) {
        if (typeof s.route_id === 'string') {
          stageMap.set(s.route_id, readStageCardDetails(s));
        }
      }
    }

    for (let j = 0; j < rowsList.length; j += 1) {
      const r = rowsList[j];
      routes.push(readRoute(r as Parameters<typeof readRoute>[0], i + j, stageMap.get(String(r.id)) ?? {}));
    }
  }

  return { routes, truncated };
}

/**
 * Loads strictly the signed-in rider's own created routes (`created_by = userId`)
 * in bounded batches using the lightweight `route_stages` card projection.
 */
export async function loadOwnRoutes(
  client: SupabaseClient,
  userId: string,
  options?: {
    batchSize?: number;
    maxBatches?: number;
    signal?: AbortSignal;
  },
): Promise<{ routes: RouteItem[]; truncated: boolean }> {
  if (!userId || options?.signal?.aborted) {
    return { routes: [], truncated: false };
  }

  const { rows: rawRoutes, truncated } = await pagedRowsWhere(
    client,
    'routes',
    'id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)',
    [['created_by', userId]],
    {
      orderBy: 'created_at',
      ascending: false,
      batchSize: options?.batchSize,
      maxBatches: options?.maxBatches,
      signal: options?.signal,
    },
  );

  if (options?.signal?.aborted || rawRoutes.length === 0) {
    return { routes: [], truncated };
  }

  const stageMap = new Map<string, Partial<RouteItem>>();
  for (let i = 0; i < rawRoutes.length; i += PERSONAL_ROUTE_CHUNK_SIZE) {
    if (options?.signal?.aborted) break;
    const chunkIds = rawRoutes.slice(i, i + PERSONAL_ROUTE_CHUNK_SIZE).map((r) => String(r.id));
    const { data: stages, error: stageErr } = await client
      .from('route_stages')
      .select(ROUTE_STAGE_CARD_PROJECTION)
      .in('route_id', chunkIds);
    if (stageErr) {
      if (!['42P01', 'PGRST205'].includes(stageErr.code ?? '')) {
        throw Object.assign(new Error(stageErr.message), { code: stageErr.code });
      }
      break;
    } else if (Array.isArray(stages)) {
      for (const s of stages as Record<string, any>[]) {
        if (typeof s.route_id === 'string') {
          stageMap.set(s.route_id, readStageCardDetails(s));
        }
      }
    }
  }

  const routes = rawRoutes.map((r, idx) =>
    readRoute(r as Parameters<typeof readRoute>[0], idx, stageMap.get(String(r.id)) ?? {}),
  );
  return { routes, truncated };
}

/**
 * Loads route IDs referenced by the signed-in rider's own saved trips
 * (`owner_id = ownerId`) in bounded batches. Tolerates missing `rider_trips`.
 */
export async function loadOwnTripRouteIds(
  client: SupabaseClient,
  ownerId: string,
  options?: {
    batchSize?: number;
    maxBatches?: number;
    signal?: AbortSignal;
  },
): Promise<{ routeIds: string[]; truncated: boolean }> {
  if (!ownerId || options?.signal?.aborted) {
    return { routeIds: [], truncated: false };
  }

  try {
    const { rows: tripRows, truncated } = await pagedRowsWhere(
      client,
      'rider_trips',
      'id,days',
      [['owner_id', ownerId]],
      {
        orderBy: 'updated_at',
        ascending: false,
        batchSize: options?.batchSize,
        maxBatches: options?.maxBatches,
        signal: options?.signal,
      },
    );
    if (options?.signal?.aborted) {
      return { routeIds: [], truncated: false };
    }
    return { routeIds: extractTripRouteIds(tripRows), truncated };
  } catch (err) {
    const code = (err as { code?: string }).code ?? '';
    if (['42P01', '42883', 'PGRST202', 'PGRST205'].includes(code)) {
      return { routeIds: [], truncated: false };
    }
    throw err;
  }
}

/**
 * Loads strictly the signed-in rider's own bookmarks, completions, ratings, and
 * (optionally) own created routes by paging through bounded batches so older
 * rides and saves are preserved without loading global or other riders' data.
 */
export async function loadOwnPersonalCollections(
  client: SupabaseClient,
  userId: string,
  options?: {
    includeOwnRoutes?: boolean;
    batchSize?: number;
    maxBatches?: number;
    signal?: AbortSignal;
  },
): Promise<OwnPersonalCollections> {
  if (!userId || options?.signal?.aborted) {
    return {
      userId,
      bookmarkIds: [],
      completions: [],
      ratings: [],
      ownRoutes: [],
      truncated: false,
    };
  }

  const pageOpts = {
    batchSize: options?.batchSize,
    maxBatches: options?.maxBatches,
    signal: options?.signal,
  };

  const [marksRes, ridesRes, ratingsRes, ownRoutesRes] = await Promise.all([
    pagedRowsWhere(client, 'route_bookmarks', 'id,route_id', [['user_id', userId]], {
      ...pageOpts,
      orderBy: 'id',
      ascending: true,
    }),
    pagedRowsWhere(
      client,
      'completed_routes',
      'id,route_id,user_id,completed_at',
      [['user_id', userId]],
      {
        ...pageOpts,
        orderBy: 'completed_at',
        ascending: false,
      },
    ),
    pagedRowsWhere(
      client,
      'route_ratings',
      'id,route_id,rating,rating_type',
      [['user_id', userId]],
      {
        ...pageOpts,
        orderBy: 'id',
        ascending: true,
      },
    ),
    options?.includeOwnRoutes
      ? loadOwnRoutes(client, userId, pageOpts)
      : Promise.resolve({ routes: [] as RouteItem[], truncated: false }),
  ]);

  if (options?.signal?.aborted) {
    return {
      userId,
      bookmarkIds: [],
      completions: [],
      ratings: [],
      ownRoutes: [],
      truncated: false,
    };
  }

  const bookmarkIds = Array.from(
    new Set(
      marksRes.rows
        .map((m) => (typeof m?.route_id === 'string' ? m.route_id : ''))
        .filter(Boolean),
    ),
  );

  return {
    userId,
    bookmarkIds,
    completions: ridesRes.rows.map((r) => ({
      id: r.id,
      routeId: r.route_id,
      userId: r.user_id,
      completedAt: r.completed_at,
    })),
    ratings: ratingsRes.rows.map((r) => ({
      routeId: r.route_id,
      userId,
      value: ((r.rating_type ? r.rating_type === 'up' : r.rating) ? 1 : -1) as 1 | -1,
    })),
    ownRoutes: ownRoutesRes.routes,
    truncated: marksRes.truncated || ridesRes.truncated || ratingsRes.truncated || ownRoutesRes.truncated,
  };
}

export async function loadState(client: SupabaseClient, user: User | null): Promise<AppState> {
  const mine = (table: string, fields: string) => user ? rows(client, table, fields, ['user_id', user.id]) : [];
  const [routes, extras, users, profile, ratings, marks, rides, comments, reports, serverActivity] = await Promise.all([
    rows(client, 'routes', 'id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)'),
    rows(client, 'route_stages', ROUTE_STAGE_CARD_PROJECTION, undefined, 'route_id').catch(e => {
      if (['42P01', 'PGRST205'].includes(e.code)) return null;
      throw e;
    }),
    rows(client, 'users', 'id,username,created_at'),
    user ? fetchOwnProfileRow(client, user.id, 'location,theme,distance_unit') : null,
    mine('route_ratings', 'id,route_id,rating,rating_type'), mine('route_bookmarks', 'id,route_id'),
    rows(client, 'completed_routes', 'id,route_id,user_id,completed_at'),
    rows(client, 'route_comments', 'id,route_id,user_id,content,created_at'),
    mine('route_reports', 'id,route_id,details,created_at'),
    loadServerActivity(client).catch(e => {
      if (['42883', '42P01', 'PGRST202', 'PGRST205'].includes(e.code)) return null;
      throw e;
    }),
  ]);
  if (user && !profile) throw new Error('Profile missing');
  const meta = user?.user_metadata ?? {};
  const [lat, lng] = String(profile?.location ?? '').split(',').map(Number);
  const coords = validPoint({ lat, lng }) ? { lat, lng } : null;
  const details = new Map(extras?.map(x => [x.route_id, readStageCardDetails(x)]));
  const useCurrentLocation = typeof meta.useCurrentLocation === 'boolean' ? meta.useCurrentLocation : true;
  const autoRoadRouting = typeof meta.autoRoadRouting === 'boolean' ? meta.autoRoadRouting : false;
  return {
    version: 2,
    activeUserId: user?.id ?? null,
    manualLocation: null,
    stageSupport: extras !== null,
    activitySupport: serverActivity !== null,
    serverActivity: serverActivity ?? undefined,
    routes: routes.sort((a, b) => compareRoutesGlobalOrder(a as { created_at?: string | null; id: string }, b as { created_at?: string | null; id: string }))
      .map((r, i) => readRoute(r as Parameters<typeof readRoute>[0], i, details.get(r.id) ?? {})),
    users: users.map(u => {
      const own = user?.id === u.id;
      const label = (name: string) => own && typeof meta[name] === 'string' ? meta[name] : '';
      return {
        id: u.id, username: u.username, displayName: label('displayName') || u.username,
        avatarInitials: u.username.slice(0, 2).toUpperCase(), accentColor: '#996127', createdAt: u.created_at,
        homeCoords: own ? coords : null, homeBase: own ? (label('homeBase') || profile?.location || '') : '',
        bike: label('bike'), bio: label('bio'), theme: own && profile?.theme === 'light' ? 'light' : 'dark',
        distanceUnit: own && profile?.distance_unit === 'km' ? 'km' : 'mi',
        useCurrentLocation: own ? useCurrentLocation : true,
        autoRoadRouting: own ? autoRoadRouting : false,
      };
    }),
    ratings: ratings.map(r => ({ routeId: r.route_id, userId: user!.id, value: (r.rating_type ? r.rating_type === 'up' : r.rating) ? 1 : -1 })),
    bookmarks: user ? { [user.id]: marks.map(m => m.route_id) } : {},
    completions: rides.map(r => ({ id: r.id, routeId: r.route_id, userId: r.user_id, completedAt: r.completed_at })),
    comments: comments.map(c => ({ id: c.id, routeId: c.route_id, userId: c.user_id, createdAt: c.created_at, content: c.content })),
    reports: reports.map(r => ({ id: r.id, routeId: r.route_id, userId: user!.id, reason: 'other', details: r.details, createdAt: r.created_at })),
    photos: [],
  };
}

export async function saveProfile(client: SupabaseClient, id: string, p: Partial<RiderProfile>) {
  const { theme, distanceUnit, homeCoords, ...data } = p;
  const fields: Record<string, string | null> = {};
  if (homeCoords === null) fields.location = null;
  if (theme) fields.theme = theme;
  if (distanceUnit) fields.distance_unit = distanceUnit;
  if (homeCoords) fields.location = homeCoords.lat.toFixed(6) + ', ' + homeCoords.lng.toFixed(6);
  if (Object.keys(fields).length) await checked(client.from('users').update(fields).eq('id', id).select('id').single());
  if (Object.keys(data).length) { const { error } = await client.auth.updateUser({ data }); if (error) throw error; }
}
