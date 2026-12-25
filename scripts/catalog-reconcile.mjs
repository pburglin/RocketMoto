#!/usr/bin/env node
/**
 * Read-only catalog reconciliation for RM-001, RM-002, and RM-003.
 *
 * Compares public anonymous Supabase route catalog (optional, when
 * VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY are provided in env) against
 * local /tmp ledger & batch artifacts without writing to Supabase, repo
 * tracked files, or printing credentials / owner UUIDs.
 *
 * Usage:
 *   node scripts/catalog-reconcile.mjs [--offline] [--out /tmp/rm24-catalog-reconcile.json]
 *   VITE_SUPABASE_URL=... VITE_SUPABASE_ANON_KEY=... node scripts/catalog-reconcile.mjs
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_OUT = '/tmp/rm24-catalog-reconcile.json';
const DEFAULT_RM151_PATH = '/tmp/rm151.csv';
const DUP_ENDPOINT_METERS = 100;
const WAYPOINT_TOL = 1e-5; // matches src/lib/polyline.ts
const STAGE_ALIGN_TOL = 1e-6; // matches src/lib/legacy.ts
const DISTANCE_MISMATCH_RATIO = 0.15;
const DETOUR_RATIO_FLAG = 2.2;
const FR300_MAX_PLAUSIBLE_KM = 85;
const MAX_POLYLINE_LENGTH = 500_000;
const MAX_POLYLINE_POINTS = 100_000;
const MAX_VARINT_SHIFT = 35;

// Mirrors src/lib/rideBriefing.ts & src/lib/routeConfidence.ts coverage contract.
const RM107_COVERAGE_TARGET_PERCENT = 95;
const RM107_SOURCE_CONTRACT = 'src/lib/rideBriefing.ts';
const RM107_SURFACE_VALUES = new Set(['paved', 'mixed', 'gravel']);
const RM107_DIFFICULTY_VALUES = new Set(['moderate', 'technical', 'backcountry']);
const RM107_DIRECTION_VALUES = new Set(['one_way', 'out_and_back', 'loop', 'either']);
const RM107_BREAKDOWN_KEYS = ['paved', 'mixed', 'gravel', 'dirt', 'unknown'];
const RM107_LOOP_CLOSURE_KM = 0.5;
const RM107_MIN_LOOP_DISTANCE_KM = 1.5;
const RM107_COVERAGE_FIELDS = [
  { key: 'distance', label: 'Distance' },
  { key: 'duration', label: 'Est. ride time' },
  { key: 'surface', label: 'Surface' },
  { key: 'difficulty', label: 'Difficulty' },
  { key: 'elevationGain', label: 'Elevation gain' },
  { key: 'peakElevation', label: 'Peak elevation' },
  { key: 'elevationProfile', label: 'Elevation profile' },
  { key: 'direction', label: 'Direction' },
  { key: 'surfaceBreakdown', label: 'Surface breakdown' },
  { key: 'technicalSections', label: 'Technical sections' },
];

const RM001_TARGETS = {
  AZ_ADDITIONS: 100,
  WEST_COMBINED_ADDITIONS: 100, // CA + UT + NV + CO
};

const WEST_STATES = ['CA', 'UT', 'NV', 'CO'];

const RM002_TARGETS = {
  FR: 25,
  GB: 25,
  NL: 25,
  MA: 25,
  TR: 25,
  CN: 25,
  ID: 25,
};

const EXPECTED_TASKS_MD = {
  RM001: {
    AZ_ADDITIONS: 40,
    WEST_COMBINED_ADDITIONS: 64,
  },
  RM002: {
    FR: 23,
    GB: 21,
    NL: 14,
    MA: 21,
    TR: 18,
    CN: 12,
    ID: 22,
  },
};

const MOTORCYCLE_RIDER_DOMAINS = [
  'motorcycleroads.com',
  'pashnit.com',
  'ridermagazine.com',
  'greatmotorcycleroads.com',
  'ridebdr.com',
  'butlermaps.com',
  'bestbikingroads.com',
  'advrider.com',
  'motowhere.com',
  'motorcycle.com',
  'revzilla.com',
  'dangerousroads.org',
  'twistyroad.com',
  'roadrunner.travel',
  'motorcyclistonline.com',
];

const BAD_PHOTO_PATTERNS = [
  { label: 'bintan_1677_book_title_page', re: /The_Coasting_Pilot/i },
  { label: 'bagdad_barbed_wire', re: /Barbed_wire_\(21583514911\)/i },
  { label: 'imperial_dam_skydiving', re: /high_altitude-low_opening_student_pulls_his_rip_cord/i },
];

const BANNED_ACCESS_PATTERNS = [
  { label: 'cn_tianmen_shuttle_only', re: /tianmen|tongtian avenue/i },
  { label: 'cn_guoliang_shuttle_only', re: /guoliang/i },
];

const FR300_RE = /\bfr[\s-]*300\b|\bold\s+rim\s+road\b|\brim\s+road\b/i;

function isFr300Route(route) {
  return FR300_RE.test(route?.title ?? '') || FR300_RE.test(route?.highway ?? '');
}
const WATCH_ROUTE_RE =
  /rim road|fr\s*300|mogollon rim|three forks|fr\s*249|middlemarch|swift trail|moki dugway|burr trail|boreas pass|kebler pass|geronimo trail|cherry road|perkinsville|cibola|coronado trail|rucker canyon|bintan|bagdad to iron springs|imperial dam/i;

function parseArgs(argv) {
  const args = {
    offline: false,
    out: DEFAULT_OUT,
    liveIndexOut: null,
    baselinePath: DEFAULT_RM151_PATH,
    noBaseline: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--offline') {
      args.offline = true;
    } else if (arg === '--no-baseline') {
      args.noBaseline = true;
      args.baselinePath = null;
    } else if (arg === '--out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('Flag --out requires a file path.');
      args.out = next;
      i += 1;
    } else if (arg === '--live-index-out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('Flag --live-index-out requires a file path.');
      args.liveIndexOut = next;
      i += 1;
    } else if (arg === '--baseline') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('Flag --baseline requires a file path.');
      args.baselinePath = next;
      args.noBaseline = false;
      i += 1;
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }
  return args;
}

function normTitle(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isValidLatLng(p) {
  return (
    p !== null &&
    typeof p === 'object' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  );
}

function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function polylineLengthKm(points) {
  let totalMeters = 0;
  for (let i = 1; i < points.length; i += 1) {
    totalMeters += haversineMeters(points[i - 1], points[i]);
  }
  return totalMeters / 1000;
}

/**
 * Bounded polyline5 decoder mirroring src/lib/polyline.ts (zero-dependency copy
 * so this script stays standalone under any Node version).
 */
function decodePolyline5(encoded) {
  if (typeof encoded !== 'string' || encoded.length === 0 || encoded.length > MAX_POLYLINE_LENGTH) {
    return [];
  }
  const points = [];
  let index = 0;
  let lat = 0;
  let lng = 0;

  while (index < encoded.length) {
    if (points.length >= MAX_POLYLINE_POINTS) return [];

    let result = 0;
    let shift = 0;
    let byte;
    do {
      if (index >= encoded.length || shift > MAX_VARINT_SHIFT) return [];
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) return [];
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    result = 0;
    shift = 0;
    do {
      if (index >= encoded.length || shift > MAX_VARINT_SHIFT) return [];
      byte = encoded.charCodeAt(index++) - 63;
      if (byte < 0 || byte > 63) return [];
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    const decLat = lat / 1e5;
    const decLng = lng / 1e5;
    if (!isValidLatLng({ lat: decLat, lng: decLng })) return [];
    points.push({ lat: decLat, lng: decLng });
  }

  return points;
}

function parseGeoPoint(raw) {
  if (!raw) return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (obj && Array.isArray(obj.coordinates) && obj.coordinates.length >= 2) {
    const [lng, lat] = obj.coordinates;
    if (isValidLatLng({ lat, lng })) return { lat, lng };
  }
  if (isValidLatLng(obj)) {
    return { lat: obj.lat, lng: obj.lng };
  }
  return null;
}

function parseDurationMinutes(interval) {
  if (typeof interval !== 'string' || !interval.trim()) return null;
  const days = Number(interval.match(/(\d+) days?/)?.[1] ?? 0);
  const time = interval.match(/(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!time && !days) return null;
  return days * 1440 + (time ? Math.round(+time[1] * 60 + +time[2] + +time[3] / 60) : 0);
}

function isEndpointDup(aStart, aEnd, bStart, bEnd, maxMeters = DUP_ENDPOINT_METERS) {
  if (!aStart || !aEnd || !bStart || !bEnd) return false;
  const fwd = haversineMeters(aStart, bStart) <= maxMeters && haversineMeters(aEnd, bEnd) <= maxMeters;
  const rev = haversineMeters(aStart, bEnd) <= maxMeters && haversineMeters(aEnd, bStart) <= maxMeters;
  return fwd || rev;
}

function waypointsMatchExact(a, b, tol = WAYPOINT_TOL) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || b.length === 0) return false;
  return b.every(
    (pt, i) =>
      Number.isFinite(a[i]?.lat) &&
      Number.isFinite(a[i]?.lng) &&
      Math.abs(a[i].lat - pt.lat) <= tol &&
      Math.abs(a[i].lng - pt.lng) <= tol,
  );
}

