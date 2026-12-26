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
import { evaluateExtremeDetour } from './catalog-detour.mjs';
import {
  isTerrainFallbackEligible,
  resolveTerrainFallback,
} from '../src/lib/terrainFallback.ts';
import {
  resolveTechnicalFallback,
  TECHNICAL_FALLBACK_DATA,
} from '../src/lib/technicalFallback.ts';
import {
  hasRideDistanceDiscrepancy,
  resolveRouteDirection,
} from '../src/lib/rideBriefing.ts';

const DEFAULT_OUT = '/tmp/rm24-catalog-reconcile.json';
const DEFAULT_RM151_PATH = '/tmp/rm151.csv';
const DUP_ENDPOINT_METERS = 100;
const WAYPOINT_TOL = 1e-5; // matches src/lib/polyline.ts
const STAGE_ALIGN_TOL = 1e-6; // matches src/lib/legacy.ts
const DISTANCE_MISMATCH_RATIO = 0.15;
const DETOUR_RATIO_FLAG = 2.2;
const FR300_MAX_PLAUSIBLE_KM = 85;
const PATH_AUDIT_MISS_METERS = 250;
const PATH_AUDIT_EXCESSIVE_GAP_KM = 5;
const PATH_AUDIT_LOOP_END_TOLERANCE_METERS = 500;
const PATH_AUDIT_ORDER_TOLERANCE_METERS = 50;
const MAX_POLYLINE_LENGTH = 500_000;
const MAX_POLYLINE_POINTS = 100_000;
const MAX_VARINT_SHIFT = 35;

// Mirrors src/lib/rideBriefing.ts & src/lib/routeConfidence.ts coverage contract.
const RM107_COVERAGE_TARGET_PERCENT = 95;
const RM107_SOURCE_CONTRACT = 'src/lib/rideBriefing.ts';
const RM107_SURFACE_VALUES = new Set(['paved', 'mixed', 'gravel']);
const RM107_DIFFICULTY_VALUES = new Set(['easy', 'moderate', 'technical', 'backcountry']);
const RM107_DIRECTION_VALUES = new Set(['one_way', 'out_and_back', 'loop', 'either']);
const RM107_BREAKDOWN_KEYS = ['paved', 'mixed', 'gravel', 'dirt', 'unpaved', 'unknown'];
const TERRAIN_FALLBACK_PATH = resolve(fileURLToPath(new URL('../src/data/terrain.json', import.meta.url)));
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

// Reviewed individual ride descriptions. Keep the hosts outside the domain list.
const EXACT_RIDER_SOURCES = new Set([
  // Firsthand motorcycle trip on US 36 through Seneca and Marysville.
  'https://leonkingfish.wordpress.com/2022/09/21/motorcycle-museum-st-francis/',
  // REVER's Carefree dual-sport itinerary follows Seven Springs Road north.
  'https://www.rever.co/article/phoenix-motorcycle-rides',
  'https://www.newenglandriders.org/route/ct-45-lake-waramaug/',
  'https://www.newenglandriders.org/route/ct-77/',
  'https://www.newenglandriders.org/route/ct-197-ct-190-ct-140/',
  'https://www.newenglandriders.org/route/ct-53-valley-forge-rd/',
  'https://www.newenglandriders.org/route/chittenden-hill-rd-iron-works-rd-roast-meat-hill-rd/',
  'https://www.newenglandriders.org/route/ct-169/',
  'https://www.newenglandriders.org/route/ct-198/',
  'https://www.newenglandriders.org/route/ct-109/',
  'https://www.newenglandriders.org/route/ct-4/',
  'https://www.newenglandriders.org/route/ct-97/',
  'https://www.newenglandriders.org/route/ct-341/',
  'https://www.newenglandriders.org/route/ct-146/',
  'https://www.newenglandriders.org/route/ct-201/',
  'https://www.newenglandriders.org/route/cape-ann-north-shore-ride/',
  'https://www.coyotebroad.com/travel/2026FallMotoTravel/fall2026ii.shtml',
  'https://visitlaketahoe.com/road-trips/best-motorcycle-rides-in-lake-tahoe/',
  'https://www.newenglandriders.org/route/drift-rd-horseneck-beach-dartmouth-loop/',
  'https://www.newenglandriders.org/route/barre-rd-utley-rd-browning-pond-rd/',
  'https://www.rever.co/common-tread/explore/motorcycle-roads/us-routes/alabama',
  // Nevada Rider Motorcycle Safety Program reviewed route pages.
  'https://nevadarider.com/rides-secret-pass/',
  'https://nevadarider.com/rides-paradise-valley/',
  'https://nevadarider.com/rides-jiggs/',
  // Reviewed HDForums rider account mentioning refueling at Quartzsite and riding back up to Parker (SR 95).
  'https://www.hdforums.com/forum/road-trips/1453638-3-20-to-yuma.html',
  // Reviewed PNW Moto motorcycle trip report covering Arizona (2015).
  'https://pnwmoto.com/t/so-i-went-to-arizona-last-summer-2015.179/',
  // North Pass and Willow Creek Pass rider reports.
  'https://motorcyclecolorado.com/blog/reconsidering-north-cochetopa-pass/',
  'https://motorcyclecolorado.com/blog/a-blast-to-home/',
  // Motorcycle accounts for the SR 211 approach and SR 46 through La Sal.
  'https://www.youtube.com/watch?v=-jzlZXDkLpc',
  'https://motorcyclecolorado.com/blog/bending-toward-home/',
  // Arkansas Tourism's Diamond Run motorcycle map, including the Washington side trip.
  'https://drive.google.com/open?id=1ZiUB4supIbfiA7tlPmO2R9jWonS8zESF&usp=sharing',
  'https://motoquest.com/motorcycle-tours/best-of-alaska-motorcycle-tour/',
  // Arkansas Tourism's Spring River to Greers Ferry Lake motorcycle map.
  'https://drive.google.com/open?id=1jdw7GAtGwQlEFMOthXEYozge4Ak&usp=sharing',
  // Arkansas Tourism Great River map. Independently check road access and surfaces.
  'https://drive.google.com/open?id=178BrGsANHP3t-fDCAmqYGAGcg9oVr8VF&usp=sharing',
  // Reviewed US 160 through Tuba City and SR 87 north from Winslow.
  'https://www.harley-davidson.com/us/en/content/stories/grand-canyon-monument-valley-zion-motorcycle-ride.html',
  'https://pillionpapers.blogspot.com/2018/07/cross-country-bmw-motorcycle-trip-begins.html',
]);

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

