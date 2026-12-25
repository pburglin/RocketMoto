// Netlify production preflight. HEAD keeps rider data out of responses and logs.
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

function isAnonJwt(key) {
  const parts = key.split('.');
  if (parts.length !== 3 || parts.some(part => !part)) return false;
  try {
    return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role === 'anon';
  } catch {
    return false;
  }
}

export async function checkProduction(env, fetchImpl) {
  const url = env.VITE_SUPABASE_URL?.trim();
  const key = env.VITE_SUPABASE_ANON_KEY?.trim();
  const base = URL.canParse(url) ? new URL(url) : null;
  if (!key || base?.protocol !== 'https:' || base.username || base.password) {
    throw new Error('Set VITE_SUPABASE_URL (HTTPS) and VITE_SUPABASE_ANON_KEY.');
  }
  const headers = { apikey: key };
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) {
    if (!isAnonJwt(key)) throw new Error('Use only the Supabase public anon or publishable key.');
    headers.Authorization = 'Bearer ' + key;
  }

  async function probe(path, params, expectDenied = false) {
    const endpoint = new URL('/rest/v1/' + path, base);
    endpoint.search = new URLSearchParams(params);
    const label = expectDenied ? `${path}.${params.select} privacy` : path;
    let response;
    try {
      response = await fetchImpl(endpoint, {
        method: 'HEAD', headers, redirect: 'error', signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw new Error(`Production check failed for ${label}. Check connectivity and configuration.`);
    }
    // PostgREST maps insufficient privileges to 401 for guests or 403 for authenticated roles.
    const passed = expectDenied ? [401, 403].includes(response.status) : response.ok;
    if (!passed) {
      throw new Error(`Check migrations and guest grants for ${label}. HTTP ${response.status}`);
    }
  }

  await probe('route_stages', { select: 'route_id,details', limit: 0 });
  await probe('routes', { select: 'id,start_point,end_point,distance,duration,upvotes,downvotes,route_tags(tag)', limit: 0 });

  // Invoke STABLE functions with real arguments. An outer limit=0 could skip execution.
  await probe('rpc/explore_routes_in_bounds', {
    p_south: 32.2, p_west: -111, p_north: 32.21, p_east: -110.99,
    p_limit: 1, p_offset: 0, p_include_map_pins: false, p_max_pins: 1,
  });
  await probe('route_conditions', {
    select: 'id,route_id,lat,lng,source_type,category,severity,summary,details,source_ref,source_url,photo_urls,reported_at,expires_at,status,supersedes_id,created_by,created_at,updated_at',
    limit: 0,
  });
  await probe('rpc/get_shared_trip', { p_token: randomUUID() });
  await probe('rpc/leaderboard_routes_page', { p_limit: 1, p_offset: 0 });
  await probe('rpc/leaderboard_contributors_page', { p_limit: 1, p_offset: 0 });

  // Establish public access first. A combined denial could mask an exposed column.
  await probe('users', { select: 'id,username,created_at,avatar_url', limit: 0 });
  for (const select of ['location', 'theme', 'distance_unit']) {
    await probe('users', { select, limit: 0 }, true);
  }

  // Migration 10 reserves direct table reads for signed-in riders, even for shared trips.
  await probe('rider_trips', { select: 'private_note', limit: 0 }, true);
  await probe('trip_shares', { select: 'snapshot', limit: 0 }, true);
  await probe('passport_checkins', { select: 'photo_url', limit: 0 }, true);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await checkProduction(process.env, fetch);
}