/**
 * Mirrors src/lib/legacy.ts readRoute(): falls back to [start, end] when
 * route_stages is absent or details.waypoints does not align with endpoints.
 */
function computeEffectiveWaypoints(details, start, end) {
  const stops = Array.isArray(details?.waypoints) ? details.waypoints : [];
  const matches = (a, b) =>
    Math.abs(a.lat - b.lat) < STAGE_ALIGN_TOL && Math.abs(a.lng - b.lng) < STAGE_ALIGN_TOL;
  const stageAligned =
    Boolean(start && end) &&
    stops.length >= 2 &&
    stops.every(isValidLatLng) &&
    matches(stops[0], start) &&
    matches(stops[stops.length - 1], end);

  if (stageAligned) {
    return { waypoints: stops, source: 'stage', stageAligned: true };
  }
  if (start && end) {
    return { waypoints: [start, end], source: 'endpoints_fallback', stageAligned: false };
  }
  return { waypoints: stops, source: 'missing', stageAligned: false };
}

function isTrailRoute(route) {
  return (
    route.surface === 'gravel' ||
    route.surface === 'mixed' ||
    route.difficulty === 'Backcountry' ||
    (Array.isArray(route.tags) && route.tags.includes('dirt'))
  );
}

function extractSqlPayload(path) {
  if (!existsSync(path)) return [];
  const text = readFileSync(path, 'utf8');
  const m = text.match(/v_payload\s+jsonb\s*:=\s*\$([a-zA-Z0-9_]*)\$([\s\S]*?)\$\1\$::jsonb/);
  if (!m) return [];
  const parsed = JSON.parse(m[2]);
  return Array.isArray(parsed) ? parsed : [];
}

function parseCsvLine(line) {
  const out = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out;
}

function loadRm151Csv(path = '/tmp/rm151.csv') {
  if (!existsSync(path)) return [];
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [route_id, title, wpRaw] = parseCsvLine(lines[i]);
    let waypoints = [];
    try {
      waypoints = JSON.parse(wpRaw || '[]');
    } catch {
      waypoints = [];
    }
    rows.push({
      id: route_id,
      title,
      state: null,
      source: 'rm151.csv',
      start: waypoints[0] ?? null,
      end: waypoints[waypoints.length - 1] ?? null,
      waypoints,
    });
  }
  return rows;
}

function loadEnumeratedReport(paths) {
  for (const path of paths) {
    if (!existsSync(path)) continue;
    try {
      const json = JSON.parse(readFileSync(path, 'utf8'));
      const list = Array.isArray(json?.enumerated) ? json.enumerated : [];
      return {
        sourcePath: path,
        enumerated: list
          .filter((item) => item && typeof item.id === 'string')
          .map((item) => ({ id: item.id, title: item.title ?? '' })),
      };
    } catch {
      // Try next fallback path.
    }
  }
  return { sourcePath: null, enumerated: [] };
}

function hasRiderSource(sources) {
  if (!Array.isArray(sources)) return false;
  return sources.some((url) => {
    try {
      const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
      return MOTORCYCLE_RIDER_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
    } catch {
      return false;
    }
  });
}

const SUPABASE_HOST_RE = /^[a-z0-9][a-z0-9-]{1,62}\.supabase\.co$/i;
const PUBLISHABLE_KEY_RE = /^sb_publishable_[A-Za-z0-9_-]{16,256}$/;
const MAX_FETCH_PAGES = 200;

function validatePublicSupabaseConfig(rawUrl, rawKey) {
  const trimmedUrl = String(rawUrl ?? '').trim();
  const trimmedKey = String(rawKey ?? '').trim();
  if (!trimmedUrl || !trimmedKey) {
    throw new Error('Missing VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY.');
  }

  let parsed;
  try {
    parsed = new URL(trimmedUrl);
  } catch {
    throw new Error('VITE_SUPABASE_URL is not a valid URL.');
  }
  if (
    parsed.protocol !== 'https:' ||
    !SUPABASE_HOST_RE.test(parsed.hostname) ||
    parsed.username ||
    parsed.password ||
    parsed.port ||
    (parsed.pathname && parsed.pathname !== '/') ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('VITE_SUPABASE_URL must be an exact https://<project-ref>.supabase.co origin.');
  }

  const origin = parsed.origin;
  const projectRef = parsed.hostname.split('.')[0].toLowerCase();

  if (trimmedKey.startsWith('sb_secret_')) {
    throw new Error('Refusing Supabase secret key material.');
  }
  if (trimmedKey.startsWith('sb_publishable_')) {
    if (!PUBLISHABLE_KEY_RE.test(trimmedKey)) {
      throw new Error('Invalid Supabase publishable key format.');
    }
    return { origin, key: trimmedKey, keyType: 'publishable' };
  }

  const parts = trimmedKey.split('.');
  if (parts.length !== 3 || parts.some((part) => !part)) {
    throw new Error('Use only a Supabase public anon JWT or publishable key.');
  }
  let payload;
  try {
    payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new Error('Supabase public anon JWT payload could not be decoded.');
  }
  if (!payload || typeof payload !== 'object' || payload.role !== 'anon') {
    throw new Error('Refusing non-anon Supabase JWT role.');
  }
  const validIss =
    payload.iss === 'supabase' || payload.iss === `${origin}/auth/v1`;
  if (!validIss) {
    throw new Error('Unexpected Supabase JWT issuer.');
  }
  if (typeof payload.ref === 'string' && payload.ref.toLowerCase() !== projectRef) {
    throw new Error('Supabase anon JWT project ref does not match host.');
  }
  if (typeof payload.exp === 'number' && payload.exp * 1000 <= Date.now()) {
    throw new Error('Supabase public anon JWT is expired.');
  }

  return { origin, key: trimmedKey, keyType: 'anon_jwt' };
}

function parseContentRangeTotal(header) {
  if (!header) return null;
  const match = String(header).match(/\/(\d+)$/);
  return match ? Number(match[1]) : null;
}

