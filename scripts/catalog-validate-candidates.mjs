#!/usr/bin/env node
/**
 * Reproducible read-only candidate validator for RM-001 / RM-002 / RM-003.
 *
 * Defaults to --offline (zero network calls). Opt-in --live-commons and
 * --live-osrm flags perform rate-limited read-only GET checks strictly against
 * Wikimedia Commons API and public OSRM API. Add --live-valhalla only for
 * drafts requesting an independently verified travel time on the same track.
 *
 * Never touches .env, credentials, rider records, Supabase, or repo files.
 *
 * Usage:
 *   node scripts/catalog-validate-candidates.mjs
 *   node scripts/catalog-validate-candidates.mjs --input /tmp/final_AZ.json --reconcile /tmp/rm24-catalog-reconcile-live.json --out /tmp/rm24-candidates-az.json
 *   node scripts/catalog-validate-candidates.mjs --input /tmp/rm24-catalog-research-queue.json --live-commons --out /tmp/rm24-candidates-commons.json
 *   node scripts/catalog-validate-candidates.mjs --input /tmp/final_AZ.json --live-osrm --live-commons --out /tmp/rm24-candidates-live.json
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeExtMetadata, parseCommonsUploadUrl } from './commons-credits.mjs';
import { fetchValhallaTiming } from './catalog-timing.mjs';
import { decodePolyline5 } from './catalog-corridors.mjs';
import { evaluateExtremeDetour } from './catalog-detour.mjs';
import { PATH_AUDIT_EXCESSIVE_GAP_KM, projectPointToSegment } from './catalog-reconcile.mjs';

import { DOMESTIC_CODES, US_POSTAL } from './catalog-us-states.mjs';

const DEFAULT_INPUT = '/tmp/rm24-catalog-research-queue.json';
const DEFAULT_RECONCILE = '/tmp/rm24-catalog-reconcile-live.json';
const DEFAULT_BASELINE = '/tmp/rm151.csv';
const DEFAULT_OUT = '/tmp/rm24-candidates-validated.json';
const DUP_ENDPOINT_METERS = 100;
const MAX_OSRM_SNAP_METERS = 250;
const DOMESTIC_HIGHWAY_STATES = new Set(DOMESTIC_CODES);
const OSRM_ACCESS_CLASSES = new Set(['ferry', 'motorway', 'restricted', 'toll']);
const MAX_CACHE_ENDPOINT_METERS = 250;
const MIN_PHOTO_WIDTH = 800;
const PHOTO_REVIEW_METERS = 5000;
const REQUEST_TIMEOUT_MS = 15_000;
const COMMONS_DELAY_MS = 400;
const OSRM_DELAY_MS = 1_100;
const USER_AGENT = 'RocketMotoCatalogValidator/1.0 (read-only QA; https://rocketmoto.us)';

const INTL_CODES = new Set(['FR', 'GB', 'NL', 'MA', 'TR', 'CN', 'ID']);

// Only this motorcycle guide qualifies from the state library's general archive.
const NEVADA_MOTORCYCLE_GUIDE = /^https:\/\/epubs\.nsla\.nv\.gov\/statepubs\/epubs\/31428003094758-2015\.pdf(?:#page=[1-9]\d*)?$/;

const ESTEREL_MOTORCYCLE_ITINERARY =
  'https://circuits.esterel-cotedazur.com/itineraire/moto-frejus-nice-par-le-bord-de-mer-retour-grasse/pdf/';

// Reviewed individual itineraries and ride descriptions. Keep the hosts outside the domain list.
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
  // Historical US 93 ride through Kingman. Excludes the former dam crossing.
  'https://motorcyclemojo.com/2010/03/riding-arizona/',
  // US 89 through Cameron and the Echo Cliffs to Page.
  'https://www.riders-share.com/blog/article/top-10-motorcycle-rides-in-arizona',
  ESTEREL_MOTORCYCLE_ITINERARY,
  ESTEREL_MOTORCYCLE_ITINERARY + '#page=1',
  'https://www.youtube.com/watch?v=lvaixhDUWmI',
  'https://www.youtube.com/watch?v=DPuugT1_N_Y',
  // Turkish coastal corridors. Rider context does not establish current access.
  'https://tornanty.com/motorcycle-routes/cilician-coast/alanya-gazipasa-anamur-silifke-motorcycle-ride',
  'https://motorider.tr/rotalar/amasra-sinop-sahil-yolu/',
  'https://turkeyroads.com/routes/black-sea/sinop-gerze-samsun/',
  'https://dayimotor.com.tr/bolgeler/fethiye-motosiklet-servisi',
  'https://tr.wikiloc.com/motorsikletcilik-rotalari/kusadasi-davutlar-kursunlu-manastiri-guzelcamli-milli-parki-213741567',
  // Turkish destination reports provide rider context only. Verify the route geometry separately.
  'https://www.youtube.com/watch?v=6UsEPorCp3s',
  'https://www.youtube.com/watch?v=Y5DZ36WzeOA',
  'https://www.youtube.com/watch?v=S7a1p-U_Y78',
  // Dutch regional destination references. Route geometry requires separate verification.
  'https://admin.prd.suzuki.nl/motoren/nieuws/de-mooiste-motorroutes-van-nederland/',
  'https://www.motoplus.nl/artikel/motoplus-weekendtour-twente/',
  'https://www.motoplus.nl/toeren/roadbook-tour-lauwersmeer/',
  'https://app-ms-portal-prd.azurewebsites.net/nl-nl/blog/routes/motorrijden-op-de-veluwe/',
  'https://stradamotoren.nl/blog/dwars-over-de-veluwe-motorroute/',
  'https://www.motorcamping.eu/motorroutes/nederland',
  // Noord-Limburg tourism page recommending motorcycling Arcen to Well via Wellerlooi.
  'https://www.visitnoordlimburg.nl/nl/noord-limburg-op-de-motor-mooie-routes-en-verrassende-tussenstops',
  // Achterhoek regional motorcycle context for Hummelo. Route geometry requires separate verification.
  'https://motorrijders.nl/stories/pitstop/landgezant-3-achterhoek/',
  // Noord-Brabant regional motorcycle references for Middelbeers and Baarle/Chaam. Route geometry requires separate verification.
  'https://www.motor.nl/motorroutes/40-kempen-route/',
  'https://motorroutes.nl/routes/dongen-baarle-nassau-f3ff008c',
  // Utah Little Cottonwood Canyon motorcycle guide.
  'https://www.canyonchasers.net/maps/?id=36',
  // Utah Cedar Breaks motorcycle guide.
  'https://www.canyonchasers.net/maps/?id=44',
  // Utah Fishlake Loop Road motorcycle guide.
  'https://www.canyonchasers.com/maps/ut-25-fishlake-loop-road/',
  // Utah Huntington Canyon (UT-31) motorcycle ride page on the German domain.
  'https://bestbikingroads.de/motorcycle-roads/united-states/utah/ride/ut31-huntington-canyon-fairview-huntington',
  // Arizona Tucson Saguaro National Park motorcycle tour.
  'https://lawtigers.com/a-motorcycle-tour-of-tucsons-saguaro-national-park/',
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

const BAD_PHOTO_RE = [
  /The_Coasting_Pilot/i,
  /Barbed_wire_\(21583514911\)/i,
  /high_altitude-low_opening_student_pulls_his_rip_cord/i,
];

const BANNED_ACCESS_RE = [
  { label: 'cn_tianmen_shuttle_only', re: /tianmen|tongtian avenue/i },
  { label: 'cn_guoliang_shuttle_only', re: /guoliang/i },
];

const ALLOWED_IMAGE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ALLOWED_LICENSE_RE = /^(cc0|public domain|pd\b|cc[- ]by(?:[- ]sa)?\s+\d(?:\.\d)?|usgov|nara)/i;
const DISALLOWED_LICENSE_RE = /\b(nc|nd|non-?commercial|no[- ]?derivs?|all rights reserved|fair use)\b/i;

const SQL_BATCH_PATHS = [
  '/tmp/package_01.sql',
  '/tmp/package_02.sql',
  '/tmp/nextverified.sql',
  '/tmp/intl175_01.sql',
  '/tmp/intl175_02.sql',
  '/tmp/intl175_03.sql',
  '/tmp/remainingIntl.sql',
];

function parseArgs(argv) {
  const args = {
    input: DEFAULT_INPUT,
    reconcile: DEFAULT_RECONCILE,
    liveIndex: null,
    baseline: DEFAULT_BASELINE,
    noBaseline: false,
    sqlBatches: [],
    noHistoricalSql: false,
    out: DEFAULT_OUT,
    liveCommons: false,
    liveOsrm: false,
    limit: Infinity,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--offline') {
      args.liveCommons = false;
      args.liveOsrm = false;
      args.liveValhalla = false;
    } else if (a === '--live-valhalla') {
      args.liveValhalla = true;
    } else if (a === '--live-commons') {
      args.liveCommons = true;
    } else if (a === '--live-osrm') {
      args.liveOsrm = true;
    } else if (a === '--no-baseline') {
      args.noBaseline = true;
      args.baseline = null;
    } else if (a === '--no-historical-sql') {
      args.noHistoricalSql = true;
      args.sqlBatches = [];
    } else if (a === '--input') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --input requires a file path.');
      args.input = next;
    } else if (a === '--reconcile') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --reconcile requires a file path.');
      args.reconcile = next;
    } else if (a === '--live-index') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --live-index requires a file path.');
      args.liveIndex = next;
    } else if (a === '--baseline') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --baseline requires a file path.');
      args.baseline = next;
      args.noBaseline = false;
    } else if (a === '--sql-batch') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --sql-batch requires a file path.');
      args.sqlBatches.push(next);
      args.noHistoricalSql = false;
    } else if (a === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --out requires a file path.');
      args.out = next;
    } else if (a === '--limit') {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n > 0) args.limit = Math.floor(n);
      else throw new Error('Flag --limit requires a positive number.');
    } else {
      throw new Error(`Unsupported argument: ${a}`);
    }
  }
  if (args.liveValhalla && !args.liveOsrm) throw new Error('--live-valhalla requires --live-osrm');
  return args;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normTitle(value) {
  return String(value ?? '')
    .replace(/\u00a0/g, ' ')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Loose key for catching near-duplicate route titles across queue & live DB
 * (e.g., "Cat and Fiddle (A537, Buxton to Macclesfield)" vs "Cat and Fiddle (Buxton to Macclesfield)").
 */