function classifyEndpointMatch(aStart, aEnd, bStart, bEnd, maxMeters = DUP_ENDPOINT_METERS) {
  if (
    !isValidLatLng(aStart) ||
    !isValidLatLng(aEnd) ||
    !isValidLatLng(bStart) ||
    !isValidLatLng(bEnd)
  ) {
    return null;
  }
  const fwdStartM = haversineMeters(aStart, bStart);
  const fwdEndM = haversineMeters(aEnd, bEnd);
  const revStartM = haversineMeters(aStart, bEnd);
  const revEndM = haversineMeters(aEnd, bStart);
  const fwd = fwdStartM <= maxMeters && fwdEndM <= maxMeters;
  const rev = revStartM <= maxMeters && revEndM <= maxMeters;
  if (!fwd && !rev) return null;

  const direction = fwd && rev ? 'both' : fwd ? 'forward' : 'reverse';
  return {
    direction,
    forwardMaxMeters: Math.round(Math.max(fwdStartM, fwdEndM)),
    reverseMaxMeters: Math.round(Math.max(revStartM, revEndM)),
    matchedMaxMeters: Math.round(
      direction === 'both'
        ? Math.min(Math.max(fwdStartM, fwdEndM), Math.max(revStartM, revEndM))
        : direction === 'forward'
          ? Math.max(fwdStartM, fwdEndM)
          : Math.max(revStartM, revEndM),
    ),
  };
}

