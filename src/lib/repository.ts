import type { SupabaseClient, User } from '@supabase/supabase-js';
import type { AppState, RiderProfile, RouteActivityInfo, RouteActivityKind, RoutePhoto } from '../types.ts';
import { readRoute, validPoint } from './legacy.ts';
import { normalizePhotoSource } from './artwork.ts';
import { isYouTubeUrl, normalizeMediaSource } from './video.ts';
import type { CoverPhotoEntry } from './photoLoader.ts';

export async function checked<T>(query: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>) {
  const { data, error } = await query;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return data;
}

// Page with a stable order even if the project's row cap is lower than ours.
async function rows(client: SupabaseClient, table: string, fields: string, filter?: [string, string], order = 'id') {
  const result = [];
  for (; ;) {
    let query = client.from(table).select(fields, { count: 'exact' }).order(order);
    if (filter) query = query.eq(...filter);
    const { data, count, error } = await query.range(result.length, result.length + 499);
    if (error) throw Object.assign(new Error(error.message), { code: error.code });
    if (!data?.length) break;
    result.push(...data);
    if (count !== null && result.length >= count) break;
  }
  return result as Record<string, any>[];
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

/**
 * Minimal scoped loader for Explore (/search) so direct loads and writes there
 * never pull global routes, route_stages, server activity, or all user profiles.
 */
export async function loadOwnProfile(client: SupabaseClient, user: User): Promise<RiderProfile> {
  const profile = await checked(
    client.from('users').select('id,username,created_at,location,theme,distance_unit').eq('id', user.id).maybeSingle(),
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

export async function loadState(client: SupabaseClient, user: User | null): Promise<AppState> {
  const mine = (table: string, fields: string) => user ? rows(client, table, fields, ['user_id', user.id]) : [];
  const [routes, extras, users, profile, ratings, marks, rides, comments, reports, serverActivity] = await Promise.all([
    rows(client, 'routes', 'id,title,description,start_point,end_point,distance,duration,created_by,created_at,upvotes,downvotes,route_tags(tag)'),
    rows(client, 'route_stages', 'route_id,details', undefined, 'route_id').catch(e => {
      if (['42P01', 'PGRST205'].includes(e.code)) return null;
      throw e;
    }),
    rows(client, 'users', 'id,username,created_at'),
    user ? checked(client.from('users').select('location,theme,distance_unit').eq('id', user.id).maybeSingle()) : null,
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
  const details = new Map(extras?.map(x => [x.route_id, x.details]));
  const useCurrentLocation = typeof meta.useCurrentLocation === 'boolean' ? meta.useCurrentLocation : true;
  const autoRoadRouting = typeof meta.autoRoadRouting === 'boolean' ? meta.autoRoadRouting : false;
  return {
    version: 2,
    activeUserId: user?.id ?? null,
    manualLocation: null,
    stageSupport: extras !== null,
    activitySupport: serverActivity !== null,
    serverActivity: serverActivity ?? undefined,
    routes: routes.sort((a, b) => b.created_at.localeCompare(a.created_at))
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