function coreTitleKey(value) {
  return normTitle(value)
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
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

function isEndpointDup(aStart, aEnd, bStart, bEnd, maxMeters = DUP_ENDPOINT_METERS) {
  if (!isValidLatLng(aStart) || !isValidLatLng(aEnd) || !isValidLatLng(bStart) || !isValidLatLng(bEnd)) {
    return false;
  }
  const fwd = haversineMeters(aStart, bStart) <= maxMeters && haversineMeters(aEnd, bEnd) <= maxMeters;
  const rev = haversineMeters(aStart, bEnd) <= maxMeters && haversineMeters(aEnd, bStart) <= maxMeters;
  return fwd || rev;
}

function hasRiderSource(sources) {
  if (!Array.isArray(sources)) return false;
  return sources.some((url) => {
    if (typeof url === 'string' && NEVADA_MOTORCYCLE_GUIDE.test(url)) return true;
    if (EXACT_RIDER_SOURCES.has(url)) return true;
    try {
      const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
      return MOTORCYCLE_RIDER_DOMAINS.some((d) => host === d || host.endsWith(`.${d}`));
    } catch {
      return false;
    }
  });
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

function createIndexBucket() {
  return {
    exactTitles: new Map(),
    coreTitles: new Map(),
    endpoints: [],
    ids: new Set(),
    duplicateIds: new Set(),
    seenKeys: new Set(),
    count: 0,
  };
}

function sanitizeIndexEntry(raw, fallbackSource = null) {
  const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : null;
  const title = String(raw?.title ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  const state = typeof raw?.state === 'string' && raw.state.trim() ? raw.state.trim().toUpperCase() : null;
  const start = isValidLatLng(raw?.start) ? { lat: Number(raw.start.lat), lng: Number(raw.start.lng) } : null;
  const end = isValidLatLng(raw?.end) ? { lat: Number(raw.end.lat), lng: Number(raw.end.lng) } : null;
  const source = typeof raw?.source === 'string' && raw.source.trim() ? raw.source.trim() : fallbackSource;
  return { source, id, title, state, start, end };
}

function addIndexEntry(bucket, rawEntry, { requireId = false, forceNullId = false } = {}) {
  const entry = sanitizeIndexEntry(rawEntry);
  if (forceNullId) entry.id = null;
  if (!entry.title) return false;
  if (requireId && !entry.id) return false;

  if (entry.id) {
    if (bucket.ids.has(entry.id)) {
      bucket.duplicateIds.add(entry.id);
    } else {
      bucket.ids.add(entry.id);
    }
  }

  const exact = normTitle(entry.title);
  const dedupeKey = `${entry.id ?? ''}\u0000${entry.source ?? ''}\u0000${exact}`;
  if (bucket.seenKeys.has(dedupeKey)) return false;
  bucket.seenKeys.add(dedupeKey);
  bucket.count += 1;

  if (exact) {
    const arr = bucket.exactTitles.get(exact) ?? [];
    arr.push(entry);
    bucket.exactTitles.set(exact, arr);
  }
  const core = coreTitleKey(entry.title);
  if (core && core.length >= 6) {
    const arr = bucket.coreTitles.get(core) ?? [];
    arr.push(entry);
    bucket.coreTitles.set(core, arr);
  }
  if (entry.start && entry.end) {
    bucket.endpoints.push(entry);
  }
  return true;
}

function buildExistingIndex({
  liveRows = [],
  baselineRows = [],
  sqlDraftRows = [],
  hasCompleteLiveIndex = false,
  liveIndexMeta = null,
} = {}) {
  const production = createIndexBucket();
  const historicalBaseline = createIndexBucket();
  const historicalSql = createIndexBucket();

  for (const row of liveRows) {
    addIndexEntry(production, row, { requireId: true });
  }
  for (const row of baselineRows) {
    addIndexEntry(historicalBaseline, row, { requireId: false });
  }
  for (const row of sqlDraftRows) {
    // Historical SQL drafts never carry production IDs.
    addIndexEntry(historicalSql, row, { requireId: false, forceNullId: true });
  }

  return {
    production,
    historicalBaseline,
    historicalSql,
    hasCompleteLiveIndex: Boolean(hasCompleteLiveIndex) && production.duplicateIds.size === 0,
    liveIndexMeta,
  };
}

function parseBaselineCsvRows(csvText, sourceName = 'rm151.csv') {
  if (typeof csvText !== 'string' || !csvText.trim()) return [];
  const lines = csvText.split(/\r?\n/).filter(Boolean);
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const [id, title, wpRaw] = parseCsvLine(lines[i]);
    let wps = [];
    try {
      wps = JSON.parse(wpRaw || '[]');
    } catch {
      wps = [];
    }
    rows.push({
      source: sourceName,
      id: typeof id === 'string' && id.trim() ? id.trim() : null,
      title: title ?? '',
      state: null,
      start: isValidLatLng(wps[0]) ? wps[0] : null,
      end: isValidLatLng(wps[wps.length - 1]) ? wps[wps.length - 1] : null,
    });
  }
  return rows;
}

function parseSqlDraftRows(sqlText, sourceName = 'historical.sql') {
  if (typeof sqlText !== 'string' || !sqlText.trim()) return [];
  const m = sqlText.match(/v_payload\s+jsonb\s*:=\s*\$([a-zA-Z0-9_]*)\$([\s\S]*?)\$\1\$::jsonb/);
  if (!m) return [];
  try {
    const parsed = JSON.parse(m[2]);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((r) => r && typeof r === 'object' && typeof r.title === 'string' && r.title.trim())
      .map((r) => ({
        source: sourceName,
        id: null,
        title: r.title,
        state:
          typeof r.state === 'string'
            ? r.state.toUpperCase()
            : typeof r.details?.state === 'string'
              ? r.details.state.toUpperCase()
              : null,
        start: isValidLatLng(r.start) ? { lat: r.start.lat, lng: r.start.lng } : null,
        end: isValidLatLng(r.end) ? { lat: r.end.lat, lng: r.end.lng } : null,
      }));
  } catch {
    return [];
  }
}

function extractLiveIndexFromData(data, sourceLabel = 'live_reconcile') {
  const indexObj =
    data && typeof data === 'object' && Array.isArray(data.routes)
      ? data
      : data?.liveIndex && typeof data.liveIndex === 'object' && Array.isArray(data.liveIndex.routes)
        ? data.liveIndex
        : data?.liveSummary?.liveIndex &&
            typeof data.liveSummary.liveIndex === 'object' &&
            Array.isArray(data.liveSummary.liveIndex.routes)
          ? data.liveSummary.liveIndex
          : null;

  if (indexObj) {
    const rows = [];
    let skippedInvalidCount = 0;
    for (const item of indexObj.routes) {
      const id = typeof item?.id === 'string' ? item.id.trim() : '';
      const title = typeof item?.title === 'string' ? item.title.trim() : '';
      if (!id || !title) {
        skippedInvalidCount += 1;
        continue;
      }
      rows.push({
        source: indexObj.source || sourceLabel,
        id,
        title,
        state: typeof item.state === 'string' ? item.state : null,
        start: isValidLatLng(item.start) ? { lat: item.start.lat, lng: item.start.lng } : null,
        end: isValidLatLng(item.end) ? { lat: item.end.lat, lng: item.end.lng } : null,
      });
    }
    const reportedComplete = indexObj.complete === true;
    const reportedDupCount = Number(indexObj.duplicateIdCount ?? 0);
    return {
      rows,
      complete: reportedComplete && skippedInvalidCount === 0 && reportedDupCount === 0,
      meta: {
        source: indexObj.source || sourceLabel,
        schemaVersion: indexObj.schemaVersion ?? null,
        generatedAt: indexObj.generatedAt ?? null,
        reportedComplete,
        routeCount: rows.length,
        skippedInvalidCount,
      },
    };
  }

  // Fallback for legacy reconcile reports without a derived liveIndex.
  // Explicitly marked incomplete because legacy diagnostic pools omit clean live routes.
  const ls = data?.liveSummary;
  if (ls && typeof ls === 'object') {
    const pools = [
      ls.missingRiderSrc,
      ls.staleCache,
      ls.distanceMismatches,
      ls.watchRoutes,
      ls.fr300Check,
      ls.ledgerReconciliation?.liveAdditionsNotInLocalSql?.routes,
      ls.ledgerReconciliation?.sweep329?.addedSince329,
      ls.domesticCountDiagnosis?.baselineTaggedRoutes,
    ];
    const byId = new Map();
    let skippedInvalidCount = 0;
    for (const pool of pools) {
      if (!Array.isArray(pool)) continue;
      for (const item of pool) {
        if (!item?.title) continue;
        const id = typeof item.id === 'string' ? item.id.trim() : '';
        if (!id) {
          skippedInvalidCount += 1;
          continue;
        }
        const wps = Array.isArray(item.waypoints) ? item.waypoints : [];
        const start = isValidLatLng(wps[0]) ? wps[0] : null;
        const end = isValidLatLng(wps[wps.length - 1]) ? wps[wps.length - 1] : null;
        const state = typeof item.state === 'string' ? item.state : null;
        const existingRow = byId.get(id);
        if (!existingRow) {
          byId.set(id, {
            source: 'legacy_reconcile_partial_pools',
            id,
            title: item.title,
            state,
            start,
            end,
          });
        } else {
          if (!existingRow.state && state) existingRow.state = state;
          if (!existingRow.start && start) existingRow.start = start;
          if (!existingRow.end && end) existingRow.end = end;
        }
      }
    }
    const rows = [...byId.values()];
    return {
      rows,
      complete: false,
      meta: {
        source: 'legacy_reconcile_partial_pools',
        schemaVersion: null,
        generatedAt: data.generatedAt ?? null,
        reportedComplete: false,
        routeCount: rows.length,
        skippedInvalidCount,
      },
    };
  }

  return {
    rows: [],
    complete: false,
    meta: {
      source: null,
      schemaVersion: null,
      generatedAt: null,
      reportedComplete: false,
      routeCount: 0,
      skippedInvalidCount: 0,
    },
  };
}

function loadExistingIndex(optionsOrReconcilePath) {
  const opts =
    typeof optionsOrReconcilePath === 'string' || optionsOrReconcilePath == null
      ? {
          reconcilePath: optionsOrReconcilePath ?? null,
          liveIndexPath: null,
          baselinePath: DEFAULT_BASELINE,
          sqlBatchPaths: SQL_BATCH_PATHS,
        }
      : {
          reconcilePath: optionsOrReconcilePath.reconcilePath ?? null,
          liveIndexPath: optionsOrReconcilePath.liveIndexPath ?? null,
          baselinePath: optionsOrReconcilePath.baselinePath ?? null,
          sqlBatchPaths: Array.isArray(optionsOrReconcilePath.sqlBatchPaths)
            ? optionsOrReconcilePath.sqlBatchPaths
            : [],
        };

  let liveExtracted = {
    rows: [],
    complete: false,
    meta: { source: null, schemaVersion: null, generatedAt: null, reportedComplete: false, routeCount: 0, skippedInvalidCount: 0 },
  };
  let liveIndexSourcePath = null;

  if (opts.liveIndexPath && existsSync(opts.liveIndexPath)) {
    try {
      const data = JSON.parse(readFileSync(opts.liveIndexPath, 'utf8'));
      liveExtracted = extractLiveIndexFromData(data, basename(opts.liveIndexPath));
      liveIndexSourcePath = opts.liveIndexPath;
    } catch {
      // ignore unreadable live index file
    }
  } else if (opts.reconcilePath && existsSync(opts.reconcilePath)) {
    try {
      const rec = JSON.parse(readFileSync(opts.reconcilePath, 'utf8'));
      liveExtracted = extractLiveIndexFromData(rec, basename(opts.reconcilePath));
      liveIndexSourcePath = opts.reconcilePath;
    } catch {
      // ignore unreadable reconcile report
    }
  }

  let baselineRows = [];
  let baselineLoadedPath = null;
  if (opts.baselinePath && existsSync(opts.baselinePath)) {
    try {
      baselineRows = parseBaselineCsvRows(
        readFileSync(opts.baselinePath, 'utf8'),
        basename(opts.baselinePath),
      );
      baselineLoadedPath = opts.baselinePath;
    } catch {
      baselineRows = [];
    }
  }

  const sqlDraftRows = [];
  const sqlBatchPathsLoaded = [];
  for (const sqlPath of opts.sqlBatchPaths) {
    if (!sqlPath || !existsSync(sqlPath)) continue;
    try {
      const parsed = parseSqlDraftRows(readFileSync(sqlPath, 'utf8'), basename(sqlPath));
      sqlDraftRows.push(...parsed);
      sqlBatchPathsLoaded.push(sqlPath);
    } catch {
      // ignore unreadable SQL draft file
    }
  }

  const index = buildExistingIndex({
    liveRows: liveExtracted.rows,
    baselineRows,
    sqlDraftRows,
    hasCompleteLiveIndex: liveExtracted.complete,
    liveIndexMeta: {
      ...liveExtracted.meta,
      filePath: liveIndexSourcePath,
      baselineLoadedPath,
      sqlBatchPathsLoaded,
    },
  });
  return index;
}

function dedupeMatchList(entries) {
  const seen = new Set();
  const out = [];
  for (const entry of entries) {
    const key = entry.id ? `id:${entry.id}` : `src:${entry.source ?? ''}:${normTitle(entry.title)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      source: entry.source ?? null,
      id: entry.id ?? null,
      title: entry.title,
      state: entry.state ?? null,
    });
  }
  return out;
}

function findBucketMatches(candidate, bucket) {
  const exact = dedupeMatchList(bucket.exactTitles.get(normTitle(candidate.title)) ?? []);
  const core =
    exact.length === 0
      ? dedupeMatchList(bucket.coreTitles.get(coreTitleKey(candidate.title)) ?? [])
      : [];
  const endpoint =
    candidate.start && candidate.end
      ? dedupeMatchList(
          bucket.endpoints.filter((e) => isEndpointDup(candidate.start, candidate.end, e.start, e.end)),
        )
      : [];
  return { exact, core, endpoint };
}

function uniqueSortedIds(matches) {
  return [...new Set(matches.map((m) => m.id).filter((id) => typeof id === 'string' && id.trim()))].sort();
}

function resolveCandidateStatus({ blockers, warnings, productionExactCount }) {
  if (blockers.length > 0) return 'rejected';
  if (productionExactCount > 0) return 'duplicate_already_live';
  if (warnings.length === 0) return 'ready';
  return 'needs_review';
}

function hasExcessivePathGap(path) {
  return path.some((point, i) => i > 0 &&
    haversineMeters(path[i - 1], point) > PATH_AUDIT_EXCESSIVE_GAP_KM * 1000);
}

function evaluateCandidateOffline(candidate, existing) {
  const blockers = [];
  const warnings = [];
  const isIntl = Boolean(candidate.state && INTL_CODES.has(candidate.state));
  const minPhotos = isIntl ? 1 : 2;

  if (!String(candidate.title ?? '').trim()) blockers.push('missing_title');
  if (!candidate.state) warnings.push('missing_state');
  if (candidate.publicationHold != null) warnings.push('publication_hold');

  for (const pat of BANNED_ACCESS_RE) {
    if (pat.re.test(candidate.title)) blockers.push(`banned_access:${pat.label}`);
  }

  if (candidate.state === 'CN') {
    const title = normTitle(candidate.title);
    if (/\bhangzhou\b/.test(title) && /\bwest lake\b/.test(title) && /\blongjing\b/.test(title)) {
      blockers.push('banned_access:cn_hangzhou_west_lake_longjing');
    }
    // The draft may use ordinary roads. Confirm the track avoids restricted expressways.
    if (/\bwulingyuan\b/.test(title) && /\bfenghuang\b/.test(title)) {
      warnings.push('motorcycle_access_review:cn_hunan_expressways');
    }
  }

  if (!existing.hasCompleteLiveIndex) {
    warnings.push(existing.production.count === 0 ? 'live_index_missing' : 'live_index_incomplete');
  }

  const productionMatches = findBucketMatches(candidate, existing.production);
  const historicalBaselineMatches = findBucketMatches(candidate, existing.historicalBaseline);
  const historicalSqlMatches = findBucketMatches(candidate, existing.historicalSql);

  for (const hit of productionMatches.exact) {
    warnings.push(`production_duplicate_exact:${hit.id}:${hit.title}`);
  }
  for (const hit of productionMatches.core) {
    warnings.push(`production_possible_match:${hit.id}:${hit.title}`);
  }
  for (const hit of productionMatches.endpoint) {
    warnings.push(`production_endpoint_duplicate_100m:${hit.id}:${hit.title}`);
  }

  for (const hit of historicalBaselineMatches.exact) {
    warnings.push(`historical_baseline_exact:${hit.id ?? hit.source}:${hit.title}`);
  }
  for (const hit of historicalBaselineMatches.core) {
    warnings.push(`historical_baseline_core:${hit.id ?? hit.source}:${hit.title}`);
  }
  for (const hit of historicalBaselineMatches.endpoint) {
    warnings.push(`historical_baseline_endpoint_100m:${hit.id ?? hit.source}:${hit.title}`);
  }

  for (const hit of historicalSqlMatches.exact) {
    warnings.push(`historical_sql_draft_exact:${hit.source}:${hit.title}`);
  }
  for (const hit of historicalSqlMatches.core) {
    warnings.push(`historical_sql_draft_core:${hit.source}:${hit.title}`);
  }
  for (const hit of historicalSqlMatches.endpoint) {
    warnings.push(`historical_sql_draft_endpoint_100m:${hit.source}:${hit.title}`);
  }

  const riderSourcePresent = hasRiderSource(candidate.sources);
  if (!isIntl && !riderSourcePresent) {
    blockers.push('missing_motorcycle_rider_source');
  } else if (isIntl && !riderSourcePresent) {
    warnings.push('missing_motorcycle_rider_source_intl');
  }

  const photoUrls = [
    ...(Array.isArray(candidate.photos)
      ? candidate.photos.map((p) => (typeof p === 'string' ? p : p?.sourcePage ?? p?.url ?? ''))
      : []),
    ...(Array.isArray(candidate.commonsPages) ? candidate.commonsPages : []),
  ].filter(Boolean);

  for (const url of photoUrls) {
    for (const re of BAD_PHOTO_RE) {
      if (re.test(url)) blockers.push('known_irrelevant_photo');
    }
  }

  if (photoUrls.length < minPhotos) {
    warnings.push(`needs_more_photos:${photoUrls.length}/${minPhotos}`);
  }

  const waypoints =
    Array.isArray(candidate.waypoints) && candidate.waypoints.length >= 2
      ? candidate.waypoints
      : candidate.start && candidate.end
        ? [candidate.start, ...(Array.isArray(candidate.via) ? candidate.via : []), candidate.end]
        : [];
  if (waypoints.length < 2) {
    warnings.push('missing_verified_waypoints');
  }

  const encoded = candidate.roadCache?.polyline;
  if (encoded != null) {
    const path = decodePolyline5(encoded);
    if (path.length < 2) {
      warnings.push('invalid_road_cache_polyline');
    } else {
      if (hasExcessivePathGap(path)) warnings.push('road_cache_excessive_path_gap');
      const endpoints = [
        ['start', candidate.start ?? waypoints[0], path[0]],
        ['end', candidate.end ?? waypoints.at(-1), path.at(-1)],
      ];
      for (const [side, declared, cached] of endpoints) {
        if (!isValidLatLng(declared)) continue;
        const meters = haversineMeters(declared, cached);
        if (meters > MAX_CACHE_ENDPOINT_METERS) {
          warnings.push(`road_cache_${side}_offset_m:${Math.round(meters)}`);
        }
      }
    }
  }

  const hasHistoricalSqlDraftHit =
    historicalSqlMatches.exact.length > 0 ||
    historicalSqlMatches.core.length > 0 ||
    historicalSqlMatches.endpoint.length > 0;
  const hasHistoricalBaselineHit =
    historicalBaselineMatches.exact.length > 0 ||
    historicalBaselineMatches.core.length > 0 ||
    historicalBaselineMatches.endpoint.length > 0;

  const productionDuplicateIds = uniqueSortedIds(productionMatches.exact);
  const productionEndpointMatchIds = uniqueSortedIds(productionMatches.endpoint);
  const productionPossibleMatchIds = uniqueSortedIds(productionMatches.core);

  const matchClassification =
    productionMatches.exact.length > 0
      ? 'production_duplicate'
      : productionMatches.endpoint.length > 0
        ? 'production_endpoint_candidate'
        : productionMatches.core.length > 0
          ? 'production_possible_match'
          : hasHistoricalSqlDraftHit
            ? 'historical_sql_draft_only'
            : hasHistoricalBaselineHit
              ? 'historical_baseline_only'
              : 'no_existing_match';

  return {
    state: candidate.state ?? 'UNSET',
    title: candidate.title,
    status: resolveCandidateStatus({
      blockers,
      warnings,
      productionExactCount: productionMatches.exact.length,
    }),
    matchClassification,
    productionDuplicateIds,
    productionEndpointMatchIds,
    productionPossibleMatchIds,
    productionMatches,
    historicalBaselineMatches,
    historicalSqlMatches,
    hasHistoricalSqlDraftHit,
    hasHistoricalBaselineHit,
    minPhotos,
    photoRefCount: photoUrls.length,
    hasRiderSource: riderSourcePresent,
    waypointCount: waypoints.length,
    blockers,
    warnings,
    _photoUrls: photoUrls,
    _waypoints: waypoints,
  };
}

function normalizeCandidateList(raw, defaultState = null) {
  if (Array.isArray(raw)) {
    return raw.map((item) => ({
      state: (item.state ?? defaultState ?? '').toUpperCase() || null,
      title: item.title ?? '',
      highway: item.highway ?? item.details?.highway ?? null,
      ...(item.timing ? { timing: item.timing, durationMinutes: item.durationMinutes } : {}),
      publicationHold: item.publicationHold ?? null,
      roadCache: item.roadCache?.polyline == null ? null : { polyline: item.roadCache.polyline },
      surface: item.surface ?? null,
      difficulty: item.difficulty ?? null,
      description: item.description ?? '',
      start: isValidLatLng(item.start) ? { lat: item.start.lat, lng: item.start.lng } : null,
      end: isValidLatLng(item.end) ? { lat: item.end.lat, lng: item.end.lng } : null,
      via: Array.isArray(item.via) ? item.via.filter(isValidLatLng).map((p) => ({ lat: p.lat, lng: p.lng })) : [],
      waypoints: Array.isArray(item.waypoints)
        ? item.waypoints.filter(isValidLatLng).map((p) => ({ lat: p.lat, lng: p.lng }))
        : [],
      sources: Array.isArray(item.sources) ? item.sources : [],
      photos: Array.isArray(item.photos) ? item.photos : [],
      commonsPages: Array.isArray(item.commonsPages) ? item.commonsPages : [],
      accessNote: item.accessNote ?? item.seasonalCaveats ?? null,
      note: item.note ?? null,
    }));
  }

  if (raw && typeof raw === 'object' && raw.verifiedCandidatesNeedingScriptAssetAndOsrmCheck) {
    const out = [];
    for (const [cc, list] of Object.entries(raw.verifiedCandidatesNeedingScriptAssetAndOsrmCheck)) {
      if (!Array.isArray(list)) continue;
      out.push(...normalizeCandidateList(list, cc));
    }
    return out;
  }

  throw new Error('Unsupported candidate JSON shape. Expected array or research-queue object.');
}

function extractCommonsTitle(rawRef) {
  const s = String(rawRef ?? '').trim();
  if (!s) return null;
  if (/^File:/i.test(s)) return s;
  const upload = parseCommonsUploadUrl(s);
  if (upload.ok) return upload.title;
  try {
    const u = new URL(s);
    if (u.hostname.toLowerCase() === 'commons.wikimedia.org' && u.pathname.startsWith('/wiki/')) {
      const title = decodeURIComponent(u.pathname.slice('/wiki/'.length));
      if (/^File:/i.test(title)) return title;
    }
  } catch {
    return null;
  }
  return null;
}

function commonsGeotag(page, metadata) {
  function decimal(value) {
    if (typeof value === 'number') return value;
    if (typeof value !== 'string' || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) return null;
    return Number(value);
  }
  // Use complete coordinate pairs only. Some files have no GPS metadata.
  const primary = page.coordinates?.[0];
  for (const [latitude, longitude] of [
    [metadata?.GPSLatitude?.value, metadata?.GPSLongitude?.value],
    [primary?.lat, primary?.lon],
  ]) {
    const point = { lat: decimal(latitude), lng: decimal(longitude) };
    if (isValidLatLng(point)) return point;
  }
  return null;
}

function checkPhotoDistances(checks, polyline, warnings) {
  const path = polyline ? decodePolyline5(polyline) : [];
  return checks.map(({ geotag, ...photo }) => {
    if (!geotag || path.length < 2) return { ...photo, routeDistanceMeters: null };
    let nearest = Infinity;
    for (let i = 1; i < path.length; i++) {
      const { distanceMeters } = projectPointToSegment(geotag, path[i - 1], path[i]);
      nearest = Math.min(nearest, distanceMeters);
    }
    // Round up so the report and warning agree even just beyond the threshold.
    const routeDistanceMeters = Math.ceil(nearest);
    // A distant viewpoint may still show the road. Require human review only.
    if (nearest > PHOTO_REVIEW_METERS) {
      warnings.push(`commons_photo_over_5km:${photo.title}:${routeDistanceMeters}m`);
    }
    return { ...photo, routeDistanceMeters };
  });
}

async function checkCommonsFile(fileTitle, fetchImpl) {
  const url = new URL('https://commons.wikimedia.org/w/api.php');
  url.searchParams.set('action', 'query');
  url.searchParams.set('format', 'json');
  url.searchParams.set('titles', fileTitle);
  url.searchParams.set('prop', 'imageinfo|coordinates');
  url.searchParams.set('iiprop', 'url|size|mime|extmetadata');

  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    return { title: fileTitle, ok: false, reason: `http_${res.status}` };
  }
  const data = await res.json();
  const pages = Object.values(data?.query?.pages ?? {});
  const page = pages[0];
  if (!page || Object.prototype.hasOwnProperty.call(page, 'missing')) {
    return { title: fileTitle, ok: false, reason: 'page_missing' };
  }
  const info = Array.isArray(page.imageinfo) ? page.imageinfo[0] : null;
  if (!info) return { title: fileTitle, ok: false, reason: 'no_imageinfo' };

  const mime = String(info.mime ?? '').toLowerCase();
  const width = Number(info.width ?? 0);
  const height = Number(info.height ?? 0);
  const fileKey = fileTitle.slice('File:'.length).trim().replace(/\s+/g, '_');
  const { credit, issues: creditIssues } = normalizeExtMetadata(fileKey, info);
  const issues = creditIssues.map(issue => issue.code);
  const license = credit?.license ?? null;
  if (!ALLOWED_IMAGE_MIME.has(mime)) issues.push(`disallowed_mime:${mime || 'missing'}`);
  if (width < MIN_PHOTO_WIDTH) issues.push(`width_below_${MIN_PHOTO_WIDTH}:${width}`);
  if (width <= height) issues.push(`not_landscape:${width}x${height}`);
  if (credit && (DISALLOWED_LICENSE_RE.test(license) || !ALLOWED_LICENSE_RE.test(license))) {
    issues.push(`license_unverified:${license || 'missing'}`);
  }
  if (/The_Coasting_Pilot|Barbed_wire_\(21583514911\)|high_altitude-low_opening_student_pulls_his_rip_cord/i.test(fileTitle)) {
    issues.push('known_irrelevant_photo');
  }

  return {
    title: page.title ?? fileTitle,
    geotag: commonsGeotag(page, info.extmetadata),
    url: info.url ?? null,
    mime,
    width,
    height,
    license,
    licenseUrl: credit?.licenseUrl ?? null,
    artist: credit?.author ?? null,
    ok: Boolean(credit) && issues.length === 0,
    issues,
  };
}

function maneuverPoint(step) {
  const location = step?.maneuver?.location;
  if (!Array.isArray(location) || location.length !== 2) return null;
  const point = { lng: location[0], lat: location[1] };
  return isValidLatLng(point) ? point : null;
}

function reversesAtVia(before, after) {
  // Ignore zero-distance arrival/departure markers, but never skip a short moving step.
  const moving = step => step?.distance !== 0;
  const last = before.findLastIndex(moving);
  const first = after.findIndex(moving);
  if (last < 0 || first < 0) return false;
  for (const step of [before[last], after[first]]) {
    if (!Number.isFinite(step.distance) || step.distance < 500) return false;
  }
  const outboundStart = maneuverPoint(before[last]);
  const outboundEnd = maneuverPoint(before[last + 1]);
  const returnStart = maneuverPoint(after[first]);
  const returnEnd = maneuverPoint(after[first + 1]);
  if (!outboundStart || !outboundEnd || !returnStart || !returnEnd) return false;
  return haversineMeters(outboundStart, returnEnd) <= 30 &&
    haversineMeters(outboundEnd, returnStart) <= 30;
}

function domesticHighwayRef(label, state) {
  if (!DOMESTIC_HIGHWAY_STATES.has(state) || typeof label !== 'string') return null;
  // Require the entire label to identify one highway. Preserve suffixes such as US 89A.
  const match = /^(I|[A-Z]{2})\s*-?\s*(\d+[A-Z]?)$/.exec(label.trim().toUpperCase());
  if (!match || (!US_POSTAL.includes(match[1]) && !['I', 'SR', 'US'].includes(match[1]))) return null;
  // OSRM uses generic state-route references such as SR 278 for NV-278.
  return `${match[1] === 'SR' ? state.replace(/^US-/, '') : match[1]}-${match[2]}`;
}

function domesticHighwayRefs(label, state) {
  if (typeof label !== 'string') return null;
  // Slashes list itinerary roads. Semicolons denote concurrent refs on an OSRM step only.
  const refs = label.split('/').map(token => domesticHighwayRef(token, state));
  return refs.every(Boolean) ? new Set(refs) : null;
}

async function checkOsrmRoute(waypoints, state, highway, fetchImpl) {
  const coords = waypoints.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');
  const url = new URL(`https://router.project-osrm.org/route/v1/driving/${coords}`);
  url.searchParams.set('overview', 'full');
  url.searchParams.set('geometries', 'polyline');
  url.searchParams.set('steps', 'true');

  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
    redirect: 'error',
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    return { ok: false, reason: `http_${res.status}` };
  }
  const data = await res.json();
  if (data?.code !== 'Ok') {
    return { ok: false, reason: `osrm_${data?.code ?? 'no_route'}` };
  }
  if (!Array.isArray(data.routes) || !data.routes[0]) return { ok: false, issues: ['missing_route'] };
  const route = data.routes[0];
  const path = decodePolyline5(route.geometry);
  const issues = [];
  if (path.length < 2 || !path.some(p => p.lat !== path[0].lat || p.lng !== path[0].lng)) {
    return { ok: false, issues: ['invalid_geometry'] };
  }

  if (hasExcessivePathGap(path)) issues.push('excessive_path_gap');

  const distanceKm = Number.isFinite(route.distance) ? Number((route.distance / 1000).toFixed(2)) : null;
  const durationMinutes = Number.isFinite(route.duration) ? Math.round(route.duration / 60) : null;
  if (!(distanceKm > 0) || !(durationMinutes > 0)) {
    return { ok: false, issues: ['invalid_route_metrics'], polyline: route.geometry };
  }

  if (!Array.isArray(data.waypoints) || data.waypoints.length !== waypoints.length) {
    return { ok: false, issues: ['invalid_snap_count'], polyline: route.geometry };
  }
  let maxSnapMeters = 0;
  let vertex = 0;
  for (const [i, snap] of data.waypoints.entries()) {
    const location = snap?.location;
    const point = { lat: location?.[1], lng: location?.[0] };
    if (!Array.isArray(location) || location.length !== 2 || !isValidLatLng(point) ||
        !Number.isFinite(snap.distance) || snap.distance < 0) {
      return { ok: false, issues: [`invalid_snap:${i}`], polyline: route.geometry };
    }
    maxSnapMeters = Math.max(maxSnapMeters, snap.distance, haversineMeters(waypoints[i], point));

    // Full OSRM geometry includes the snapped leg boundaries. Allow polyline5 rounding.
    if (i === waypoints.length - 1) vertex = path.length - 1;
    else if (i > 0) {
      while (vertex < path.length && haversineMeters(path[vertex], point) > 2) vertex++;
    }
    if (!path[vertex] || haversineMeters(path[vertex], point) > 2) {
      issues.push(`geometry_snap_mismatch:${i}`);
    }
  }

  const accessReview = new Set();
  let uTurns = 0;
  if (!Array.isArray(route.legs) || route.legs.length !== waypoints.length - 1 ||
      route.legs.some(leg => !Array.isArray(leg?.steps) || !leg.steps.length)) {
    return { ok: false, issues: ['missing_route_steps'], polyline: route.geometry };
  }
  const refDist = new Map();
  const expectedRefs = domesticHighwayRefs(highway, state);
  const missingRefs = new Set(expectedRefs);
  let matchedMeters = 0;
  let totalStepMeters = 0;
  let pavedHwyMeters = 0;
  const hwyRefRe = /^(I[\s-]\d+|US[\s-]\d+|AZ[\s-]\d+|CA[\s-]\d+|UT[\s-]\d+|NV[\s-]\d+|CO[\s-]\d+|NM[\s-]\d+)/i;

  for (const leg of route.legs) {
    for (const step of leg.steps) {
      if (!step?.maneuver || typeof step.maneuver.type !== 'string') {
        return { ok: false, issues: ['invalid_route_step'], polyline: route.geometry };
      }
      if (step.maneuver.modifier === 'uturn' || step.maneuver.type === 'uturn') uTurns++;
      // The driving profile cannot establish whether motorcycles may use these segments.
      if (step.mode === 'ferry') accessReview.add('ferry');
      // Turkish motorway steps can omit classes even on a signed route such as O-32; E881.
      if (state === 'TR' && (
        /(?:^|;)\s*O-\d+\s*(?:;|$)/i.test(step.ref ?? '') ||
        /(?:^|[^\p{L}\p{N}_])otoyolu(?:$|[^\p{L}\p{N}_])/iu.test(step.name ?? '')
      )) accessReview.add('motorway');
      if (state === 'NL' && /(?:^|;)\s*A\d+\s*(?:;|$)/i.test(step.ref ?? '')) {
        accessReview.add('motorway');
      }
      // Chinese provincial and national road numbers alone do not establish expressway use.
      if (state === 'CN' && /高速|expressway/i.test(step.name ?? '')) {
        accessReview.add('motorway');
      }
      if (Array.isArray(step.intersections)) {
        for (const intersection of step.intersections) {
          if (!Array.isArray(intersection?.classes)) continue;
          for (const roadClass of intersection.classes) {
            if (OSRM_ACCESS_CLASSES.has(roadClass)) accessReview.add(roadClass);
          }
        }
      }
      const dist = Number(step.distance ?? 0);
      if (expectedRefs && dist > 0 && typeof step.ref === 'string') {
        let matched = false;
        for (const token of step.ref.split(';')) {
          const ref = domesticHighwayRef(token, state);
          if (!expectedRefs.has(ref)) continue;
          missingRefs.delete(ref);
          matched = true;
        }
        if (matched) matchedMeters += dist;
      }
      totalStepMeters += dist;
      const ref = String(step.ref ?? step.name ?? '').trim();
      if (ref) {
        refDist.set(ref, (refDist.get(ref) ?? 0) + dist);
        if (hwyRefRe.test(ref)) pavedHwyMeters += dist;
      }
    }
  }

  const topRefs = [...refDist.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([ref, m]) => ({ ref, km: Number((m / 1000).toFixed(2)) }));

  for (const flag of [...accessReview].sort()) issues.push(`motorcycle_access_review:${flag}`);
  const highwayCoverage = expectedRefs ? {
    ref: [...expectedRefs].join(' / '),
    ...(expectedRefs.size > 1 ? { missingRefs: [...missingRefs] } : {}),
    matchedMeters,
    totalStepMeters,
    share: totalStepMeters > 0 ? matchedMeters / totalStepMeters : null,
  } : null;
  if (highwayCoverage && (missingRefs.size || !(highwayCoverage.share >= 0.75))) {
    issues.push(`highway_coverage_review:${highwayCoverage.ref}`);
  }
  const extremeDetour = evaluateExtremeDetour(waypoints, route.distance, haversineMeters);
  if (extremeDetour.flag) {
    issues.push(extremeDetour.flag);
  }
  // OSRM may start a new leg without marking a U-turn at the via point.
  for (let i = 1; i < route.legs.length; i++) {
    if (reversesAtVia(route.legs[i - 1].steps, route.legs[i].steps)) {
      issues.push(`via_backtrack_review:${i}`);
    }
  }
  if (uTurns) issues.push(`uturns:${uTurns}`);
  if (maxSnapMeters > MAX_OSRM_SNAP_METERS) {
    issues.push(`snap_exceeds_${MAX_OSRM_SNAP_METERS}m:${Math.ceil(maxSnapMeters)}m`);
  }

  return {
    ok: issues.length === 0,
    distanceKm,
    durationMinutes,
    polyline: route.geometry,
    uTurns,
    maxSnapMeters: Math.ceil(maxSnapMeters),
    highwayCoverage,
    pavedHwyShare: totalStepMeters > 0 ? Number((pavedHwyMeters / totalStepMeters).toFixed(3)) : 0,
    topRefs,
    issues,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!existsSync(args.input)) {
    throw new Error(`Input file not found: ${args.input}`);
  }
  const rawInput = JSON.parse(readFileSync(args.input, 'utf8'));
  const candidates = normalizeCandidateList(rawInput).slice(0, args.limit);
  const existing = loadExistingIndex({
    reconcilePath: args.reconcile,
    liveIndexPath: args.liveIndex,
    baselinePath: args.noBaseline ? null : args.baseline,
    sqlBatchPaths: args.noHistoricalSql
      ? []
      : args.sqlBatches.length > 0
        ? args.sqlBatches
        : SQL_BATCH_PATHS,
  });

  const { results, commonsRequests, osrmRequests, valhallaRequests } = await validateCandidates(candidates, existing, args);
  writeReport(args, existing, results, commonsRequests, osrmRequests, rawInput, valhallaRequests);
}

async function validateCandidates(candidates, existing, args, fetchImpl = fetch) {
  const results = [];
  let commonsRequests = 0;
  let osrmRequests = 0;
  let valhallaRequests = 0;

  for (const c of candidates) {
    const evaluated = evaluateCandidateOffline(c, existing);
    const { _photoUrls: photoUrls, _waypoints: waypoints, ...baseResult } = evaluated;
    const warnings = [...baseResult.warnings];
    const blockers = [...baseResult.blockers];
    const minPhotos = baseResult.minPhotos;

    let commonsChecks = [];
    if (args.liveCommons) {
      const titles = [...new Set(photoUrls.map(extractCommonsTitle).filter(Boolean))];
      for (const title of titles) {
        if (commonsRequests > 0) await sleep(COMMONS_DELAY_MS);
        commonsRequests += 1;
        try {
          const check = await checkCommonsFile(title, fetchImpl);
          commonsChecks.push(check);
          if (!check.ok) warnings.push(`commons_issue:${title}:${(check.issues ?? [check.reason]).join(',')}`);
        } catch (err) {
          commonsChecks.push({ title, ok: false, reason: err.message });
          warnings.push(`commons_error:${title}`);
        }
      }
      const verifiedPhotoCount = commonsChecks.filter((x) => x.ok).length;
      if (verifiedPhotoCount < minPhotos) {
        warnings.push(`commons_verified_below_min:${verifiedPhotoCount}/${minPhotos}`);
      }
    }

    let osrmCheck = null;
    let polyline = null;
    if (args.liveOsrm && waypoints.length >= 2) {
      if (osrmRequests > 0) await sleep(OSRM_DELAY_MS);
      osrmRequests += 1;
      try {
        ({ polyline = null, ...osrmCheck } = await checkOsrmRoute(waypoints, c.state, c.highway ?? c.details?.highway, fetchImpl));
        if (!osrmCheck.ok) {
          for (const issue of osrmCheck.issues ?? [osrmCheck.reason]) {
            // Incomplete road references and access signals need review even when geometry is valid.
            const review = issue.startsWith('uturns:') || issue.startsWith('motorcycle_access_review:') ||
              issue.startsWith('highway_coverage_review:') || issue.startsWith('via_backtrack_review:') ||
              issue.startsWith('extreme_detour_review:');
            const target = review || !osrmCheck.issues ? warnings : blockers;
            target.push(`osrm_issue:${issue}`);
          }
        }
      } catch (err) {
        osrmCheck = { ok: false, reason: err.message };
        warnings.push('osrm_error');
      }
    }

    let timingCheck;
    if (c.timing) {
      if (!args.liveValhalla || !osrmCheck?.ok || c.timing.provider !== 'valhalla' ||
          c.timing.osrmMinutes !== osrmCheck.durationMinutes) {
        blockers.push('independent_timing_required');
      } else {
        if (valhallaRequests++) await sleep(OSRM_DELAY_MS);
        try {
          timingCheck = await fetchValhallaTiming(waypoints, polyline, osrmCheck.distanceKm, fetchImpl);
          if (timingCheck.durationMinutes !== c.durationMinutes) blockers.push('independent_timing_changed');
        } catch (error) {
          blockers.push('independent_timing_failed:' + error.message);
        }
      }
    }

    if (commonsChecks.length) commonsChecks = checkPhotoDistances(commonsChecks, polyline, warnings);

    const status = resolveCandidateStatus({
      blockers,
      warnings,
      productionExactCount: baseResult.productionMatches.exact.length,
    });

    results.push({
      ...baseResult,
      status,
      blockers,
      warnings,
      ...(args.liveCommons ? { commonsChecks } : {}),
      // The corridor validator accepts the report's results array directly.
      ...(args.liveOsrm ? { osrmCheck, polyline } : {}),
      ...(timingCheck ? { timingCheck } : {}),
    });
  }

  return { results, commonsRequests, osrmRequests, ...(args.liveValhalla ? { valhallaRequests } : {}) };
}

function writeReport(args, existing, results, commonsRequests, osrmRequests, rawInput, valhallaRequests) {
  const counts = {};
  const uniqueProductionIdsMatched = new Set();
  const matchSummary = {
    productionExactCount: 0,
    productionEndpointOnlyCount: 0,
    productionCoreOnlyCount: 0,
    historicalSqlDraftOnlyCount: 0,
    historicalSqlDraftTotalCount: 0,
    historicalBaselineOnlyCount: 0,
    noExistingMatchCount: 0,
    uniqueProductionIdsMatched: [],
  };

  for (const r of results) {
    counts[r.status] = (counts[r.status] ?? 0) + 1;
    if (r.hasHistoricalSqlDraftHit) matchSummary.historicalSqlDraftTotalCount += 1;
    for (const id of r.productionDuplicateIds) uniqueProductionIdsMatched.add(id);
    if (r.matchClassification === 'production_duplicate') matchSummary.productionExactCount += 1;
    else if (r.matchClassification === 'production_endpoint_candidate') matchSummary.productionEndpointOnlyCount += 1;
    else if (r.matchClassification === 'production_possible_match') matchSummary.productionCoreOnlyCount += 1;
    else if (r.matchClassification === 'historical_sql_draft_only') matchSummary.historicalSqlDraftOnlyCount += 1;
    else if (r.matchClassification === 'historical_baseline_only') matchSummary.historicalBaselineOnlyCount += 1;
    else matchSummary.noExistingMatchCount += 1;
  }
  matchSummary.uniqueProductionIdsMatched = [...uniqueProductionIdsMatched].sort();

  const report = {
    generatedAt: new Date().toISOString(),
    inputSha256: createHash('sha256').update(JSON.stringify(rawInput)).digest('hex'),
    mode: args.liveCommons || args.liveOsrm ? 'live_public_checks' : 'offline',
    inputPath: args.input,
    reconcilePath: args.reconcile && existsSync(args.reconcile) ? args.reconcile : null,
    liveIndexPath: args.liveIndex && existsSync(args.liveIndex) ? args.liveIndex : null,
    existingIndexSummary: {
      hasCompleteLiveIndex: existing.hasCompleteLiveIndex,
      liveIndexSource: existing.liveIndexMeta?.source ?? null,
      liveIndexFilePath: existing.liveIndexMeta?.filePath ?? null,
      liveIndexCount: existing.production.count,
      liveIndexUniqueIds: existing.production.ids.size,
      liveIndexDuplicateIds: [...existing.production.duplicateIds].sort(),
      liveIndexGeneratedAt: existing.liveIndexMeta?.generatedAt ?? null,
      historicalBaselineCount: existing.historicalBaseline.count,
      historicalBaselineFilePath: existing.liveIndexMeta?.baselineLoadedPath ?? null,
      historicalSqlDraftCount: existing.historicalSql.count,
      historicalSqlBatchPathsLoaded: existing.liveIndexMeta?.sqlBatchPathsLoaded ?? [],
    },
    matchSummary,
    liveFlags: { liveCommons: args.liveCommons, liveOsrm: args.liveOsrm, ...(args.liveValhalla ? { liveValhalla: true } : {}) },
    requestsMade: { commons: commonsRequests, osrm: osrmRequests, ...(args.liveValhalla ? { valhalla: valhallaRequests } : {}) },
    totalCandidates: results.length,
    statusCounts: counts,
    results,
  };

  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(
    `Wrote ${args.out} (mode=${report.mode}, candidates=${results.length}, liveComplete=${existing.hasCompleteLiveIndex}, prodDupExact=${matchSummary.productionExactCount}, sqlDraftOnly=${matchSummary.historicalSqlDraftOnlyCount}, status=${JSON.stringify(counts)}, commons=${commonsRequests}, osrm=${osrmRequests})`,
  );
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
  buildExistingIndex,
  coreTitleKey,
  evaluateCandidateOffline,
  extractLiveIndexFromData,
  findBucketMatches,
  hasRiderSource,
  isEndpointDup,
  loadExistingIndex,
  normTitle,
  normalizeCandidateList,
  parseBaselineCsvRows,
  parseSqlDraftRows,
  validateCandidates,
};

if (isDirectExecution(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
