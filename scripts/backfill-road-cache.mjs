#!/usr/bin/env node
/**
 * Audit and optionally backfill missing/stale `public.route_road_cache` rows.
 *
 * Usage:
 *   # Audit all routes (read-only, prints missing/stale routes):
 *   SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/backfill-road-cache.mjs --dry-run
 *
 *   # Audit specific routes:
 *   SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/backfill-road-cache.mjs --dry-run \
 *     --route-id bcaea0c6-8a5c-4d1f-ac91-4259731839cb --route-id 7fc71484-3d56-49ef-9cd5-a00d508c8676
 *
 *   # Backfill missing/stale routes (requires service role key):
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node scripts/backfill-road-cache.mjs --apply
 */
import { createClient } from '@supabase/supabase-js';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const dryRun = !apply || args.includes('--dry-run');
const delayArgIdx = args.indexOf('--delay-ms');
const delayMs = delayArgIdx >= 0 ? Math.max(250, Number(args[delayArgIdx + 1]) || 1100) : 1100;

const targetIds = new Set();
for (let i = 0; i < args.length; i += 1) {
  if (args[i] === '--route-id' && args[i + 1]) {
    targetIds.add(args[i + 1].trim().toLowerCase());
  }
}

const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim();
const supabaseKey = (
  (apply ? process.env.SUPABASE_SERVICE_ROLE_KEY : '') ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();

if (!supabaseUrl || !supabaseKey) {
  console.error('Missing SUPABASE_URL and SUPABASE_ANON_KEY (for --dry-run) or SUPABASE_SERVICE_ROLE_KEY (for --apply).');
  process.exit(1);
}

if (apply && !process.env.SUPABASE_SERVICE_ROLE_KEY) {
  console.error('--apply requires SUPABASE_SERVICE_ROLE_KEY so RLS allows updating all routes.');
  process.exit(1);
}

const client = createClient(supabaseUrl, supabaseKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function encodeSigned(value) {
  let num = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (num >= 0x20) {
    out += String.fromCharCode((0x20 | (num & 0x1f)) + 63);
    num >>= 5;
  }
  out += String.fromCharCode(num + 63);
  return out;
}

function encodePolyline5(points) {
  let prevLat = 0;
  let prevLng = 0;
  let result = '';
  for (const pt of points) {
    const lat = Math.round(pt.lat * 1e5);
    const lng = Math.round(pt.lng * 1e5);
    result += encodeSigned(lat - prevLat);
    result += encodeSigned(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return result;
}

function validPoint(p) {
  return (
    p &&
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  );
}

function geoPoint(raw) {
  const geo = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const coords = geo?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return null;
  const pt = { lat: Number(coords[1]), lng: Number(coords[0]) };
  return validPoint(pt) ? pt : null;
}

function waypointsMatchExact(a, b, tolerance = 1e-5) {
  if (!Array.isArray(a) || a.length !== b.length || b.length === 0) return false;
  for (let i = 0; i < b.length; i += 1) {
    if (!validPoint(a[i])) return false;
    if (Math.abs(a[i].lat - b[i].lat) > tolerance || Math.abs(a[i].lng - b[i].lng) > tolerance) {
      return false;
    }
  }
  return true;
}

function resolveWaypoints(route, details) {
  const start = geoPoint(route.start_point);
  const end = geoPoint(route.end_point);
  if (!start || !end) return null;
  const stops = details?.waypoints;
  const matches = (a, b) => Math.abs(a.lat - b.lat) < 1e-6 && Math.abs(a.lng - b.lng) < 1e-6;
  if (
    Array.isArray(stops) &&
    stops.length >= 2 &&
    stops.every(validPoint) &&
    matches(stops[0], start) &&
    matches(stops[stops.length - 1], end)
  ) {
    return stops.map((p) => ({ lat: p.lat, lng: p.lng }));
  }
  return [start, end];
}

async function fetchAll(table, fields, order = 'id') {
  const rows = [];
  for (;;) {
    const { data, count, error } = await client
      .from(table)
      .select(fields, { count: 'exact' })
      .order(order)
      .range(rows.length, rows.length + 499);
    if (error) throw new Error(`${table}: ${error.message}`);
    if (!data?.length) break;
    rows.push(...data);
    if (count !== null && rows.length >= count) break;
  }
  return rows;
}

async function fetchOsrmRoad(waypoints) {
  const coords = waypoints.map((p) => `${p.lng},${p.lat}`).join(';');
  const url = `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`;
  const resp = await fetch(url, {
    headers: { 'User-Agent': 'RocketMoto-RoadCache-Backfill/1.0' },
  });
  if (!resp.ok) {
    throw new Error(`OSRM HTTP ${resp.status}`);
  }
  const data = await resp.json();
  const route = data?.routes?.[0];
  const rawCoords = route?.geometry?.coordinates;
  if (data?.code !== 'Ok' || !Array.isArray(rawCoords) || rawCoords.length < 2) {
    throw new Error(`OSRM invalid response: ${data?.code || 'unknown'}`);
  }
  const points = rawCoords.map(([lng, lat]) => ({ lat: Number(lat), lng: Number(lng) }));
  return {
    polyline: encodePolyline5(points),
    distanceKm: Math.max(0, Number((route.distance / 1000).toFixed(2))),
    durationMinutes: Math.max(1, Math.round(route.duration / 60)),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const [routes, stages, cached] = await Promise.all([
  fetchAll('routes', 'id,title,start_point,end_point', 'id'),
  fetchAll('route_stages', 'route_id,details', 'route_id'),
  fetchAll('route_road_cache', 'route_id,waypoints', 'route_id'),
]);

const stageMap = new Map(stages.map((s) => [s.route_id, s.details]));
const cacheMap = new Map(cached.map((c) => [c.route_id, c.waypoints]));

const needsBackfill = [];
for (const route of routes) {
  if (targetIds.size > 0 && !targetIds.has(String(route.id).toLowerCase())) continue;
  const waypoints = resolveWaypoints(route, stageMap.get(route.id) ?? {});
  if (!waypoints || waypoints.length < 2) {
    console.log(`[SKIP] ${route.id} "${route.title}" — invalid endpoints`);
    continue;
  }
  const existing = cacheMap.get(route.id);
  const reason = !existing ? 'missing' : !waypointsMatchExact(existing, waypoints) ? 'stale' : null;
  if (reason) {
    needsBackfill.push({ route, waypoints, reason });
  }
}

console.log(`Scanned ${routes.length} routes; ${needsBackfill.length} need road cache backfill.`);
for (const item of needsBackfill) {
  console.log(`  - [${item.reason}] ${item.route.id} | ${item.route.title} | waypoints=${item.waypoints.length}`);
}

if (dryRun) {
  console.log('\nDry run only. Re-run with --apply and SUPABASE_SERVICE_ROLE_KEY to persist road paths.');
  process.exit(0);
}

let updated = 0;
let failed = 0;
for (const item of needsBackfill) {
  try {
    const road = await fetchOsrmRoad(item.waypoints);
    const { error } = await client
      .from('route_road_cache')
      .upsert(
        {
          route_id: item.route.id,
          waypoints: item.waypoints,
          polyline: road.polyline,
          distance_km: road.distanceKm,
          duration_minutes: road.durationMinutes,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'route_id' },
      );
    if (error) throw new Error(error.message);
    updated += 1;
    console.log(`[OK] ${item.route.id} "${item.route.title}" (${road.distanceKm} km, ${road.durationMinutes} min)`);
  } catch (err) {
    failed += 1;
    console.error(`[FAIL] ${item.route.id} "${item.route.title}": ${err instanceof Error ? err.message : err}`);
  }
  await sleep(delayMs);
}

console.log(`\nDone. Updated=${updated}, Failed=${failed}`);
process.exit(failed > 0 ? 1 : 0);