function isEndpointDup(aStart, aEnd, bStart, bEnd, maxMeters = DUP_ENDPOINT_METERS) {
  return classifyEndpointMatch(aStart, aEnd, bStart, bEnd, maxMeters) !== null;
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
    if (EXACT_RIDER_SOURCES.has(url)) return true;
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
  const wps = Array.isArray(route?.effectiveWaypoints) ? route.effectiveWaypoints : [];
  const declaredKm = Number(route?.distanceKm ?? 0);
  const cacheKm = Number(route?.cacheDistanceKm ?? 0);
  const decodedKm = Number(route?.decodedKm ?? 0);
  const isTrail = isTrailRoute(route ?? {});

  let straightLineKm = null;
  let isLoop = false;
  let detourRatio = null;

  if (!route?.hasCache) flags.push('missing_polyline');
  else if ((route?.decodedPoints ?? 0) < 2) flags.push('invalid_polyline');

  if (wps.length < 2) {
    flags.push('fewer_than_2_waypoints');
  } else if (isValidLatLng(wps[0]) && isValidLatLng(wps[wps.length - 1])) {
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

  const extremeDetour = evaluateExtremeDetour(wps, decodedKm * 1000, haversineMeters);
  if (extremeDetour.flag) {
    flags.push(extremeDetour.flag);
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
  if (isTrail && route?.trailVerified !== true) {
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
    straightLineChainKm:
      extremeDetour.straightLineChainMeters > 0
        ? Number((extremeDetour.straightLineChainMeters / 1000).toFixed(2))
        : null,
    orderedChainDetourRatio:
      extremeDetour.ratio !== null ? Number(extremeDetour.ratio.toFixed(2)) : null,
    flags,
  };
}

function normalizeDeltaLng(deltaDeg) {
  let d = deltaDeg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/**
 * Projects a lat/lng point onto segment [segStart, segEnd] using a local
 * tangent-plane approximation, then reports true geodesic haversine distance.
 */
function projectPointToSegment(point, segStart, segEnd) {
  const latRad = (point.lat * Math.PI) / 180;
  const metersPerDegLat = 111320;
  const metersPerDegLng = Math.max(1e-6, Math.cos(latRad) * 111320);

  const ax = normalizeDeltaLng(segStart.lng - point.lng) * metersPerDegLng;
  const ay = (segStart.lat - point.lat) * metersPerDegLat;
  const bx = normalizeDeltaLng(segEnd.lng - point.lng) * metersPerDegLng;
  const by = (segEnd.lat - point.lat) * metersPerDegLat;

  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;

  let t = 0;
  if (lenSq > 0) {
    t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / lenSq));
  }

  const projLat = segStart.lat + t * (segEnd.lat - segStart.lat);
  const rawProjLng = segStart.lng + t * normalizeDeltaLng(segEnd.lng - segStart.lng);
  const projLng = rawProjLng > 180 ? rawProjLng - 360 : rawProjLng < -180 ? rawProjLng + 360 : rawProjLng;
  const distanceMeters = haversineMeters(point, { lat: projLat, lng: projLng });

  return {
    distanceMeters,
    t,
  };
}

function buildCumulativeTrackMeters(points) {
  const cum = [0];
  let maxGapMeters = 0;
  const gaps = [];
  for (let i = 1; i < points.length; i += 1) {
    const segM = haversineMeters(points[i - 1], points[i]);
    gaps.push(segM);
    if (segM > maxGapMeters) maxGapMeters = segM;
    cum.push(cum[i - 1] + segM);
  }
  return { cum, totalMeters: cum[cum.length - 1] ?? 0, maxGapMeters, gaps };
}

function collectTrackCandidates(wp, points, cum, missMeters) {
  let bestDist = Infinity;
  let bestPos = 0;
  const feasible = [];

  for (let i = 1; i < points.length; i += 1) {
    const proj = projectPointToSegment(wp, points[i - 1], points[i]);
    const segLen = cum[i] - cum[i - 1];
    const pos = cum[i - 1] + proj.t * segLen;
    if (proj.distanceMeters < bestDist) {
      bestDist = proj.distanceMeters;
      bestPos = pos;
    }
    if (proj.distanceMeters <= missMeters) {
      feasible.push({ distanceMeters: proj.distanceMeters, positionMeters: pos });
    }
  }

  return {
    nearest: { distanceMeters: bestDist, positionMeters: bestPos },
    feasible,
  };
}

function findMonotoneMatch(feasibleByWaypoint, thresholdMeters, orderToleranceMeters) {
  let reachablePos = -Infinity;
  const matches = [];
  for (let i = 0; i < feasibleByWaypoint.length; i += 1) {
    const cands = feasibleByWaypoint[i];
    let matched = null;
    for (let j = 0; j < cands.length; j += 1) {
      const c = cands[j];
      if (
        c.distanceMeters <= thresholdMeters &&
        c.positionMeters + orderToleranceMeters >= reachablePos
      ) {
        matched = c;
        break;
      }
    }
    if (!matched) return null;
    reachablePos = matched.positionMeters;
    matches.push(matched);
  }
  return matches;
}

function evaluateWaypointOrder(waypoints, points, options) {
  const {
    missMeters,
    loopEndToleranceMeters,
    orderToleranceMeters,
  } = options;
  const { cum, totalMeters } = buildCumulativeTrackMeters(points);
  const isLoopEnds =
    points.length >= 2 &&
    totalMeters >= 100 &&
    haversineMeters(points[0], points[points.length - 1]) <= loopEndToleranceMeters;

  const entryOffsetMeters = haversineMeters(waypoints[0], points[0]);
  const exitOffsetMeters = haversineMeters(
    waypoints[waypoints.length - 1],
    points[points.length - 1],
  );

  const feasibleByWaypoint = [];
  const nearestByWaypoint = [];
  let maxGlobalError = 0;

  for (let i = 0; i < waypoints.length; i += 1) {
    const wp = waypoints[i];
    const { nearest, feasible } = collectTrackCandidates(wp, points, cum, missMeters);
    feasibleByWaypoint.push(feasible);
    nearestByWaypoint.push(nearest);
    if (nearest.distanceMeters > maxGlobalError) {
      maxGlobalError = nearest.distanceMeters;
    }
  }

  let reachablePos = -Infinity;
  let missedWaypointCount = 0;
  let outOfOrderCount = 0;
  const orderedMatches = [];
  const statusByWaypoint = [];

  for (let i = 0; i < waypoints.length; i += 1) {
    const feasible = feasibleByWaypoint[i];
    if (feasible.length === 0) {
      missedWaypointCount += 1;
      orderedMatches.push(null);
      statusByWaypoint.push({ missed: true, outOfOrder: false });
      continue;
    }

    let matched = null;
    for (let j = 0; j < feasible.length; j += 1) {
      const c = feasible[j];
      if (c.positionMeters + orderToleranceMeters >= reachablePos) {
        matched = c;
        break;
      }
    }

    if (matched) {
      reachablePos = matched.positionMeters;
      orderedMatches.push(matched);
      statusByWaypoint.push({ missed: false, outOfOrder: false });
    } else {
      outOfOrderCount += 1;
      orderedMatches.push(null);
      statusByWaypoint.push({ missed: false, outOfOrder: true });
    }
  }

  let finalMatches = orderedMatches;
  let maxErrorMeters = maxGlobalError;

  if (missedWaypointCount === 0 && outOfOrderCount === 0) {
    let hi = 0;
    for (const m of orderedMatches) {
      if (m && m.distanceMeters > hi) hi = m.distanceMeters;
    }
    const lo = maxGlobalError;
    if (hi - lo > 0.5) {
      const atLo = findMonotoneMatch(feasibleByWaypoint, lo, orderToleranceMeters);
      if (atLo) {
        finalMatches = atLo;
      } else {
        let low = lo;
        let high = Math.min(missMeters, hi);
        for (let iter = 0; iter < 12 && high - low > 0.5; iter += 1) {
          const mid = (low + high) / 2;
          const attempt = findMonotoneMatch(feasibleByWaypoint, mid, orderToleranceMeters);
          if (attempt) {
            finalMatches = attempt;
            high = mid;
          } else {
            low = mid;
          }
        }
      }
    }
    maxErrorMeters = 0;
    for (const m of finalMatches) {
      if (m && m.distanceMeters > maxErrorMeters) {
        maxErrorMeters = m.distanceMeters;
      }
    }
  }

  const lastIdx = waypoints.length - 1;
  const waypointEvidence = [];
  for (let i = 0; i < waypoints.length; i += 1) {
    const nearest = nearestByWaypoint[i];
    const matched = finalMatches[i];
    const state = statusByWaypoint[i];
    const entry = {
      index: i,
      nearestDistanceMeters: Number(nearest.distanceMeters.toFixed(1)),
      orderedDistanceMeters: matched ? Number(matched.distanceMeters.toFixed(1)) : null,
      nearestPositionMeters: Number(nearest.positionMeters.toFixed(1)),
      orderedPositionMeters: matched ? Number(matched.positionMeters.toFixed(1)) : null,
      missed: state.missed,
      outOfOrder: state.outOfOrder,
    };
    if (i === 0) {
      entry.endpointOffsetMeters = Number(entryOffsetMeters.toFixed(1));
    } else if (i === lastIdx) {
      entry.endpointOffsetMeters = Number(exitOffsetMeters.toFixed(1));
    }
    waypointEvidence.push(entry);
  }

  return {
    isLoopEnds,
    entryOffsetMeters,
    exitOffsetMeters,
    maxErrorMeters,
    missedWaypointCount,
    outOfOrderCount,
    waypointEvidence,
  };
}

function isBetterDirectionCandidate(candidate, current, missMeters) {
  if (candidate.outOfOrderCount !== current.outOfOrderCount) {
    return candidate.outOfOrderCount < current.outOfOrderCount;
  }
  if (candidate.missedWaypointCount !== current.missedWaypointCount) {
    return candidate.missedWaypointCount < current.missedWaypointCount;
  }
  const candEndpointOver =
    (candidate.entryOffsetMeters > missMeters ? 1 : 0) +
    (candidate.exitOffsetMeters > missMeters ? 1 : 0);
  const currEndpointOver =
    (current.entryOffsetMeters > missMeters ? 1 : 0) +
    (current.exitOffsetMeters > missMeters ? 1 : 0);
  if (candEndpointOver !== currEndpointOver) {
    return candEndpointOver < currEndpointOver;
  }
  if (candidate.maxErrorMeters + 1 < current.maxErrorMeters) {
    return true;
  }
  if (current.maxErrorMeters + 1 < candidate.maxErrorMeters) {
    return false;
  }
  const candEndMax = Math.max(candidate.entryOffsetMeters, candidate.exitOffsetMeters);
  const currEndMax = Math.max(current.entryOffsetMeters, current.exitOffsetMeters);
  return candEndMax + 1 < currEndMax;
}

/**
 * RM-003 path audit: checks monotone ordered feasibility of every shaping
 * waypoint against the decoded public track, supporting repeated visits,
 * out-and-back tracks, loop ends, and reversed tracks. Reports entry/exit
 * endpoint offsets from actual track ends independently, max error,
 * out-of-order count, excessive gaps, and compact index/distance-only
 * per-waypoint evidence for flagged routes. Never infers verification and
 * never emits raw coordinates.
 */
function auditDecodedPath(route, options = {}) {
  const safeRoute = route && typeof route === 'object' ? route : {};
  const missMeters =
    Number.isFinite(options.missMeters) && options.missMeters > 0
      ? options.missMeters
      : PATH_AUDIT_MISS_METERS;
  const excessiveGapMeters =
    Number.isFinite(options.excessiveGapMeters) && options.excessiveGapMeters > 0
      ? options.excessiveGapMeters
      : PATH_AUDIT_EXCESSIVE_GAP_KM * 1000;
  const loopEndToleranceMeters =
    Number.isFinite(options.loopEndToleranceMeters) && options.loopEndToleranceMeters > 0
      ? options.loopEndToleranceMeters
      : PATH_AUDIT_LOOP_END_TOLERANCE_METERS;
  const orderToleranceMeters =
    Number.isFinite(options.orderToleranceMeters) && options.orderToleranceMeters >= 0
      ? options.orderToleranceMeters
      : PATH_AUDIT_ORDER_TOLERANCE_METERS;

  const rawWaypoints = Array.isArray(safeRoute.effectiveWaypoints)
    ? safeRoute.effectiveWaypoints
    : Array.isArray(safeRoute.waypoints)
      ? safeRoute.waypoints
      : [];
  const validWaypoints = [];
  let invalidWaypointCount = 0;
  for (const wp of rawWaypoints) {
    if (isValidLatLng(wp)) validWaypoints.push({ lat: wp.lat, lng: wp.lng });
    else invalidWaypointCount += 1;
  }

  const hasRawPath =
    (Array.isArray(safeRoute.decodedGeometry) && safeRoute.decodedGeometry.length > 0) ||
    (typeof safeRoute.polyline === 'string' && safeRoute.polyline.length > 0) ||
    safeRoute.hasCache === true;

  let rawPoints = null;
  if (Array.isArray(safeRoute.decodedGeometry)) {
    rawPoints = safeRoute.decodedGeometry;
  } else if (typeof safeRoute.polyline === 'string' && safeRoute.polyline.length > 0) {
    rawPoints = decodePolyline5(safeRoute.polyline);
  } else {
    rawPoints = [];
  }

  const flags = [];
  if (invalidWaypointCount > 0) flags.push('invalid_waypoint');

  const pathValid =
    Array.isArray(rawPoints) && rawPoints.length >= 2 && rawPoints.every(isValidLatLng);
  const trailVerified = safeRoute.trailVerified === true;

  if (!pathValid) {
    const isMissing = !hasRawPath;
    flags.push(isMissing ? 'missing_decoded_path' : 'invalid_decoded_path');
    if (validWaypoints.length < 2) flags.push('insufficient_waypoints');
    return {
      hasPath: false,
      status: isMissing ? 'missing_path' : 'invalid_path',
      matchedDirection: null,
      isLoop: false,
      waypointCount: validWaypoints.length,
      invalidWaypointCount,
      decodedPoints: Array.isArray(rawPoints) ? rawPoints.length : 0,
      maxErrorMeters: null,
      entryOffsetMeters: null,
      exitOffsetMeters: null,
      missedWaypointCount: 0,
      outOfOrderCount: 0,
      maxGapMeters: null,
      excessiveGapCount: 0,
      trailVerified,
      inferredVerification: false,
      needsReview: true,
      flags,
      waypointEvidence: [],
    };
  }

  const points = rawPoints.map((p) => ({ lat: p.lat, lng: p.lng }));
  const { maxGapMeters, gaps } = buildCumulativeTrackMeters(points);
  const excessiveGapCount = gaps.filter((g) => g > excessiveGapMeters).length;
  if (excessiveGapCount > 0) flags.push('excessive_path_gap');

  if (validWaypoints.length < 2) {
    flags.push('insufficient_waypoints');
    const isLoop =
      points.length >= 3 &&
      haversineMeters(points[0], points[points.length - 1]) <= loopEndToleranceMeters;
    return {
      hasPath: true,
      status: 'flagged',
      matchedDirection: null,
      isLoop,
      waypointCount: validWaypoints.length,
      invalidWaypointCount,
      decodedPoints: points.length,
      maxErrorMeters: null,
      entryOffsetMeters: null,
      exitOffsetMeters: null,
      missedWaypointCount: 0,
      outOfOrderCount: 0,
      maxGapMeters: Number(maxGapMeters.toFixed(1)),
      excessiveGapCount,
      trailVerified,
      inferredVerification: false,
      needsReview: true,
      flags,
      waypointEvidence: [],
    };
  }

  const evalOpts = { missMeters, loopEndToleranceMeters, orderToleranceMeters };
  const fwd = evaluateWaypointOrder(validWaypoints, points, evalOpts);
  const revPoints = points.slice().reverse();
  const rev = evaluateWaypointOrder(validWaypoints, revPoints, evalOpts);

  let chosen = fwd;
  let matchedDirection = 'forward';
  if (isBetterDirectionCandidate(rev, fwd, missMeters)) {
    chosen = rev;
    matchedDirection = 'reverse';
  }

  if (chosen.missedWaypointCount > 0) flags.push('waypoint_miss_gt_250m');
  if (chosen.outOfOrderCount > 0) flags.push('waypoint_out_of_order');
  if (chosen.entryOffsetMeters > missMeters || chosen.exitOffsetMeters > missMeters) {
    flags.push('endpoint_offset_gt_250m');
  }

  const needsReview = flags.length > 0;
  return {
    hasPath: true,
    status: needsReview ? 'flagged' : 'ok',
    matchedDirection,
    isLoop: chosen.isLoopEnds,
    waypointCount: validWaypoints.length,
    invalidWaypointCount,
    decodedPoints: points.length,
    maxErrorMeters: Number(chosen.maxErrorMeters.toFixed(1)),
    entryOffsetMeters: Number(chosen.entryOffsetMeters.toFixed(1)),
    exitOffsetMeters: Number(chosen.exitOffsetMeters.toFixed(1)),
    missedWaypointCount: chosen.missedWaypointCount,
    outOfOrderCount: chosen.outOfOrderCount,
    maxGapMeters: Number(maxGapMeters.toFixed(1)),
    excessiveGapCount,
    trailVerified,
    inferredVerification: false,
    needsReview,
    flags,
    waypointEvidence: needsReview ? chosen.waypointEvidence : [],
  };
}

/**
 * Aggregates compact per-route RM-003 path audit metrics for liveSummary
 * without emitting raw tracks, polylines, or coordinate arrays.
 */
function summarizePathAudit(routes, options = {}) {
  const list = Array.isArray(routes) ? routes : [];
  const missMeters =
    Number.isFinite(options.missMeters) && options.missMeters > 0
      ? options.missMeters
      : PATH_AUDIT_MISS_METERS;
  const excessiveGapMeters =
    Number.isFinite(options.excessiveGapMeters) && options.excessiveGapMeters > 0
      ? options.excessiveGapMeters
      : PATH_AUDIT_EXCESSIVE_GAP_KM * 1000;

  let auditedCount = 0;
  let missingPathCount = 0;
  let invalidPathCount = 0;
  let missOver250mCount = 0;
  let endpointOffsetOver250mCount = 0;
  let outOfOrderCount = 0;
  let excessiveGapRouteCount = 0;
  let reversedCount = 0;
  let loopCount = 0;
  let flaggedCount = 0;
  const flagCounts = {};
  const routeMetrics = [];

  for (const r of list) {
    const pa = auditDecodedPath(r, options);
    if (pa.hasPath) auditedCount += 1;
    if (pa.status === 'missing_path') missingPathCount += 1;
    if (pa.status === 'invalid_path') invalidPathCount += 1;
    if (pa.missedWaypointCount > 0) missOver250mCount += 1;
    if (
      (Number.isFinite(pa.entryOffsetMeters) && pa.entryOffsetMeters > missMeters) ||
      (Number.isFinite(pa.exitOffsetMeters) && pa.exitOffsetMeters > missMeters)
    ) {
      endpointOffsetOver250mCount += 1;
    }
    if (pa.outOfOrderCount > 0) outOfOrderCount += 1;
    if (pa.excessiveGapCount > 0) excessiveGapRouteCount += 1;
    if (pa.matchedDirection === 'reverse') reversedCount += 1;
    if (pa.isLoop) loopCount += 1;
    if (pa.needsReview) flaggedCount += 1;
    for (const f of pa.flags) {
      flagCounts[f] = (flagCounts[f] ?? 0) + 1;
    }

    routeMetrics.push({
      id: r?.id ?? null,
      title: r?.title ?? '',
      state: r?.state || 'UNSET',
      hasPath: pa.hasPath,
      status: pa.status,
      matchedDirection: pa.matchedDirection,
      isLoop: pa.isLoop,
      waypointCount: pa.waypointCount,
      invalidWaypointCount: pa.invalidWaypointCount,
      decodedPoints: pa.decodedPoints,
      maxErrorMeters: pa.maxErrorMeters,
      entryOffsetMeters: pa.entryOffsetMeters,
      exitOffsetMeters: pa.exitOffsetMeters,
      missedWaypointCount: pa.missedWaypointCount,
      outOfOrderCount: pa.outOfOrderCount,
      maxGapMeters: pa.maxGapMeters,
      excessiveGapCount: pa.excessiveGapCount,
      trailVerified: pa.trailVerified,
      inferredVerification: false,
      needsReview: pa.needsReview,
      flags: pa.flags,
      waypointEvidence: pa.waypointEvidence,
    });
  }

  return {
    thresholdMeters: missMeters,
    excessiveGapMeters,
    totalRoutes: list.length,
    auditedCount,
    missingPathCount,
    invalidPathCount,
    missOver250mCount,
    endpointOffsetOver250mCount,
    outOfOrderCount,
    excessiveGapRouteCount,
    reversedCount,
    loopCount,
    flaggedCount,
    inferredVerificationCount: 0,
    flagCounts,
    routes: routeMetrics,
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
  if (v === 'easy') return 'Easy';
  if (v === 'moderate') return 'Moderate';
  if (v === 'technical') return 'Technical';
  if (v === 'backcountry') return 'Backcountry';
  return 'Unknown';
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
  const documentedDirection =
    typeof safeRoute.direction === 'string' && RM107_DIRECTION_VALUES.has(safeRoute.direction)
      ? safeRoute.direction
      : null;
  const validActivePoints =
    Array.isArray(activePoints) && activePoints.every(isValidLatLng) ? activePoints : [];
  const hasDirection =
    resolveRouteDirection(validActivePoints, documentedDirection) !== null;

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

function loadBundledTerrainData(terrainPath = TERRAIN_FALLBACK_PATH) {
  if (!existsSync(terrainPath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(terrainPath, 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Applies hash-validated bundled terrain and technical fallbacks to routes
 * matching RouteDetails semantics before RM-107 reviewed coverage evaluation.
 * Never mutates input routes or replaces existing profiles/sections or GPX imports.
 */
async function applyReviewedBriefingFallbacks(routes, options = {}) {
  const list = Array.isArray(routes) ? routes : [];
  const {
    terrainData = loadBundledTerrainData(),
    technicalData = TECHNICAL_FALLBACK_DATA,
    signal = new AbortController().signal,
  } = options;

  const out = [];
  for (const route of list) {
    if (!route || typeof route !== 'object') {
      out.push(route);
      continue;
    }
    const geometry =
      route.cacheAligned === true &&
      Array.isArray(route.decodedGeometry) &&
      route.decodedGeometry.length >= 2
        ? route.decodedGeometry
        : null;
    const cacheDistanceKm = Number(route.cacheDistanceKm);
    const hasAlignedRoad =
      geometry !== null && Number.isFinite(cacheDistanceKm) && cacheDistanceKm > 0;
    const hasPreservedTrack =
      route.hasPreservedTrack === true ||
      (Array.isArray(route.preservedTrack) && route.preservedTrack.length > 0);
    const importedFromGpx = route.importedFromGpx === true;
    if (!hasAlignedRoad || hasPreservedTrack || importedFromGpx || signal?.aborted) {
      out.push(route);
      continue;
    }

    const hasExistingProfile =
      Array.isArray(route.elevationProfile) && route.elevationProfile.length > 0;
    const hasExistingTech =
      Array.isArray(route.technicalSections) && route.technicalSections.length > 0;
    if (hasExistingProfile && hasExistingTech) {
      out.push(route);
      continue;
    }

    let nextElevationProfile = route.elevationProfile;
    let appliedTerrain = false;
    if (!hasExistingProfile && isTerrainFallbackEligible(terrainData, route.id, geometry)) {
      const terrain = await resolveTerrainFallback(
        terrainData,
        route.id,
        geometry,
        cacheDistanceKm,
        signal,
      );
      if (terrain?.elevationProfile?.length) {
        nextElevationProfile = terrain.elevationProfile;
        appliedTerrain = true;
      }
    }

    let nextTechnicalSections = route.technicalSections;
    let appliedTechnical = false;
    if (
      !hasExistingTech &&
      technicalData &&
      Object.prototype.hasOwnProperty.call(technicalData, route.id)
    ) {
      const technical = await resolveTechnicalFallback(
        technicalData,
        route.id,
        geometry,
        cacheDistanceKm,
        signal,
      );
      if (technical?.sections?.length) {
        nextTechnicalSections = technical.sections;
        appliedTechnical = true;
      }
    }

    out.push(
      appliedTerrain || appliedTechnical
        ? {
            ...route,
            ...(appliedTerrain ? { elevationProfile: nextElevationProfile } : {}),
            ...(appliedTechnical ? { technicalSections: nextTechnicalSections } : {}),
          }
        : route,
    );
  }
  return out;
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
      importedFromGpx: details.importedFromGpx === true,
      hasPreservedTrack: Array.isArray(details.preservedTrack) && details.preservedTrack.length > 0,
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
    item.pathAudit = auditDecodedPath(item);
    for (const flag of item.pathAudit.flags) {
      if (
        (flag === 'waypoint_miss_gt_250m' ||
          flag === 'waypoint_out_of_order' ||
          flag === 'excessive_path_gap') &&
        !item.geometry.flags.includes(flag)
      ) {
        item.geometry.flags.push(flag);
      }
    }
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

function buildCandidateMatch(row, matchBasis, endpointMatch = null) {
  return {
    id: row.id ?? null,
    title: row.title ?? '',
    state: row.state ?? 'UNSET',
    matchBasis,
    direction: endpointMatch?.direction ?? null,
    endpointMaxMeters: endpointMatch?.matchedMaxMeters ?? null,
    distanceKm: Number.isFinite(Number(row.distanceKm)) && Number(row.distanceKm) > 0
      ? Number(row.distanceKm)
      : null,
  };
}

function reconcileEntriesAgainstCatalog(entries, catalog, options = {}) {
  const endpointMeters = Number.isFinite(options.endpointMeters) && options.endpointMeters > 0
    ? options.endpointMeters
    : DUP_ENDPOINT_METERS;
  const list = Array.isArray(entries) ? entries : [];
  const catalogRows = Array.isArray(catalog) ? catalog : [];

  const byTitle = new Map();
  for (const row of catalogRows) {
    const key = normTitle(row?.title);
    if (!key) continue;
    const arr = byTitle.get(key) ?? [];
    arr.push(row);
    byTitle.set(key, arr);
  }

  const matchedByTitle = [];
  const matchedByEndpointOnly = [];
  const ambiguous = [];
  const missing = [];
  const rows = [];
  const matchedCatalogIds = new Set();
  const ambiguousCatalogIds = new Set();
  const byFile = {};
  let matchedReverseEndpointCount = 0;
  let requiresReviewCount = 0;

  for (let rowIndex = 0; rowIndex < list.length; rowIndex += 1) {
    const entry = list[rowIndex] ?? {};
    const source = entry.source ?? 'unknown';
    const bucket =
      byFile[source] ??
      (byFile[source] = {
        total: 0,
        matchedByTitle: 0,
        matchedByEndpointOnly: 0,
        matchedReverseEndpoint: 0,
        ambiguous: 0,
        missing: 0,
      });
    bucket.total += 1;

    const entryState = entry.state ?? null;
    const entryDistanceKm = Number.isFinite(Number(entry.distanceKm)) && Number(entry.distanceKm) > 0
      ? Number(entry.distanceKm)
      : null;
    const hasValidEndpoints = isValidLatLng(entry.start) && isValidLatLng(entry.end);

    const titleKey = normTitle(entry.title);
    const titleHits = titleKey ? (byTitle.get(titleKey) ?? []) : [];

    const endpointHits = [];
    if (hasValidEndpoints) {
      for (const row of catalogRows) {
        const epMatch = classifyEndpointMatch(
          entry.start,
          entry.end,
          row?.start,
          row?.end,
          endpointMeters,
        );
        if (epMatch) endpointHits.push({ row, epMatch });
      }
    }

    const endpointByRowId = new Map();
    const candidatesByKey = new Map();
    const addCandidate = (row, matchBasis, epMatch = null) => {
      const key = row?.id ? `id:${row.id}` : `title:${normTitle(row?.title)}|${normTitle(row?.state)}`;
      const existing = candidatesByKey.get(key);
      if (existing) {
        if (matchBasis === 'title_and_endpoint') {
          existing.matchBasis = 'title_and_endpoint';
        }
        if (epMatch) {
          existing.direction = epMatch.direction;
          existing.endpointMaxMeters = epMatch.matchedMaxMeters;
        }
        return;
      }
      candidatesByKey.set(key, buildCandidateMatch(row, matchBasis, epMatch));
    };

    for (const ep of endpointHits) {
      if (ep.row?.id) endpointByRowId.set(ep.row.id, ep.epMatch);
    }

    const distinctTitleIds = new Set(titleHits.map((h) => h.id).filter(Boolean));
    const hasConflictingEndpointHit =
      titleHits.length === 1 &&
      endpointHits.some((ep) => !ep.row?.id || !distinctTitleIds.has(ep.row.id));

    const reviewReasons = [];
    let status = 'unmatched';
    let matchType = 'unmatched';
    let direction = null;
    let liveId = null;
    let liveTitle = null;
    let liveState = null;

    if (titleHits.length > 1 || (titleHits.length === 1 && hasConflictingEndpointHit)) {
      status = 'ambiguous';
      matchType = titleHits.length > 1 ? 'title_ambiguous' : 'title_endpoint_conflict';
      for (const hit of titleHits) {
        const epMatch = hit.id ? (endpointByRowId.get(hit.id) ?? null) : null;
        addCandidate(hit, epMatch ? 'title_and_endpoint' : 'title', epMatch);
        if (hit.id) ambiguousCatalogIds.add(hit.id);
      }
      for (const ep of endpointHits) {
        if (titleHits.includes(ep.row)) continue;
        addCandidate(ep.row, 'endpoint', ep.epMatch);
        if (ep.row?.id) ambiguousCatalogIds.add(ep.row.id);
      }
      if (titleHits.length > 1) reviewReasons.push('multiple_title_matches');
      if (hasConflictingEndpointHit) reviewReasons.push('title_and_endpoint_conflict');
      if (endpointHits.some((ep) => ep.epMatch.direction === 'reverse')) {
        reviewReasons.push('reverse_endpoint_candidate');
      }
    } else if (titleHits.length === 1) {
      const hit = titleHits[0];
      const epMatch = hit.id ? (endpointByRowId.get(hit.id) ?? null) : null;
      status = 'matched';
      matchType = 'title_exact';
      direction = epMatch?.direction ?? null;
      liveId = hit.id ?? null;
      liveTitle = hit.title ?? null;
      liveState = hit.state ?? 'UNSET';
      addCandidate(hit, epMatch ? 'title_and_endpoint' : 'title', epMatch);
      if (hit.id) matchedCatalogIds.add(hit.id);

      if (epMatch?.direction === 'reverse') {
        matchedReverseEndpointCount += 1;
        bucket.matchedReverseEndpoint += 1;
        reviewReasons.push('reverse_endpoint_match');
      }
      if (entryState && hit.state && entryState.toUpperCase() !== String(hit.state).toUpperCase()) {
        reviewReasons.push('state_mismatch');
      }
      const hitDistanceKm = Number(hit.distanceKm ?? 0);
      if (entryDistanceKm !== null && Number.isFinite(hitDistanceKm) && hitDistanceKm > 0) {
        const diffRatio = Math.abs(hitDistanceKm - entryDistanceKm) / entryDistanceKm;
        if (diffRatio > DISTANCE_MISMATCH_RATIO) {
          reviewReasons.push('distance_mismatch');
        }
      }
    } else if (endpointHits.length > 1) {
      status = 'ambiguous';
      matchType = 'endpoint_ambiguous';
      for (const ep of endpointHits) {
        addCandidate(ep.row, 'endpoint', ep.epMatch);
        if (ep.row?.id) ambiguousCatalogIds.add(ep.row.id);
      }
      reviewReasons.push('multiple_endpoint_matches');
      if (endpointHits.some((ep) => ep.epMatch.direction === 'reverse')) {
        reviewReasons.push('reverse_endpoint_candidate');
      }
    } else if (endpointHits.length === 1) {
      const { row: hit, epMatch } = endpointHits[0];
      status = 'matched';
      matchType = `endpoint_${epMatch.direction}`;
      direction = epMatch.direction;
      liveId = hit.id ?? null;
      liveTitle = hit.title ?? null;
      liveState = hit.state ?? 'UNSET';
      addCandidate(hit, 'endpoint', epMatch);
      if (hit.id) matchedCatalogIds.add(hit.id);

      reviewReasons.push('endpoint_match_title_differs');
      if (epMatch.direction === 'reverse') {
        matchedReverseEndpointCount += 1;
        bucket.matchedReverseEndpoint += 1;
        reviewReasons.push('reverse_endpoint_match');
      } else if (epMatch.direction === 'both') {
        reviewReasons.push('loop_endpoint_match');
      }
      if (entryState && hit.state && entryState.toUpperCase() !== String(hit.state).toUpperCase()) {
        reviewReasons.push('state_mismatch');
      }
      const hitDistanceKm = Number(hit.distanceKm ?? 0);
      if (entryDistanceKm !== null && Number.isFinite(hitDistanceKm) && hitDistanceKm > 0) {
        const diffRatio = Math.abs(hitDistanceKm - entryDistanceKm) / entryDistanceKm;
        if (diffRatio > DISTANCE_MISMATCH_RATIO) {
          reviewReasons.push('distance_mismatch');
        }
      }
    } else {
      status = 'unmatched';
      matchType = 'unmatched';
      if (!hasValidEndpoints) reviewReasons.push('missing_endpoints');
      reviewReasons.push('no_catalog_match_requires_corridor_review');
    }

    const candidates = [...candidatesByKey.values()];
    const candidateLiveIds = [...new Set(candidates.map((c) => c.id).filter(Boolean))];
    const needsReview = status !== 'matched' || reviewReasons.length > 0;
    if (needsReview) requiresReviewCount += 1;

    const rowRecord = {
      rowIndex,
      source,
      title: entry.title ?? '',
      sqlState: entryState,
      distanceKm: entryDistanceKm,
      hasRiderSource: entry.hasRiderSource ?? null,
      status,
      matchType,
      direction,
      liveId,
      liveTitle,
      liveState,
      candidateLiveIds,
      candidates,
      needsReview,
      reviewReasons,
      // Reconciliation alone never clears a route for import or publication.
      clearedForImport: false,
    };
    rows.push(rowRecord);

    if (status === 'ambiguous') {
      bucket.ambiguous += 1;
      ambiguous.push({
        rowIndex,
        source,
        title: entry.title ?? '',
        sqlState: entryState,
        matchType,
        candidateLiveIds,
        candidates,
        reviewReasons,
        clearedForImport: false,
      });
    } else if (matchType === 'title_exact') {
      bucket.matchedByTitle += 1;
      matchedByTitle.push({
        rowIndex,
        source,
        title: entry.title ?? '',
        sqlState: entryState,
        liveId,
        liveTitle,
        liveState,
        direction,
        needsReview,
        reviewReasons,
        clearedForImport: false,
      });
    } else if (status === 'matched') {
      bucket.matchedByEndpointOnly += 1;
      matchedByEndpointOnly.push({
        rowIndex,
        source,
        title: entry.title ?? '',
        sqlState: entryState,
        liveId,
        liveTitle,
        liveState,
        matchType,
        direction,
        needsReview,
        reviewReasons,
        clearedForImport: false,
      });
    } else {
      bucket.missing += 1;
      missing.push({
        rowIndex,
        source,
        title: entry.title ?? '',
        sqlState: entryState,
        distanceKm: entryDistanceKm,
        hasRiderSource: entry.hasRiderSource ?? null,
        reviewReasons,
        clearedForImport: false,
      });
    }
  }

  return {
    totalEntries: list.length,
    matchedByTitleCount: matchedByTitle.length,
    matchedByEndpointOnlyCount: matchedByEndpointOnly.length,
    matchedReverseEndpointCount,
    ambiguousCount: ambiguous.length,
    missingCount: missing.length,
    unmatchedCount: missing.length,
    clearedCount: 0,
    requiresReviewCount,
    matchedCatalogIds,
    ambiguousCatalogIds,
    byFile,
    matchedByTitle,
    matchedByEndpointOnly,
    ambiguous,
    missing,
    rows,
    summary: {
      totalEntries: list.length,
      matchedCount: matchedByTitle.length + matchedByEndpointOnly.length,
      matchedByTitleCount: matchedByTitle.length,
      matchedByEndpointOnlyCount: matchedByEndpointOnly.length,
      matchedReverseEndpointCount,
      ambiguousCount: ambiguous.length,
      unmatchedCount: missing.length,
      clearedCount: 0,
      requiresReviewCount,
    },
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
        matchedReverseEndpointCount: sqlVsRm151.matchedReverseEndpointCount,
        ambiguousCount: sqlVsRm151.ambiguousCount,
        unmatchedCount: sqlVsRm151.unmatchedCount,
        clearedCount: sqlVsRm151.clearedCount,
        requiresReviewCount: sqlVsRm151.requiresReviewCount,
        matchedByTitle: sqlVsRm151.matchedByTitle,
        matchedByEndpointOnly: sqlVsRm151.matchedByEndpointOnly,
        ambiguous: sqlVsRm151.ambiguous,
        rows: sqlVsRm151.rows,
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
    const distanceMismatches = collectLiveDistanceMismatches(live.routes);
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
          straightLineChainKm: r.geometry.straightLineChainKm,
          orderedChainDetourRatio: r.geometry.orderedChainDetourRatio,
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
        hasAmbiguousSqlCandidate: sqlVsLive.ambiguousCatalogIds.has(r.id),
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
      const ambiguousFromLocalSql = sqlVsLive.ambiguous.filter((x) => x.sqlState === cc).length;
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
        ambiguousFromLocalSql,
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
    const reviewedRoutes = await applyReviewedBriefingFallbacks(live.routes);
    const rm107ReviewedCoverage = computeRm107CoverageSummary(reviewedRoutes, {
      baselineIds: rm151Ids.size > 0 ? rm151Ids : null,
    });
    const pathAudit = summarizePathAudit(live.routes);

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
          matchedReverseEndpointCount: sqlVsLive.matchedReverseEndpointCount,
          ambiguousCount: sqlVsLive.ambiguousCount,
          missingFromLiveCount: sqlVsLive.missingCount,
          unmatchedCount: sqlVsLive.unmatchedCount,
          clearedCount: sqlVsLive.clearedCount,
          requiresReviewCount: sqlVsLive.requiresReviewCount,
          byFile: sqlVsLive.byFile,
          matchedByEndpointOnly: sqlVsLive.matchedByEndpointOnly,
          ambiguous: sqlVsLive.ambiguous,
          missingFromLive: sqlVsLive.missing,
          rows: sqlVsLive.rows,
        },
        remainingIntlReconciliation: {
          sqlTotal: remIntlVsLive.totalEntries,
          matchedByTitleCount: remIntlVsLive.matchedByTitleCount,
          matchedByEndpointOnlyCount: remIntlVsLive.matchedByEndpointOnlyCount,
          matchedReverseEndpointCount: remIntlVsLive.matchedReverseEndpointCount,
          ambiguousCount: remIntlVsLive.ambiguousCount,
          missingFromLiveCount: remIntlVsLive.missingCount,
          unmatchedCount: remIntlVsLive.unmatchedCount,
          clearedCount: remIntlVsLive.clearedCount,
          requiresReviewCount: remIntlVsLive.requiresReviewCount,
          ambiguous: remIntlVsLive.ambiguous,
          missingFromLive: remIntlVsLive.missing,
          rows: remIntlVsLive.rows,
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
        extremeDetourCount: geometryFlagCounts.extreme_detour_review ?? 0,
        flaggedCount: geometryFlagged.length,
        flagCounts: geometryFlagCounts,
        flagged: geometryFlagged,
      },
      pathAudit,
      rm107Coverage,
      rm107ReviewedCoverage,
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
    console.log(`Path audit: audited=${ls.pathAudit.auditedCount}/${ls.pathAudit.totalRoutes}, miss>250m=${ls.pathAudit.missOver250mCount}, endpointOffset>250m=${ls.pathAudit.endpointOffsetOver250mCount}, outOfOrder=${ls.pathAudit.outOfOrderCount}, excessiveGaps=${ls.pathAudit.excessiveGapRouteCount}, missing=${ls.pathAudit.missingPathCount}, flagged=${ls.pathAudit.flaggedCount}`);
    console.log(`FR300 matches=${ls.fr300Check.length}, geometryFlagged=${ls.geometryAudit.flaggedCount}, badPhotos=${ls.badPhotoAudit.length}, bannedAccess=${ls.accessRejectionsCheck.length}`);
  }
}

function collectLiveDistanceMismatches(routes) {
  const distanceMismatches = [];
  for (const r of routes) {
    if (r.hasCache && hasRideDistanceDiscrepancy(r.distanceKm, r.cacheDistanceKm)) {
      const ratio = Math.abs(r.cacheDistanceKm - r.distanceKm) / r.distanceKm;
      distanceMismatches.push({
        id: r.id,
        title: r.title,
        state: r.state || 'UNSET',
        routeDistanceKm: r.distanceKm,
        cacheDistanceKm: r.cacheDistanceKm,
        decodedKm: r.decodedKm,
        ratio: Number(ratio.toFixed(3)),
      });
    }
  }
  return distanceMismatches;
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
  DUP_ENDPOINT_METERS,
  PATH_AUDIT_EXCESSIVE_GAP_KM,
  PATH_AUDIT_LOOP_END_TOLERANCE_METERS,
  PATH_AUDIT_MISS_METERS,
  RM107_COVERAGE_FIELDS,
  RM107_COVERAGE_TARGET_PERCENT,
  analyzeRouteGeometry,
  applyReviewedBriefingFallbacks,
  auditDecodedPath,
  buildSafePublicLiveIndex,
  classifyEndpointMatch,
  collectLiveDistanceMismatches,
  computeElevationStats,
  computeRm107CoverageSummary,
  evaluateRm107RouteCoverage,
  findDuplicateGroups,
  hasRiderSource,
  hasValidSurfaceBreakdown,
  hasValidTechnicalSections,
  isEndpointDup,
  loadBundledTerrainData,
  normTitle,
  projectPointToSegment,
  reconcileEntriesAgainstCatalog,
  summarizePathAudit,
};

if (isDirectExecution(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