async function fetchSupabaseTable(config, table, select, orderSpec = 'id.asc') {
  const rows = [];
  const pageSize = 500;
  let offset = 0;
  let total = null;
  const headers = {
    apikey: config.key,
    Accept: 'application/json',
    Prefer: 'count=exact',
  };
  if (config.keyType !== 'publishable') {
    headers.Authorization = `Bearer ${config.key}`;
  }

  for (let pageIndex = 0; pageIndex < MAX_FETCH_PAGES; pageIndex += 1) {
    const url = new URL(`${config.origin}/rest/v1/${table}`);
    url.searchParams.set('select', select);
    if (orderSpec) url.searchParams.set('order', orderSpec);
    url.searchParams.set('limit', String(pageSize));
    url.searchParams.set('offset', String(offset));
    const res = await fetch(url, {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      throw new Error(`Supabase GET ${table} failed: HTTP ${res.status}`);
    }
    const headerTotal = parseContentRangeTotal(res.headers.get('content-range'));
    if (Number.isFinite(headerTotal)) total = headerTotal;
    const page = await res.json();
    if (!Array.isArray(page) || page.length === 0) break;
    rows.push(...page);
    offset += page.length;
    if (total !== null && rows.length >= total) break;
    if (total === null && page.length < pageSize) break;
  }

  if (total !== null && rows.length < total) {
    throw new Error(`Supabase GET ${table} truncated at ${rows.length}/${total} rows`);
  }
  return { rows, total: total ?? rows.length };
}

function countDuplicateKeys(rows, keyFn) {
  const seen = new Set();
  let dupes = 0;
  for (const row of rows) {
    const key = keyFn(row);
    if (seen.has(key)) dupes += 1;
    else seen.add(key);
  }
  return dupes;
}

function analyzeRouteGeometry(route) {
  const flags = [];
  const wps = route.effectiveWaypoints;
  const declaredKm = route.distanceKm;
  const cacheKm = route.cacheDistanceKm ?? 0;
  const decodedKm = route.decodedKm ?? 0;
  const isTrail = isTrailRoute(route);

  let straightLineKm = null;
  let isLoop = false;
  let detourRatio = null;

  if (!route.hasCache) flags.push('missing_polyline');
  else if (route.decodedPoints < 2) flags.push('invalid_polyline');

  if (wps.length < 2) {
    flags.push('fewer_than_2_waypoints');
  } else {
    straightLineKm = haversineMeters(wps[0], wps[wps.length - 1]) / 1000;
    isLoop = straightLineKm < 0.5;
    if (isLoop && wps.length <= 2) {
      flags.push('google_maps_collapsed_loop');
    }
    if (!isLoop && decodedKm > 0 && straightLineKm > 1) {
      detourRatio = decodedKm / straightLineKm;
      if (detourRatio >= DETOUR_RATIO_FLAG) {
        flags.push(`high_detour_ratio:${detourRatio.toFixed(2)}x`);
      }
    }
  }

  if (declaredKm > 0 && decodedKm > 0) {
    const diffRatio = Math.abs(decodedKm - declaredKm) / declaredKm;
    if (diffRatio > DISTANCE_MISMATCH_RATIO) {
      flags.push(`decoded_vs_declared_mismatch:${(diffRatio * 100).toFixed(1)}%`);
    }
  }
  if (cacheKm > 0 && decodedKm > 0) {
    const diffRatio = Math.abs(decodedKm - cacheKm) / cacheKm;
    if (diffRatio > DISTANCE_MISMATCH_RATIO) {
      flags.push(`decoded_vs_cache_mismatch:${(diffRatio * 100).toFixed(1)}%`);
    }
  }
  if (isTrail && route.trailVerified !== true) {
    flags.push('trail_unverified');
  }
  if (
    isFr300Route(route) &&
    Math.max(decodedKm, cacheKm, declaredKm) > FR300_MAX_PLAUSIBLE_KM
  ) {
    flags.push('rim_road_fr300_excessive_length');
  }

  return {
    isTrail,
    straightLineKm: straightLineKm !== null ? Number(straightLineKm.toFixed(2)) : null,
    isLoop,
    detourRatio: detourRatio !== null ? Number(detourRatio.toFixed(2)) : null,
    flags,
  };
}

function sanitizeControlChars(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

function normalizeSurfaceValue(raw) {
  if (typeof raw !== 'string') return 'unknown';
  const v = raw.trim().toLowerCase();
  return RM107_SURFACE_VALUES.has(v) ? v : 'unknown';
}

function normalizeDifficultyValue(raw) {
  if (typeof raw !== 'string') return 'Unknown';
  const v = raw.trim().toLowerCase();
  if (v === 'moderate') return 'Moderate';
  if (v === 'technical') return 'Technical';
  if (v === 'backcountry') return 'Backcountry';
  return 'Unknown';
}

function isLoopTrack(points) {
  if (!Array.isArray(points) || points.length < 3) return false;
  if (!points.every(isValidLatLng)) return false;
  const totalKm = polylineLengthKm(points);
  if (totalKm < RM107_MIN_LOOP_DISTANCE_KM) return false;
  const gapKm = haversineMeters(points[0], points[points.length - 1]) / 1000;
  return gapKm <= RM107_LOOP_CLOSURE_KM;
}

function computeElevationStats(rawProfile) {
  if (!Array.isArray(rawProfile) || rawProfile.length < 2) return null;
  const clean = rawProfile
    .filter(
      (pt) =>
        pt &&
        typeof pt === 'object' &&
        typeof pt.distanceKm === 'number' &&
        typeof pt.elevationFt === 'number' &&
        Number.isFinite(pt.distanceKm) &&
        Number.isFinite(pt.elevationFt) &&
        pt.distanceKm >= 0,
    )
    .sort((a, b) => a.distanceKm - b.distanceKm);

  if (clean.length < 2) return null;

  let minFt = clean[0].elevationFt;
  let maxFt = clean[0].elevationFt;
  let gainFt = 0;
  let lossFt = 0;
  for (let i = 1; i < clean.length; i += 1) {
    const ele = clean[i].elevationFt;
    if (ele < minFt) minFt = ele;
    if (ele > maxFt) maxFt = ele;
    const delta = ele - clean[i - 1].elevationFt;
    if (delta >= 3) gainFt += delta;
    else if (delta <= -3) lossFt += Math.abs(delta);
  }
  const totalDistanceKm = clean[clean.length - 1].distanceKm;
  if (totalDistanceKm <= 0) return null;

  return {
    minFt: Math.round(minFt),
    maxFt: Math.round(maxFt),
    gainFt: Math.round(gainFt),
    lossFt: Math.round(lossFt),
    totalDistanceKm,
  };
}

function hasValidSurfaceBreakdown(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  let positiveCount = 0;
  let sum = 0;
  for (const key of RM107_BREAKDOWN_KEYS) {
    if (!Object.prototype.hasOwnProperty.call(raw, key)) continue;
    const value = raw[key];
    if (value === undefined || value === null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
      return false;
    }
    if (value > 0) {
      positiveCount += 1;
      sum += value;
    }
  }
  return positiveCount > 0 && sum >= 95 && sum <= 105;
}

function hasValidTechnicalSections(raw) {
  if (!Array.isArray(raw) || raw.length === 0) return false;
  return raw.some(
    (entry) =>
      entry &&
      typeof entry === 'object' &&
      typeof entry.label === 'string' &&
      entry.label.trim().length > 0,
  );
}

/**
 * Evaluates RM-107 essential ride-briefing field presence for one route using
 * the exact field definitions in src/lib/rideBriefing.ts. Never guesses
 * unsupported surface, difficulty, one-way/out-and-back direction, or elevation.
 */
function evaluateRm107RouteCoverage(route) {
  const safeRoute = route && typeof route === 'object' ? route : {};
  const hasAlignedRoad =
    safeRoute.cacheAligned === true &&
    Number(safeRoute.decodedPoints ?? 0) >= 2 &&
    Number(safeRoute.cacheDistanceKm ?? 0) > 0 &&
    Number(safeRoute.cacheDurationMinutes ?? 0) > 0;

  const storedDistance = Number(safeRoute.distanceKm ?? 0);
  const storedDuration = Number(safeRoute.durationMinutes ?? 0);
  const hasDistance = (Number.isFinite(storedDistance) && storedDistance > 0) || hasAlignedRoad;
  const hasDuration = (Number.isFinite(storedDuration) && storedDuration > 0) || hasAlignedRoad;

  const surfaceNorm =
    typeof safeRoute.surface === 'string' ? safeRoute.surface.trim().toLowerCase() : '';
  const hasSurface = RM107_SURFACE_VALUES.has(surfaceNorm);

  const difficultyNorm =
    typeof safeRoute.difficulty === 'string' ? safeRoute.difficulty.trim().toLowerCase() : '';
  const hasDifficulty = RM107_DIFFICULTY_VALUES.has(difficultyNorm);

  const elevStats = computeElevationStats(safeRoute.elevationProfile);
  const hasElevationProfile = elevStats !== null;

  const storedElevGain = Number(safeRoute.elevationGainFt ?? 0);
  const hasElevationGain =
    (Number.isFinite(storedElevGain) && storedElevGain > 0) ||
    (elevStats !== null && elevStats.gainFt > 0);

  const storedPeakElev = Number(safeRoute.peakElevationFt ?? 0);
  const hasPeakElevation =
    (Number.isFinite(storedPeakElev) && storedPeakElev > 0) ||
    (elevStats !== null && elevStats.maxFt > 0);

  const activePoints =
    safeRoute.cacheAligned === true &&
    Array.isArray(safeRoute.decodedGeometry) &&
    safeRoute.decodedGeometry.length >= 2
      ? safeRoute.decodedGeometry
      : Array.isArray(safeRoute.effectiveWaypoints) && safeRoute.effectiveWaypoints.length > 0
        ? safeRoute.effectiveWaypoints
        : Array.isArray(safeRoute.waypoints)
          ? safeRoute.waypoints
          : [];
  const hasDirection =
    (typeof safeRoute.direction === 'string' && RM107_DIRECTION_VALUES.has(safeRoute.direction)) ||
    isLoopTrack(activePoints);

  const hasBreakdown = hasValidSurfaceBreakdown(safeRoute.surfaceBreakdown);
  const hasTechSections = hasValidTechnicalSections(safeRoute.technicalSections);

  const fields = {
    distance: hasDistance,
    duration: hasDuration,
    surface: hasSurface,
    difficulty: hasDifficulty,
    elevationGain: hasElevationGain,
    peakElevation: hasPeakElevation,
    elevationProfile: hasElevationProfile,
    direction: hasDirection,
    surfaceBreakdown: hasBreakdown,
    technicalSections: hasTechSections,
  };

  const totalCount = RM107_COVERAGE_FIELDS.length;
  const presentCount = RM107_COVERAGE_FIELDS.filter((f) => fields[f.key]).length;
  const rawPercent = (presentCount / totalCount) * 100;

  return {
    fields,
    presentCount,
    totalCount,
    percent: Number(rawPercent.toFixed(1)),
    meetsTarget: rawPercent >= RM107_COVERAGE_TARGET_PERCENT,
    targetPercent: RM107_COVERAGE_TARGET_PERCENT,
  };
}

/**
 * Aggregates RM-107 per-field and per-route coverage against the 95% target.
 */
function computeRm107CoverageSummary(routes, options = {}) {
  const list = Array.isArray(routes) ? routes : [];
  const { baselineIds = null, includeCohorts = true } = options;
  const fieldCounts = Object.fromEntries(RM107_COVERAGE_FIELDS.map((f) => [f.key, 0]));
  let routesMeetingTargetCount = 0;
  let totalFieldsPresent = 0;

  for (const route of list) {
    const evalResult = evaluateRm107RouteCoverage(route);
    totalFieldsPresent += evalResult.presentCount;
    if (evalResult.meetsTarget) routesMeetingTargetCount += 1;
    for (const field of RM107_COVERAGE_FIELDS) {
      if (evalResult.fields[field.key]) {
        fieldCounts[field.key] += 1;
      }
    }
  }

  const totalRoutes = list.length;
  const fields = {};
  const fieldsBelowTarget = [];
  let fieldsMeetingTargetCount = 0;

  for (const field of RM107_COVERAGE_FIELDS) {
    const presentCount = fieldCounts[field.key];
    const rawPercent = totalRoutes > 0 ? (presentCount / totalRoutes) * 100 : 0;
    const meetsTarget = totalRoutes > 0 && rawPercent >= RM107_COVERAGE_TARGET_PERCENT;
    if (meetsTarget) fieldsMeetingTargetCount += 1;
    else fieldsBelowTarget.push(field.key);
    fields[field.key] = {
      key: field.key,
      label: field.label,
      presentCount,
      missingCount: totalRoutes - presentCount,
      totalRoutes,
      percent: Number(rawPercent.toFixed(1)),
      meetsTarget,
      targetPercent: RM107_COVERAGE_TARGET_PERCENT,
    };
  }

  const summary = {
    sourceContract: RM107_SOURCE_CONTRACT,
    targetPercent: RM107_COVERAGE_TARGET_PERCENT,
    totalRoutes,
    fields,
    fieldsMeetingTargetCount,
    fieldsBelowTarget,
    allFieldsMeetTarget: totalRoutes > 0 && fieldsBelowTarget.length === 0,
    routesMeetingTargetCount,
    routesMeetingTargetPercent:
      totalRoutes > 0 ? Number(((routesMeetingTargetCount / totalRoutes) * 100).toFixed(1)) : 0,
    averageFieldsPresent:
      totalRoutes > 0 ? Number((totalFieldsPresent / totalRoutes).toFixed(2)) : 0,
    averageRouteCoveragePercent:
      totalRoutes > 0
        ? Number(((totalFieldsPresent / (totalRoutes * RM107_COVERAGE_FIELDS.length)) * 100).toFixed(1))
        : 0,
  };

  if (includeCohorts && baselineIds instanceof Set) {
    const baselineRoutes = list.filter((r) => baselineIds.has(r?.id));
    const additionRoutes = list.filter((r) => !baselineIds.has(r?.id));
    summary.byCohort = {
      baseline: computeRm107CoverageSummary(baselineRoutes, { includeCohorts: false }),
      additions: computeRm107CoverageSummary(additionRoutes, { includeCohorts: false }),
    };
  }

  return summary;
}

/**
 * Derives a strictly allowlisted safe public live route index for local
 * deduplication and candidate validation from public GET catalog rows.
 * Excludes owner/author IDs, raw descriptions, notes, URLs, polylines, and blobs.
 */
function buildSafePublicLiveIndex(routes, options = {}) {
  const {
    baselineIds = null,
    generatedAt = new Date().toISOString(),
    complete = true,
  } = options;
  const input = Array.isArray(routes) ? routes : [];
  const entries = [];
  const seenIds = new Set();
  const duplicateIdSet = new Set();
  let skippedInvalidCount = 0;

  for (const r of input) {
    const id = typeof r?.id === 'string' ? r.id.trim() : '';
    const title = sanitizeControlChars(r?.title);
    if (!id || !title) {
      skippedInvalidCount += 1;
      continue;
    }

    if (seenIds.has(id)) duplicateIdSet.add(id);
    else seenIds.add(id);

    const stateRaw = typeof r?.state === 'string' ? sanitizeControlChars(r.state).toUpperCase() : '';
    const state = stateRaw || null;
    const start = isValidLatLng(r?.start)
      ? { lat: Number(r.start.lat), lng: Number(r.start.lng) }
      : null;
    const end = isValidLatLng(r?.end)
      ? { lat: Number(r.end.lat), lng: Number(r.end.lng) }
      : null;
    const waypointCount = Array.isArray(r?.effectiveWaypoints)
      ? r.effectiveWaypoints.length
      : Number.isInteger(r?.waypointCount) && r.waypointCount >= 0
        ? r.waypointCount
        : 0;
    const distanceNum = Number(r?.distanceKm ?? 0);
    const durationNum = Number(r?.durationMinutes);
    const photoNum = Number(r?.photoCount ?? 0);
    const tags = Array.isArray(r?.tags)
      ? [...new Set(
          r.tags
            .filter((t) => typeof t === 'string')
            .map((t) => sanitizeControlChars(t).toLowerCase().slice(0, 32))
            .filter(Boolean),
        )].sort()
      : [];

    entries.push({
      id,
      title,
      state,
      start,
      end,
      waypointCount,
      surface: normalizeSurfaceValue(r?.surface),
      difficulty: normalizeDifficultyValue(r?.difficulty),
      distanceKm: Number.isFinite(distanceNum) && distanceNum > 0 ? Number(distanceNum.toFixed(2)) : 0,
      durationMinutes: Number.isFinite(durationNum) && durationNum > 0 ? Math.round(durationNum) : null,
      hasStageRow: Boolean(r?.hasStageRow),
      stageAligned: Boolean(r?.stageAligned),
      hasCache: Boolean(r?.hasCache),
      cacheAligned: Boolean(r?.cacheAligned),
      photoCount: Number.isFinite(photoNum) && photoNum >= 0 ? Math.floor(photoNum) : 0,
      hasRiderSource:
        typeof r?.hasRiderSource === 'boolean' ? r.hasRiderSource : hasRiderSource(r?.sources),
      trailVerified: r?.trailVerified === true,
      isBaseline: baselineIds instanceof Set ? baselineIds.has(id) : Boolean(r?.isBaseline),
      tags,
    });
  }

  entries.sort((a, b) => a.id.localeCompare(b.id) || a.title.localeCompare(b.title));
  const duplicateIds = [...duplicateIdSet].sort();

  return {
    schemaVersion: 1,
    source: 'public_get_routes',
    complete: Boolean(complete) && duplicateIds.length === 0 && skippedInvalidCount === 0,
    generatedAt,
    routeCount: entries.length,
    uniqueIdCount: seenIds.size,
    duplicateIdCount: duplicateIds.length,
    duplicateIds,
    skippedInvalidCount,
    routes: entries,
  };
}

async function loadLiveCatalog(offline) {
  const baseUrl = process.env.VITE_SUPABASE_URL;
  const anonKey = process.env.VITE_SUPABASE_ANON_KEY;
  if (offline || !baseUrl || !anonKey) {
    return {
      mode: 'offline',
      reason: offline ? 'offline_flag' : 'missing_public_env',
      complete: false,
      routes: [],
      tableChecks: null,
    };
  }

  const config = validatePublicSupabaseConfig(baseUrl, anonKey);

  // Strictly public read-only columns; never fetches created_by, users/profiles,
  // uploaded_by, photo_blob, bookmarks, reports, comments, or private notes.
  // Composite order specs guarantee deterministic PostgREST pagination across pages.
  const [routesRes, stagesRes, tagsRes, photosRes, cachesRes] = await Promise.all([
    fetchSupabaseTable(config, 'routes', 'id,title,description,start_point,end_point,distance,duration', 'id.asc'),
    fetchSupabaseTable(config, 'route_stages', 'route_id,details', 'route_id.asc'),
    fetchSupabaseTable(config, 'route_tags', 'route_id,tag', 'route_id.asc,tag.asc'),
    fetchSupabaseTable(config, 'route_photos', 'id,route_id,photo_url,order', 'route_id.asc,order.asc.nullslast,id.asc'),
    fetchSupabaseTable(config, 'route_road_cache', 'route_id,waypoints,polyline,distance_km,duration_minutes', 'route_id.asc'),
  ]);
  const routes = routesRes.rows;
  const stages = stagesRes.rows;
  const tags = tagsRes.rows;
  const photos = photosRes.rows;
  const caches = cachesRes.rows;

  const tableChecks = {
    routes: { fetched: routes.length, reportedTotal: routesRes.total, duplicateKeys: countDuplicateKeys(routes, (r) => r.id) },
    route_stages: { fetched: stages.length, reportedTotal: stagesRes.total, duplicateKeys: countDuplicateKeys(stages, (r) => r.route_id) },
    route_tags: { fetched: tags.length, reportedTotal: tagsRes.total, duplicateKeys: countDuplicateKeys(tags, (r) => `${r.route_id}\u0000${r.tag}`) },
    route_photos: { fetched: photos.length, reportedTotal: photosRes.total, duplicateKeys: countDuplicateKeys(photos, (r) => r.id) },
    route_road_cache: { fetched: caches.length, reportedTotal: cachesRes.total, duplicateKeys: countDuplicateKeys(caches, (r) => r.route_id) },
  };
  const paginationIntegrityOk = Object.values(tableChecks).every(
    (t) => t.duplicateKeys === 0 && (t.reportedTotal === null || t.fetched >= t.reportedTotal),
  );

  const stageById = new Map(stages.map((r) => [r.route_id, r.details ?? {}]));
  const cacheById = new Map(caches.map((r) => [r.route_id, r]));
  const tagsById = new Map();
  for (const t of tags) {
    const arr = tagsById.get(t.route_id) ?? [];
    arr.push(t.tag);
    tagsById.set(t.route_id, arr);
  }
  const photosById = new Map();
  for (const p of photos) {
    const arr = photosById.get(p.route_id) ?? [];
    arr.push(p);
    photosById.set(p.route_id, arr);
  }

  const normalized = routes.map((r) => {
    const hasStageRow = stageById.has(r.id);
    const details = stageById.get(r.id) ?? {};
    const cache = cacheById.get(r.id) ?? null;
    const start = parseGeoPoint(r.start_point);
    const end = parseGeoPoint(r.end_point);
    const stageWaypoints = Array.isArray(details.waypoints) ? details.waypoints : [];
    const eff = computeEffectiveWaypoints(details, start, end);
    const routePhotos = (photosById.get(r.id) ?? []).slice().sort((a, b) => Number(a.order ?? 0) - Number(b.order ?? 0));
    const routeTags = tagsById.get(r.id) ?? [];
    const state = typeof details.state === 'string' ? details.state.toUpperCase() : null;

    const decoded = cache?.polyline ? decodePolyline5(cache.polyline) : [];
    const decodedKm = decoded.length >= 2 ? polylineLengthKm(decoded) : 0;
    const rawElevGain = Number(details.elevationGainFt);
    const rawPeakElev = Number(details.peakElevationFt);

    const item = {
      id: r.id,
      title: r.title,
      state,
      highway: typeof details.highway === 'string' ? details.highway : null,
      surface: details.surface ?? null,
      difficulty: details.difficulty ?? null,
      elevationGainFt: Number.isFinite(rawElevGain) && rawElevGain > 0 ? rawElevGain : 0,
      peakElevationFt: Number.isFinite(rawPeakElev) && rawPeakElev > 0 ? rawPeakElev : 0,
      elevationProfile: Array.isArray(details.elevationProfile) ? details.elevationProfile : null,
      surfaceBreakdown:
        details.surfaceBreakdown &&
        typeof details.surfaceBreakdown === 'object' &&
        !Array.isArray(details.surfaceBreakdown)
          ? details.surfaceBreakdown
          : null,
      direction: typeof details.direction === 'string' ? details.direction : null,
      technicalSections: Array.isArray(details.technicalSections) ? details.technicalSections : null,
      trailVerified: details.trailVerified === true,
      hasStageRow,
      stageAligned: eff.stageAligned,
      waypointSource: eff.source,
      start,
      end,
      waypoints: stageWaypoints,
      effectiveWaypoints: eff.waypoints,
      distanceKm: Number(r.distance ?? 0),
      duration: r.duration ?? null,
      durationMinutes: parseDurationMinutes(r.duration),
      sources: Array.isArray(details.sources) ? details.sources : [],
      tags: routeTags,
      photoCount: routePhotos.length,
      photoUrls: routePhotos.map((p) => p.photo_url).filter(Boolean),
      hasCache: Boolean(cache?.polyline),
      cacheDistanceKm: cache ? Number(cache.distance_km ?? 0) : null,
      cacheDurationMinutes: cache ? Number(cache.duration_minutes ?? 0) : null,
      cacheAligned: cache ? waypointsMatchExact(cache.waypoints, eff.waypoints) : false,
      cacheAlignedStageOnly: cache ? waypointsMatchExact(cache.waypoints, stageWaypoints) : false,
      decodedPoints: decoded.length,
      decodedKm: Number(decodedKm.toFixed(2)),
      // Retained strictly in memory for RM-107 loop evaluation; never emitted in output JSON.
      decodedGeometry: decoded,
    };
    item.geometry = analyzeRouteGeometry(item);
    return item;
  });

  return {
    mode: 'live_public_anon',
    reason: null,
    complete: paginationIntegrityOk,
    routes: normalized,
    tableChecks,
  };
}

function findDuplicateGroups(items) {
  const idMap = new Map();
  const titleMap = new Map();
  for (const item of items) {
    if (typeof item?.id === 'string' && item.id.trim()) {
      const idKey = item.id.trim();
      const idArr = idMap.get(idKey) ?? [];
      idArr.push({ id: idKey, title: item.title, state: item.state ?? null, source: item.source ?? null });
      idMap.set(idKey, idArr);
    }
    const key = normTitle(item.title);
    const arr = titleMap.get(key) ?? [];
    arr.push({ id: item.id ?? null, title: item.title, state: item.state ?? null, source: item.source ?? null });
    titleMap.set(key, arr);
  }
  const idDupes = [...idMap.entries()]
    .filter(([, arr]) => arr.length > 1)
    .map(([id, arr]) => ({ id, matches: arr }));
  const titleDupes = [...titleMap.entries()]
    .filter(([, arr]) => arr.length > 1)
    .map(([key, arr]) => ({ normalizedTitle: key, matches: arr }));

  const endpointDupes = [];
  for (let i = 0; i < items.length; i += 1) {
    for (let j = i + 1; j < items.length; j += 1) {
      if (isEndpointDup(items[i].start, items[i].end, items[j].start, items[j].end)) {
        endpointDupes.push({
          a: { id: items[i].id ?? null, title: items[i].title, source: items[i].source ?? null },
          b: { id: items[j].id ?? null, title: items[j].title, source: items[j].source ?? null },
        });
      }
    }
  }
  return { idDupes, titleDupes, endpointDupes };
}

function reconcileEntriesAgainstCatalog(entries, catalog) {
  const byTitle = new Map();
  for (const row of catalog) {
    const key = normTitle(row.title);
    const arr = byTitle.get(key) ?? [];
    arr.push(row);
    byTitle.set(key, arr);
  }

  const matchedByTitle = [];
  const matchedByEndpointOnly = [];
  const missing = [];
  const matchedCatalogIds = new Set();
  const byFile = {};

  for (const entry of entries) {
    const bucket =
      byFile[entry.source] ??
      (byFile[entry.source] = { total: 0, matchedByTitle: 0, matchedByEndpointOnly: 0, missing: 0 });
    bucket.total += 1;

    const titleHits = byTitle.get(normTitle(entry.title)) ?? [];
    if (titleHits.length > 0) {
      const hit = titleHits[0];
      matchedCatalogIds.add(hit.id);
      bucket.matchedByTitle += 1;
      matchedByTitle.push({
        source: entry.source,
        title: entry.title,
        sqlState: entry.state ?? null,
        liveId: hit.id,
        liveTitle: hit.title,
        liveState: hit.state ?? 'UNSET',
        ...(titleHits.length > 1
          ? { allLiveIds: [...new Set(titleHits.map((h) => h.id).filter(Boolean))] }
          : {}),
      });
      continue;
    }

    const endpointHit = catalog.find((row) =>
      isEndpointDup(entry.start, entry.end, row.start, row.end),
    );
    if (endpointHit) {
      matchedCatalogIds.add(endpointHit.id);
      bucket.matchedByEndpointOnly += 1;
      matchedByEndpointOnly.push({
        source: entry.source,
        title: entry.title,
        sqlState: entry.state ?? null,
        liveId: endpointHit.id,
        liveTitle: endpointHit.title,
        liveState: endpointHit.state ?? 'UNSET',
      });
      continue;
    }

    bucket.missing += 1;
    missing.push({
      source: entry.source,
      title: entry.title,
      sqlState: entry.state ?? null,
      distanceKm: entry.distanceKm ?? null,
      hasRiderSource: entry.hasRiderSource ?? null,
    });
  }

  return {
    totalEntries: entries.length,
    matchedByTitleCount: matchedByTitle.length,
    matchedByEndpointOnlyCount: matchedByEndpointOnly.length,
    missingCount: missing.length,
    matchedCatalogIds,
    byFile,
    matchedByTitle,
    matchedByEndpointOnly,
    missing,
  };
}

function loadLocalBatchArtifacts() {
  const specs = [
    { name: 'package_01.sql', path: '/tmp/package_01.sql' },
    { name: 'package_02.sql', path: '/tmp/package_02.sql' },
    { name: 'nextverified.sql', path: '/tmp/nextverified.sql' },
    { name: 'intl175_01.sql', path: '/tmp/intl175_01.sql' },
    { name: 'intl175_02.sql', path: '/tmp/intl175_02.sql' },
    { name: 'intl175_03.sql', path: '/tmp/intl175_03.sql' },
    { name: 'remainingIntl.sql', path: '/tmp/remainingIntl.sql' },
  ];
  const entries = [];
  const fileCounts = {};
  const countsByState = {};
  for (const spec of specs) {
    const rows = extractSqlPayload(spec.path);
    fileCounts[spec.name] = existsSync(spec.path) ? rows.length : null;
    for (const r of rows) {
      const state = (r.state ?? r.details?.state ?? null)?.toUpperCase() ?? null;
      const stKey = state || 'UNSET';
      countsByState[stKey] = (countsByState[stKey] ?? 0) + 1;
      entries.push({
        source: spec.name,
        title: r.title,
        state,
        surface: r.details?.surface ?? null,
        difficulty: r.details?.difficulty ?? null,
        start: r.start ?? null,
        end: r.end ?? null,
        distanceKm: Number(r.distanceKm ?? 0),
        durationMinutes: Number(r.durationMinutes ?? 0),
        photoCount: Array.isArray(r.photos) ? r.photos.length : 0,
        sources: r.details?.sources ?? [],
        hasRiderSource: hasRiderSource(r.details?.sources ?? []),
        hasCache: Boolean(r.roadCache?.polyline),
        cacheDistanceKm: r.roadCache ? Number(r.roadCache.distanceKm ?? 0) : null,
      });
    }
  }
  return { fileCounts, countsByState, entries };
}

function countByKey(items, keyFn) {
  const out = {};
  for (const item of items) {
    const k = keyFn(item);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

function summarizeWatchRoute(r) {
  return {
    id: r.id,
    title: r.title,
    state: r.state || 'UNSET',
    highway: r.highway,
    surface: r.surface,
    difficulty: r.difficulty,
    tags: r.tags,
    trailVerified: r.trailVerified,
    hasStageRow: r.hasStageRow,
    stageAligned: r.stageAligned,
    waypointSource: r.waypointSource,
    waypointCount: r.effectiveWaypoints.length,
    waypoints: r.effectiveWaypoints,
    distanceKm: r.distanceKm,
    cacheDistanceKm: r.cacheDistanceKm,
    decodedKm: r.decodedKm,
    decodedPoints: r.decodedPoints,
    straightLineKm: r.geometry.straightLineKm,
    detourRatio: r.geometry.detourRatio,
    duration: r.duration,
    durationMinutes: r.durationMinutes,
    cacheDurationMinutes: r.cacheDurationMinutes,
    hasCache: r.hasCache,
    cacheAligned: r.cacheAligned,
    photoCount: r.photoCount,
    sourceCount: r.sources.length,
    hasRiderSource: hasRiderSource(r.sources),
    flags: r.geometry.flags,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rm151 = args.noBaseline || !args.baselinePath ? [] : loadRm151Csv(args.baselinePath);
  const rm151Ids = new Set(rm151.map((r) => r.id));
  const localBatches = loadLocalBatchArtifacts();
  const sweep329 = loadEnumeratedReport(['/tmp/qa_final_report.json', '/tmp/qa_final_state.json']);
  const sweep214 = loadEnumeratedReport(['/tmp/qa_routes_report.json']);
  const sqlVsRm151 = reconcileEntriesAgainstCatalog(localBatches.entries, rm151);
  const live = await loadLiveCatalog(args.offline);
  const generatedAt = new Date().toISOString();

  if (args.liveIndexOut && live.routes.length === 0) {
    throw new Error('Cannot write --live-index-out without live public catalog data.');
  }

  const liveIndex =
    live.routes.length > 0
      ? buildSafePublicLiveIndex(live.routes, {
          baselineIds: rm151Ids,
          generatedAt,
          complete: live.complete,
        })
      : null;

  const report = {
    generatedAt,
    mode: live.mode,
    offlineReason: live.reason,
    localBaseline: {
      rm151Count: rm151.length,
      rm151Duplicates: findDuplicateGroups(rm151),
      qaRoutes214Count: sweep214.enumerated.length,
      qaFinal329Count: sweep329.enumerated.length,
      sqlBatchCounts: localBatches.fileCounts,
      sqlBatchByState: localBatches.countsByState,
      sqlBatchTotal: localBatches.entries.length,
      sqlBatchDuplicates: findDuplicateGroups(localBatches.entries),
      sqlVsRm151Overlap: {
        matchedByTitleCount: sqlVsRm151.matchedByTitleCount,
        matchedByEndpointOnlyCount: sqlVsRm151.matchedByEndpointOnlyCount,
        matchedByTitle: sqlVsRm151.matchedByTitle,
        matchedByEndpointOnly: sqlVsRm151.matchedByEndpointOnly,
      },
    },
    targets: {
      rm001: RM001_TARGETS,
      rm002: RM002_TARGETS,
      expectedTasksMd: EXPECTED_TASKS_MD,
    },
    liveIndex,
    liveSummary: null,
  };

  if (live.routes.length > 0) {
    const liveIds = new Set(live.routes.map((r) => r.id));
    const liveById = new Map(live.routes.map((r) => [r.id, r]));

    const byState = {};
    const baselineByState = {};
    const additionsByState = {};
    const missingCache = [];
    const staleCache = [];
    const staleCacheVsStageOnly = [];
    const missingStageRoutes = [];
    const stageUnalignedRoutes = [];
    const distanceMismatches = [];
    const photoGaps = [];
    const missingRiderSrc = [];
    const badPhotoAudit = [];
    const accessRejectionsCheck = [];
    const surfaceChecks = [];
    const geometryFlagCounts = {};
    const geometryFlagged = [];

    for (const r of live.routes) {
      const code = r.state || 'UNSET';
      const isBaseline = rm151Ids.has(r.id);
      byState[code] = (byState[code] ?? 0) + 1;
      if (isBaseline) baselineByState[code] = (baselineByState[code] ?? 0) + 1;
      else additionsByState[code] = (additionsByState[code] ?? 0) + 1;

      if (!r.hasStageRow) {
        missingStageRoutes.push({ id: r.id, title: r.title, state: code, isBaseline });
      } else if (!r.stageAligned) {
        stageUnalignedRoutes.push({ id: r.id, title: r.title, state: code, isBaseline, stageWaypointCount: r.waypoints.length });
      }

      if (!r.hasCache) missingCache.push({ id: r.id, title: r.title, state: code });
      else {
        if (!r.cacheAligned) {
          staleCache.push({ id: r.id, title: r.title, state: code, hasStageRow: r.hasStageRow, waypointSource: r.waypointSource });
        }
        if (!r.cacheAlignedStageOnly) {
          staleCacheVsStageOnly.push({ id: r.id, title: r.title, state: code, hasStageRow: r.hasStageRow });
        }
      }

      if (r.hasCache && r.distanceKm > 0 && r.cacheDistanceKm > 0) {
        const ratio = Math.abs(r.cacheDistanceKm - r.distanceKm) / r.distanceKm;
        if (ratio > DISTANCE_MISMATCH_RATIO) {
          distanceMismatches.push({
            id: r.id,
            title: r.title,
            state: code,
            routeDistanceKm: r.distanceKm,
            cacheDistanceKm: r.cacheDistanceKm,
            decodedKm: r.decodedKm,
            ratio: Number(ratio.toFixed(3)),
          });
        }
      }

      const minPhotos = Object.prototype.hasOwnProperty.call(RM002_TARGETS, code) ? 1 : 2;
      if (r.photoCount < minPhotos && !isBaseline) {
        photoGaps.push({ id: r.id, title: r.title, state: code, photoCount: r.photoCount, required: minPhotos });
      }

      if (!isBaseline && !hasRiderSource(r.sources)) {
        missingRiderSrc.push({ id: r.id, title: r.title, state: code, sourceCount: r.sources.length });
      }

      for (const url of r.photoUrls) {
        for (const pat of BAD_PHOTO_PATTERNS) {
          if (pat.re.test(url)) {
            badPhotoAudit.push({ id: r.id, title: r.title, state: code, issue: pat.label });
          }
        }
      }

      for (const pat of BANNED_ACCESS_PATTERNS) {
        if (pat.re.test(r.title)) {
          accessRejectionsCheck.push({ id: r.id, title: r.title, state: code, issue: pat.label });
        }
      }

      if (/three forks|fr\s*249/i.test(r.title)) {
        const isDirtOrMixed = r.surface !== 'paved' || r.tags.includes('dirt');
        surfaceChecks.push({
          id: r.id,
          title: r.title,
          state: code,
          surface: r.surface,
          tags: r.tags,
          issue: isDirtOrMixed ? 'fr249_fully_paved_check_metadata' : 'ok_paved',
        });
      }

      if (r.geometry.flags.length > 0) {
        for (const f of r.geometry.flags) {
          const key = f.split(':')[0];
          geometryFlagCounts[key] = (geometryFlagCounts[key] ?? 0) + 1;
        }
        geometryFlagged.push({
          id: r.id,
          title: r.title,
          state: code,
          surface: r.surface,
          difficulty: r.difficulty,
          isTrail: r.geometry.isTrail,
          trailVerified: r.trailVerified,
          hasStageRow: r.hasStageRow,
          distanceKm: r.distanceKm,
          cacheDistanceKm: r.cacheDistanceKm,
          decodedKm: r.decodedKm,
          decodedPoints: r.decodedPoints,
          detourRatio: r.geometry.detourRatio,
          flags: r.geometry.flags,
        });
      }
    }

    const sqlVsLive = reconcileEntriesAgainstCatalog(localBatches.entries, live.routes);
    const remainingIntlEntries = localBatches.entries.filter((e) => e.source === 'remainingIntl.sql');
    const remIntlVsLive = reconcileEntriesAgainstCatalog(remainingIntlEntries, live.routes);

    const liveAdditionsNotInLocalSql = live.routes
      .filter((r) => !rm151Ids.has(r.id) && !sqlVsLive.matchedCatalogIds.has(r.id))
      .map((r) => ({
        id: r.id,
        title: r.title,
        state: r.state || 'UNSET',
        hasRiderSource: hasRiderSource(r.sources),
      }));

    const sweep329Ids = new Set(sweep329.enumerated.map((x) => x.id));
    const addedSince329 =
      sweep329.enumerated.length > 0
        ? live.routes
            .filter((r) => !sweep329Ids.has(r.id))
            .map((r) => ({ id: r.id, title: r.title, state: r.state || 'UNSET', isBaseline: rm151Ids.has(r.id) }))
        : [];
    const missingFromLiveSince329 = sweep329.enumerated
      .filter((x) => !liveIds.has(x.id))
      .map((x) => ({ id: x.id, title: x.title }));

    const sweep214StillLiveCount = sweep214.enumerated.filter((x) => liveIds.has(x.id)).length;
    const missingRm151FromLive = rm151
      .filter((r) => !liveIds.has(r.id))
      .map((r) => ({ id: r.id, title: r.title }));

    const intlShortfalls = {};
    let totalIntlRemaining = 0;
    for (const [cc, target] of Object.entries(RM002_TARGETS)) {
      const count = byState[cc] ?? 0;
      const additions = additionsByState[cc] ?? 0;
      const baseline = baselineByState[cc] ?? 0;
      const remaining = Math.max(0, target - count);
      totalIntlRemaining += remaining;
      const localSqlCount = localBatches.countsByState[cc] ?? 0;
      const matchedFromLocalSql =
        sqlVsLive.matchedByTitle.filter((x) => x.sqlState === cc).length +
        sqlVsLive.matchedByEndpointOnly.filter((x) => x.sqlState === cc).length;
      const missingFromLocalSql = sqlVsLive.missing.filter((x) => x.sqlState === cc).length;
      const extraInLiveNotInLocalSql = liveAdditionsNotInLocalSql.filter((x) => x.state === cc).length;
      const tasksMdExpected = EXPECTED_TASKS_MD.RM002[cc] ?? null;
      intlShortfalls[cc] = {
        current: count,
        additions,
        baseline,
        target,
        remaining,
        localSqlCount,
        matchedFromLocalSql,
        missingFromLocalSql,
        extraInLiveNotInLocalSql,
        tasksMdExpected,
        deltaVsTasksMd: tasksMdExpected !== null ? count - tasksMdExpected : null,
      };
    }

    const azAdded = additionsByState.AZ ?? 0;
    const westAdded = WEST_STATES.reduce((sum, st) => sum + (additionsByState[st] ?? 0), 0);
    const westWithBaselineState = WEST_STATES.reduce((sum, st) => sum + (byState[st] ?? 0), 0);
    const intlTotal = Object.keys(RM002_TARGETS).reduce((sum, cc) => sum + (byState[cc] ?? 0), 0);
    const baselinePresent = live.routes.filter((r) => rm151Ids.has(r.id)).length;
    const baselineUnset = live.routes.filter((r) => rm151Ids.has(r.id) && !r.state);
    const baselineWithState = live.routes.filter((r) => rm151Ids.has(r.id) && r.state);

    const fr300Check = live.routes
      .filter((r) => isFr300Route(r))
      .map((r) => {
        const maxKm = Math.max(r.decodedKm, r.cacheDistanceKm ?? 0, r.distanceKm);
        const status =
          maxKm > FR300_MAX_PLAUSIBLE_KM
            ? 'inflated_detour_likely'
            : maxKm >= 45
              ? 'plausible_fr300_range'
              : 'needs_review';
        return { ...summarizeWatchRoute(r), status };
      });

    const watchRoutes = live.routes
      .filter((r) => WATCH_ROUTE_RE.test(r.title))
      .map(summarizeWatchRoute);

    // Ensure baseline routes with state set are explicitly listed for auditability
    const baselineTaggedRoutes = baselineWithState.map((r) => ({
      id: r.id,
      title: r.title,
      state: r.state,
      hasStageRow: r.hasStageRow,
      inSweep329: sweep329Ids.has(r.id),
    }));

    // Verify any sweep329 IDs that match live routes with missing stage rows
    const sweep329LiveSampleMissing = missingFromLiveSince329.slice(0, 50);

    const rm107Coverage = computeRm107CoverageSummary(live.routes, {
      baselineIds: rm151Ids.size > 0 ? rm151Ids : null,
    });

    report.liveSummary = {
      tableChecks: live.tableChecks,
      liveIndexSummary: liveIndex
        ? {
            schemaVersion: liveIndex.schemaVersion,
            source: liveIndex.source,
            complete: liveIndex.complete,
            routeCount: liveIndex.routeCount,
            uniqueIdCount: liveIndex.uniqueIdCount,
            duplicateIdCount: liveIndex.duplicateIdCount,
            skippedInvalidCount: liveIndex.skippedInvalidCount,
          }
        : null,
      totalRoutes: live.routes.length,
      baselinePresent,
      missingRm151FromLive,
      netAdditions: live.routes.length - baselinePresent,
      byState,
      baselineByState,
      additionsByState,
      domesticCountDiagnosis: {
        rm151Total: rm151.length,
        baselinePresent,
        baselineWithStateCount: baselineWithState.length,
        baselineWithStateByState: baselineByState,
        baselineUnsetCount: baselineUnset.length,
        baselineTaggedRoutes,
        domesticAdditionsTotal: azAdded + westAdded,
        intlTotal,
        arithmeticCheck: `${baselinePresent} (baseline) + ${azAdded} (AZ add) + ${westAdded} (West add) + ${intlTotal} (INTL) = ${baselinePresent + azAdded + westAdded + intlTotal}`,
        rm001LiveAdditions: { AZ: azAdded, WEST_COMBINED: westAdded },
        rm001LiveAllWithStateTag: { AZ: byState.AZ ?? 0, WEST_COMBINED: westWithBaselineState },
        expectedFromTasksMd: EXPECTED_TASKS_MD.RM001,
        deltaAdditionsVsTasksMd: {
          AZ: azAdded - EXPECTED_TASKS_MD.RM001.AZ_ADDITIONS,
          WEST_COMBINED: westAdded - EXPECTED_TASKS_MD.RM001.WEST_COMBINED_ADDITIONS,
          TOTAL: azAdded + westAdded - (EXPECTED_TASKS_MD.RM001.AZ_ADDITIONS + EXPECTED_TASKS_MD.RM001.WEST_COMBINED_ADDITIONS),
        },
        deltaAllWithStateVsTasksMd: {
          AZ: (byState.AZ ?? 0) - EXPECTED_TASKS_MD.RM001.AZ_ADDITIONS,
          WEST_COMBINED: westWithBaselineState - EXPECTED_TASKS_MD.RM001.WEST_COMBINED_ADDITIONS,
        },
      },
      rm001Progress: {
        azAdditions: { current: azAdded, target: RM001_TARGETS.AZ_ADDITIONS, remaining: Math.max(0, RM001_TARGETS.AZ_ADDITIONS - azAdded) },
        westAdditions: { current: westAdded, target: RM001_TARGETS.WEST_COMBINED_ADDITIONS, remaining: Math.max(0, RM001_TARGETS.WEST_COMBINED_ADDITIONS - westAdded) },
      },
      rm002Progress: intlShortfalls,
      rm002TotalRemaining: totalIntlRemaining,
      ledgerReconciliation: {
        sweep214: {
          sourcePath: sweep214.sourcePath,
          enumeratedCount: sweep214.enumerated.length,
          stillLiveCount: sweep214StillLiveCount,
        },
        sweep329: {
          sourcePath: sweep329.sourcePath,
          enumeratedCount: sweep329.enumerated.length,
          stillLiveCount: sweep329.enumerated.length - missingFromLiveSince329.length,
          missingFromLiveCount: missingFromLiveSince329.length,
          missingFromLive: sweep329LiveSampleMissing,
          addedSince329Count: addedSince329.length,
          addedSince329ByState: countByKey(addedSince329, (x) => x.state),
          addedSince329,
        },
        localSqlVsLive: {
          totalSqlEntries: sqlVsLive.totalEntries,
          matchedByTitleCount: sqlVsLive.matchedByTitleCount,
          matchedByEndpointOnlyCount: sqlVsLive.matchedByEndpointOnlyCount,
          missingFromLiveCount: sqlVsLive.missingCount,
          byFile: sqlVsLive.byFile,
          matchedByEndpointOnly: sqlVsLive.matchedByEndpointOnly,
          missingFromLive: sqlVsLive.missing,
        },
        remainingIntlReconciliation: {
          sqlTotal: remIntlVsLive.totalEntries,
          matchedByTitleCount: remIntlVsLive.matchedByTitleCount,
          matchedByEndpointOnlyCount: remIntlVsLive.matchedByEndpointOnlyCount,
          missingFromLiveCount: remIntlVsLive.missingCount,
          missingFromLive: remIntlVsLive.missing,
        },
        liveAdditionsNotInLocalSql: {
          count: liveAdditionsNotInLocalSql.length,
          byState: countByKey(liveAdditionsNotInLocalSql, (x) => x.state),
          routes: liveAdditionsNotInLocalSql,
        },
      },
      duplicates: findDuplicateGroups(live.routes),
      missingCacheCount: missingCache.length,
      staleCacheCount: staleCache.length,
      staleCacheVsStageOnlyCount: staleCacheVsStageOnly.length,
      missingStageRowCount: missingStageRoutes.length,
      stageUnalignedCount: stageUnalignedRoutes.length,
      distanceMismatchCount: distanceMismatches.length,
      photoGapCount: photoGaps.length,
      missingRiderSourceCount: missingRiderSrc.length,
      missingRiderSourceByState: countByKey(missingRiderSrc, (x) => x.state),
      missingCache,
      staleCache,
      stageUnalignedRoutes,
      distanceMismatches,
      photoGaps,
      missingRiderSrc,
      badPhotoAudit,
      accessRejectionsCheck,
      surfaceChecks,
      fr300Check,
      watchRoutes,
      geometryAudit: {
        decodedCount: live.routes.filter((r) => r.decodedPoints >= 2).length,
        invalidPolylineCount: live.routes.filter((r) => r.hasCache && r.decodedPoints < 2).length,
        flaggedCount: geometryFlagged.length,
        flagCounts: geometryFlagCounts,
        flagged: geometryFlagged,
      },
      rm107Coverage,
      liveCheckedBaselineCount: liveById.size,
    };
  }

  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  if (args.liveIndexOut && liveIndex) {
    writeFileSync(args.liveIndexOut, `${JSON.stringify(liveIndex, null, 2)}\n`, 'utf8');
    console.log(
      `Wrote safe public live index ${args.liveIndexOut} (routes=${liveIndex.routeCount}, uniqueIds=${liveIndex.uniqueIdCount}, dupIds=${liveIndex.duplicateIdCount}, complete=${liveIndex.complete})`,
    );
  }
  console.log(`Wrote ${args.out} (mode=${report.mode}, rm151=${rm151.length}, localSqlEntries=${localBatches.entries.length})`);
  if (report.liveSummary) {
    const ls = report.liveSummary;
    console.log(`Live total=${ls.totalRoutes}, baseline=${ls.baselinePresent}, additions=${ls.netAdditions}, missingStages=${ls.missingStageRowCount}, staleCache=${ls.staleCacheCount} (stageOnly=${ls.staleCacheVsStageOnlyCount})`);
    console.log(`Dupes: ids=${ls.duplicates.idDupes.length}, titles=${ls.duplicates.titleDupes.length}, endpoints=${ls.duplicates.endpointDupes.length}`);
    console.log(`RM-001 AZ additions=${ls.rm001Progress.azAdditions.current}/${RM001_TARGETS.AZ_ADDITIONS}, West additions=${ls.rm001Progress.westAdditions.current}/${RM001_TARGETS.WEST_COMBINED_ADDITIONS}`);
    console.log(`RM-002 remaining=${ls.rm002TotalRemaining} (FR:${ls.rm002Progress.FR.remaining}, GB:${ls.rm002Progress.GB.remaining}, NL:${ls.rm002Progress.NL.remaining}, MA:${ls.rm002Progress.MA.remaining}, TR:${ls.rm002Progress.TR.remaining}, CN:${ls.rm002Progress.CN.remaining}, ID:${ls.rm002Progress.ID.remaining})`);
    console.log(`RM-107 coverage (${ls.rm107Coverage.targetPercent}% target): fieldsMeeting=${ls.rm107Coverage.fieldsMeetingTargetCount}/${RM107_COVERAGE_FIELDS.length}, routesMeeting=${ls.rm107Coverage.routesMeetingTargetCount}/${ls.rm107Coverage.totalRoutes}, avg=${ls.rm107Coverage.averageRouteCoveragePercent}%`);
    console.log(`FR300 matches=${ls.fr300Check.length}, geometryFlagged=${ls.geometryAudit.flaggedCount}, badPhotos=${ls.badPhotoAudit.length}, bannedAccess=${ls.accessRejectionsCheck.length}`);
  }
}

function isDirectExecution(metaUrl) {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(metaUrl);
  }
}

export {
  RM107_COVERAGE_FIELDS,
  RM107_COVERAGE_TARGET_PERCENT,
  buildSafePublicLiveIndex,
  computeElevationStats,
  computeRm107CoverageSummary,
  evaluateRm107RouteCoverage,
  findDuplicateGroups,
  hasValidSurfaceBreakdown,
  hasValidTechnicalSections,
  isLoopTrack,
  reconcileEntriesAgainstCatalog,
};

if (isDirectExecution(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
