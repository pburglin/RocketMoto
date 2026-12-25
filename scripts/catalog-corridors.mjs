#!/usr/bin/env node
/**
 * Local offline corridor comparison for RM-001, RM-002, and RM-003.
 *
 * Compares proposed motorcycle routes against public live catalog geometry
 * without any network requests, credentials, .env files, or private rider data.
 * Detects:
 * - Exact title and alias matches (including normalized highway refs & tokens)
 * - Near-overlap corridors even when start/end endpoints differ
 * - Reversed corridors and reversed sub-corridors (monotonic along-track check)
 * - Partial containment (proposed route inside live route, or vice versa)
 * - Endpoint duplicates (100 m forward or reverse, matching existing scripts)
 *
 * Suppresses false positives from:
 * - Shared starts / trailheads that quickly diverge
 * - Brief highway crossings or junctions
 * - Distinct highway prefixes sharing a number (e.g. AZ-89A vs US-89A)
 * - Straight-line intersections when only coarse 2-point endpoints exist
 *
 * Strictly offline: zero fetch(), zero HTTP, zero external requests.
 * Excludes private/owner fields and never serializes raw polylines or notes.
 *
 * Documented commands:
 *   node scripts/catalog-corridors.mjs --help
 *   node scripts/catalog-corridors.mjs \
 *     --candidates /tmp/rm24-candidates.json \
 *     --live /tmp/rm24-live-index.json \
 *     --out /tmp/rm24-corridor-report.json
 *   node scripts/catalog-corridors.mjs \
 *     --candidates /tmp/rm24-candidates.json \
 *     --live /tmp/rm24-catalog-reconcile-live.json \
 *     --tolerance-meters 350 \
 *     --min-overlap-km 2.0 \
 *     --include-shared \
 *     --out /tmp/rm24-corridor-report.json
 *   node --test tests/catalogCorridors.test.ts
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  coreTitleKey,
  extractLiveIndexFromData,
  isEndpointDup,
  normTitle,
  normalizeCandidateList,
} from './catalog-validate-candidates.mjs';

const DEFAULT_OUT = '/tmp/rm24-corridor-report.json';
const DEFAULT_TOLERANCE_METERS = 350;
const DEFAULT_MIN_OVERLAP_KM = 2.0;
const DEFAULT_SAMPLE_SPACING_METERS = 250;
const DEFAULT_ENDPOINT_DUP_METERS = 100;

const MIN_SAMPLES = 12;
const MAX_SAMPLES = 400;
const SHORT_ROUTE_KM = 4.0;
const DIRECTION_THRESHOLD = 0.45;
const HIGH_OVERLAP_RATIO = 0.7;
const PARTIAL_CONTAINMENT_RATIO = 0.6;
const SPINE_OVERLAP_KM = 5.0;
const SPINE_MIN_COVERAGE = 0.35;
const TOKEN_JACCARD_THRESHOLD = 0.65;

const MAX_POLYLINE_LENGTH = 500_000;
const MAX_POLYLINE_POINTS = 100_000;
const MAX_VARINT_SHIFT = 35;

const EARTH_RADIUS_M = 6_371_000;
const METERS_PER_DEG_LAT = 111_320;

const GENERIC_TITLE_TOKENS = new Set([
  'the',
  'and',
  'of',
  'to',
  'via',
  'from',
  'in',
  'on',
  'at',
  'for',
  'by',
  'near',
  'with',
  'road',
  'rd',
  'highway',
  'hwy',
  'route',
  'rt',
  'rte',
  'scenic',
  'byway',
  'loop',
  'drive',
  'dr',
  'parkway',
  'pkwy',
  'pass',
  'trail',
  'corridor',
  'way',
  'historic',
  'old',
  'state',
  'county',
  'national',
  'forest',
  'backway',
  'canyon',
  'mountain',
  'mountains',
  'river',
  'lake',
  'ridge',
  'rim',
  'valley',
  'north',
  'south',
  'east',
  'west',
  'upper',
  'lower',
  'crossing',
  'spur',
]);

const CANONICAL_WORD_MAP = new Map([
  ['rd', 'road'],
  ['hwy', 'highway'],
  ['rt', 'route'],
  ['rte', 'route'],
  ['dr', 'drive'],
  ['pkwy', 'parkway'],
  ['mt', 'mount'],
  ['mtn', 'mountain'],
  ['mtns', 'mountains'],
  ['cyn', 'canyon'],
  ['nf', 'national forest'],
  ['np', 'national park'],
]);

const HIGHWAY_REF_RE =
  /\b(AZ|CA|CO|ID|MA|NL|NV|NM|OR|TR|TX|UT|WA|WY|US|SR|FR|CR|FS|I|[AN])[\s-]*(\d{1,4}[A-Z]?)\b/gi;

const USAGE_TEXT = `Usage:
  node scripts/catalog-corridors.mjs --candidates <path> --live <path> [options]

Required:
  --candidates <path>              JSON array or research-queue object of proposed routes
  --live <path>                    Public liveIndex JSON, catalog-reconcile JSON, or public route array

Options:
  --out <path>                     Output JSON report path (default: ${DEFAULT_OUT})
  --tolerance-meters <n>           Lateral corridor buffer in meters (default: ${DEFAULT_TOLERANCE_METERS})
  --min-overlap-km <n>             Minimum overlap length in km to flag (default: ${DEFAULT_MIN_OVERLAP_KM})
  --sample-spacing-meters <n>      Uniform arc-length resample spacing in meters (default: ${DEFAULT_SAMPLE_SPACING_METERS})
  --endpoint-dup-meters <n>        Forward/reverse endpoint duplicate tolerance in meters (default: ${DEFAULT_ENDPOINT_DUP_METERS})
  --include-shared                 Include suppressed shared-start / brief-junction pairs in report
  --help                           Show this help text and exit

Examples:
  node scripts/catalog-corridors.mjs \\
    --candidates /tmp/rm24-candidates.json \\
    --live /tmp/rm24-live-index.json \\
    --out /tmp/rm24-corridor-report.json

  node --test tests/catalogCorridors.test.ts
`;

function parsePositiveNumber(raw, flagName) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Flag ${flagName} requires a positive number.`);
  }
  return value;
}

function parseArgs(argv) {
  const args = {
    help: false,
    candidates: null,
    live: null,
    out: DEFAULT_OUT,
    toleranceMeters: DEFAULT_TOLERANCE_METERS,
    minOverlapKm: DEFAULT_MIN_OVERLAP_KM,
    sampleSpacingMeters: DEFAULT_SAMPLE_SPACING_METERS,
    endpointDupMeters: DEFAULT_ENDPOINT_DUP_METERS,
    includeShared: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      args.help = true;
    } else if (a === '--include-shared') {
      args.includeShared = true;
    } else if (a === '--candidates') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --candidates requires a file path.');
      args.candidates = next;
    } else if (a === '--live') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --live requires a file path.');
      args.live = next;
    } else if (a === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --out requires a file path.');
      args.out = next;
    } else if (a === '--tolerance-meters') {
      args.toleranceMeters = parsePositiveNumber(argv[++i], '--tolerance-meters');
    } else if (a === '--min-overlap-km') {
      args.minOverlapKm = parsePositiveNumber(argv[++i], '--min-overlap-km');
    } else if (a === '--sample-spacing-meters') {
      args.sampleSpacingMeters = parsePositiveNumber(argv[++i], '--sample-spacing-meters');
    } else if (a === '--endpoint-dup-meters') {
      args.endpointDupMeters = parsePositiveNumber(argv[++i], '--endpoint-dup-meters');
    } else {
      throw new Error(`Unsupported argument: ${a}`);
    }
  }

  return args;
}

function sanitizeControlChars(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function isValidLatLng(p) {
  return (
    p !== null &&
    typeof p === 'object' &&
    typeof p.lat === 'number' &&
    typeof p.lng === 'number' &&
    Number.isFinite(p.lat) &&
    Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 &&
    Math.abs(p.lng) <= 180
  );
}

function toLatLng(raw) {
  if (!raw) return null;
  if (Array.isArray(raw) && raw.length >= 2) {
    const lng = Number(raw[0]);
    const lat = Number(raw[1]);
    return isValidLatLng({ lat, lng }) ? { lat, lng } : null;
  }
  if (typeof raw === 'object') {
    if (Array.isArray(raw.coordinates) && raw.coordinates.length >= 2) {
      const lng = Number(raw.coordinates[0]);
      const lat = Number(raw.coordinates[1]);
      return isValidLatLng({ lat, lng }) ? { lat, lng } : null;
    }
    const lat = Number(raw.lat);
    const lng = Number(raw.lng);
    if (raw.lat !== undefined && raw.lng !== undefined && isValidLatLng({ lat, lng })) {
      return { lat, lng };
    }
  }
  return null;
}

function wrapDeltaLng(dLng) {
  if (dLng > 180) return dLng - 360;
  if (dLng < -180) return dLng + 360;
  return dLng;
}

function haversineMeters(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(wrapDeltaLng(b.lng - a.lng));
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(s)));
}

/**
 * Bounded Google polyline5 decoder mirroring src/lib/polyline.ts and
 * scripts/catalog-reconcile.mjs. Never throws on malformed input.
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

function dedupeConsecutivePoints(rawPoints, minGapMeters = 0.5) {
  const out = [];
  for (const pt of rawPoints) {
    if (!isValidLatLng(pt)) continue;
    if (out.length === 0 || haversineMeters(out[out.length - 1], pt) >= minGapMeters) {
      out.push({ lat: Number(pt.lat), lng: Number(pt.lng) });
    }
  }
  return out;
}

function parsePointArray(raw) {
  if (!Array.isArray(raw)) return [];
  const pts = [];
  for (const item of raw) {
    const pt = toLatLng(item);
    if (pt) pts.push(pt);
  }
  return dedupeConsecutivePoints(pts);
}

/**
 * Extracts ordered geometry points and reports the geometry source quality.
 * Distinguishes full polylines from coarse waypoint or endpoint-only pairs.
 */
function extractRouteGeometry(raw) {
  if (!raw || typeof raw !== 'object') {
    return { points: [], geometrySource: 'missing', start: null, end: null };
  }

  const startFallback = toLatLng(raw.start ?? raw.start_point);
  const endFallback = toLatLng(raw.end ?? raw.end_point);

  const decodedDirect = parsePointArray(raw.decodedGeometry);
  if (decodedDirect.length >= 2) {
    return {
      points: decodedDirect,
      geometrySource: 'polyline',
      start: startFallback ?? decodedDirect[0],
      end: endFallback ?? decodedDirect[decodedDirect.length - 1],
    };
  }

  if (typeof raw.polyline === 'string' && raw.polyline.trim()) {
    const decoded = dedupeConsecutivePoints(decodePolyline5(raw.polyline.trim()));
    if (decoded.length >= 2) {
      return {
        points: decoded,
        geometrySource: 'polyline',
        start: startFallback ?? decoded[0],
        end: endFallback ?? decoded[decoded.length - 1],
      };
    }
  }

  if (raw.geometry && typeof raw.geometry === 'object') {
    if (Array.isArray(raw.geometry)) {
      const geoPts = parsePointArray(raw.geometry);
      if (geoPts.length >= 2) {
        return {
          points: geoPts,
          geometrySource: geoPts.length > 2 ? 'geometry' : 'endpoints_only',
          start: startFallback ?? geoPts[0],
          end: endFallback ?? geoPts[geoPts.length - 1],
        };
      }
    } else if (raw.geometry.type === 'LineString' && Array.isArray(raw.geometry.coordinates)) {
      const linePts = parsePointArray(raw.geometry.coordinates);
      if (linePts.length >= 2) {
        return {
          points: linePts,
          geometrySource: linePts.length > 2 ? 'geometry' : 'endpoints_only',
          start: startFallback ?? linePts[0],
          end: endFallback ?? linePts[linePts.length - 1],
        };
      }
    }
  }

  const coordsPts = parsePointArray(raw.coordinates);
  if (coordsPts.length >= 2) {
    return {
      points: coordsPts,
      geometrySource: coordsPts.length > 2 ? 'geometry' : 'endpoints_only',
      start: startFallback ?? coordsPts[0],
      end: endFallback ?? coordsPts[coordsPts.length - 1],
    };
  }

  const wpCandidates = parsePointArray(raw.effectiveWaypoints ?? raw.waypoints);
  if (wpCandidates.length >= 2) {
    return {
      points: wpCandidates,
      geometrySource: wpCandidates.length > 2 ? 'waypoints' : 'endpoints_only',
      start: startFallback ?? wpCandidates[0],
      end: endFallback ?? wpCandidates[wpCandidates.length - 1],
    };
  }

  if (startFallback && endFallback) {
    const viaPts = parsePointArray(raw.via);
    const assembled = dedupeConsecutivePoints([startFallback, ...viaPts, endFallback]);
    if (assembled.length >= 2) {
      return {
        points: assembled,
        geometrySource: assembled.length > 2 ? 'waypoints' : 'endpoints_only',
        start: startFallback,
        end: endFallback,
      };
    }
  }

  return { points: [], geometrySource: 'missing', start: startFallback, end: endFallback };
}

function buildCumulativeMeters(points) {
  const cumM = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumM.push(cumM[i - 1] + haversineMeters(points[i - 1], points[i]));
  }
  return cumM;
}

function computeBounds(points) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLng = Infinity;
  let maxLng = -Infinity;
  for (const pt of points) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  }
  return { minLat, maxLat, minLng, maxLng };
}

function boundsCouldOverlap(a, b, toleranceMeters) {
  if (!a || !b) return false;
  const midLat = (a.minLat + a.maxLat + b.minLat + b.maxLat) / 4;
  const cosLat = Math.max(0.05, Math.cos((midLat * Math.PI) / 180));
  const latPad = toleranceMeters / METERS_PER_DEG_LAT;
  const lngPad = toleranceMeters / (METERS_PER_DEG_LAT * cosLat);
  if (a.maxLat + latPad < b.minLat || b.maxLat + latPad < a.minLat) return false;
  if (a.maxLng + lngPad < b.minLng || b.maxLng + lngPad < a.minLng) return false;
  return true;
}

function resamplePolyline(points, cumM, options = {}) {
  const spacingMeters = options.sampleSpacingMeters ?? DEFAULT_SAMPLE_SPACING_METERS;
  const minSamples = options.minSamples ?? MIN_SAMPLES;
  const maxSamples = options.maxSamples ?? MAX_SAMPLES;

  if (!Array.isArray(points) || points.length < 2) {
    return { samples: [], totalKm: 0, stepKm: 0 };
  }
  const totalM = cumM[cumM.length - 1];
  if (!Number.isFinite(totalM) || totalM <= 0) {
    return { samples: [], totalKm: 0, stepKm: 0 };
  }

  const intervals = Math.max(
    minSamples - 1,
    Math.min(maxSamples - 1, Math.round(totalM / spacingMeters)),
  );
  const stepM = totalM / intervals;
  const samples = [];
  let segIdx = 0;

  for (let i = 0; i <= intervals; i += 1) {
    const targetM = i === intervals ? totalM : i * stepM;
    while (segIdx < points.length - 2 && cumM[segIdx + 1] < targetM) {
      segIdx += 1;
    }
    const segStartM = cumM[segIdx];
    const segEndM = cumM[segIdx + 1];
    const segLen = segEndM - segStartM;
    const t = segLen > 0 ? Math.max(0, Math.min(1, (targetM - segStartM) / segLen)) : 0;
    const a = points[segIdx];
    const b = points[segIdx + 1];
    samples.push({
      lat: a.lat + t * (b.lat - a.lat),
      lng: a.lng + t * wrapDeltaLng(b.lng - a.lng),
      distM: targetM,
      frac: i / intervals,
    });
  }

  return {
    samples,
    totalKm: totalM / 1000,
    stepKm: stepM / 1000,
  };
}

function closestPointOnPolyline(point, polyline, cumM) {
  const refLatRad = (point.lat * Math.PI) / 180;
  const metersPerDegLng = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(refLatRad));
  let bestDistM = Infinity;
  let bestAlongM = 0;

  for (let i = 0; i < polyline.length - 1; i += 1) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const px = wrapDeltaLng(point.lng - a.lng) * metersPerDegLng;
    const py = (point.lat - a.lat) * METERS_PER_DEG_LAT;
    const bx = wrapDeltaLng(b.lng - a.lng) * metersPerDegLng;
    const by = (b.lat - a.lat) * METERS_PER_DEG_LAT;
    const segLenSq = bx * bx + by * by;

    let t = 0;
    let distM;
    if (segLenSq <= 1e-6) {
      distM = Math.hypot(px, py);
    } else {
      t = Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq));
      distM = Math.hypot(px - t * bx, py - t * by);
    }

    if (distM < bestDistM) {
      bestDistM = distM;
      bestAlongM = cumM[i] + t * (cumM[i + 1] - cumM[i]);
    }
  }

  return { distM: bestDistM, alongM: bestAlongM };
}

function measureDirectedOverlap(srcResampled, dstPoints, dstCumM, toleranceMeters) {
  const { samples, totalKm, stepKm } = srcResampled;
  const sampleCount = samples.length;
  const intervalCount = sampleCount - 1;

  if (intervalCount < 1 || dstPoints.length < 2) {
    return {
      coverageRatio: 0,
      overlapKm: 0,
      maxContiguousKm: 0,
      meanMatchedDistM: null,
      direction: 'unknown',
      directionScore: 0,
      runStartFrac: null,
      runEndFrac: null,
    };
  }

  const hits = new Array(sampleCount);
  let matchedSampleCount = 0;
  let matchedDistSum = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const nearest = closestPointOnPolyline(samples[i], dstPoints, dstCumM);
    const matched = nearest.distM <= toleranceMeters;
    hits[i] = { matched, distM: nearest.distM, alongM: nearest.alongM };
    if (matched) {
      matchedSampleCount += 1;
      matchedDistSum += nearest.distM;
    }
  }

  let matchedIntervals = 0;
  let curRunIntervals = 0;
  let curRunStart = 0;
  let maxRunIntervals = 0;
  let maxRunStart = null;
  let maxRunEnd = null;

  const minDirStepM = Math.max(50, Math.min(250, stepKm * 500));
  let forwardM = 0;
  let reverseM = 0;

  for (let i = 1; i < sampleCount; i += 1) {
    if (hits[i - 1].matched && hits[i].matched) {
      matchedIntervals += 1;
      if (curRunIntervals === 0) curRunStart = i - 1;
      curRunIntervals += 1;
      if (curRunIntervals > maxRunIntervals) {
        maxRunIntervals = curRunIntervals;
        maxRunStart = curRunStart;
        maxRunEnd = i;
      }

      const deltaAlong = hits[i].alongM - hits[i - 1].alongM;
      if (Math.abs(deltaAlong) >= minDirStepM) {
        if (deltaAlong > 0) forwardM += deltaAlong;
        else reverseM += Math.abs(deltaAlong);
      }
    } else {
      curRunIntervals = 0;
    }
  }

  const totalDirM = forwardM + reverseM;
  const directionScore = totalDirM > 0 ? (forwardM - reverseM) / totalDirM : 0;
  let direction = 'unknown';
  if (totalDirM > 0) {
    if (directionScore >= DIRECTION_THRESHOLD) direction = 'forward';
    else if (directionScore <= -DIRECTION_THRESHOLD) direction = 'reverse';
    else direction = 'mixed';
  }

  const coverageRatio = matchedIntervals / intervalCount;
  const overlapKm = coverageRatio * totalKm;
  const maxContiguousKm = (maxRunIntervals / intervalCount) * totalKm;

  return {
    coverageRatio: Number(coverageRatio.toFixed(3)),
    overlapKm: Number(overlapKm.toFixed(2)),
    maxContiguousKm: Number(maxContiguousKm.toFixed(2)),
    meanMatchedDistM: matchedSampleCount > 0 ? Math.round(matchedDistSum / matchedSampleCount) : null,
    direction,
    directionScore: Number(directionScore.toFixed(3)),
    runStartFrac: maxRunStart !== null ? Number((maxRunStart / intervalCount).toFixed(3)) : null,
    runEndFrac: maxRunEnd !== null ? Number((maxRunEnd / intervalCount).toFixed(3)) : null,
  };
}

function canonicalTitleKey(value) {
  const cleaned = normTitle(value)
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[–—/&,:;|]+/g, ' ')
    .replace(/[^a-z0-9\s-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return '';

  const tokens = cleaned.split(' ').map((tok) => {
    const bare = tok.replace(/-/g, '');
    return CANONICAL_WORD_MAP.get(bare) ?? bare;
  });

  return tokens
    .filter((tok) => tok && tok !== 'the' && tok !== 'and')
    .join(' ')
    .trim();
}

function extractDistinctiveTokens(value) {
  const cleaned = normTitle(value)
    .replace(/[()–—/&,:;|]+/g, ' ')
    .replace(/[^a-z0-9\s-]+/g, ' ');
  const tokens = new Set();
  for (const rawTok of cleaned.split(/\s+/)) {
    const tok = rawTok.replace(/-/g, '').trim();
    if (!tok || tok.length < 3) continue;
    if (GENERIC_TITLE_TOKENS.has(tok)) continue;
    if (/^\d+$/.test(tok)) continue;
    tokens.add(CANONICAL_WORD_MAP.get(tok) ?? tok);
  }
  return tokens;
}

/**
 * Extracts normalized highway/road reference tokens while keeping prefixes
 * distinct so AZ-89A (Oak Creek) and US-89A (Vermilion Cliffs) do not collide.
 */
function extractHighwayRefs(...inputs) {
  const refs = new Set();
  for (const input of inputs) {
    if (!input || typeof input !== 'string') continue;
    HIGHWAY_REF_RE.lastIndex = 0;
    let match;
    while ((match = HIGHWAY_REF_RE.exec(input)) !== null) {
      const prefix = match[1].toUpperCase();
      const num = match[2].toUpperCase();
      refs.add(`${prefix}${num}`);
    }
  }
  return [...refs].sort();
}

function sanitizeAliasList(rawAliases) {
  if (!Array.isArray(rawAliases)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of rawAliases) {
    if (typeof raw !== 'string') continue;
    const clean = sanitizeControlChars(raw);
    const norm = normTitle(clean);
    if (!clean || !norm || seen.has(norm)) continue;
    seen.add(norm);
    out.push(clean);
  }
  return out;
}

function buildRouteProfile(raw, options = {}) {
  const title = sanitizeControlChars(raw?.title);
  const aliases = sanitizeAliasList(raw?.aliases);
  const stateRaw = typeof raw?.state === 'string' ? sanitizeControlChars(raw.state).toUpperCase() : '';
  const state = stateRaw || null;
  const highway = typeof raw?.highway === 'string' && raw.highway.trim()
    ? sanitizeControlChars(raw.highway)
    : null;
  const id = typeof raw?.id === 'string' && raw.id.trim() ? raw.id.trim() : null;

  const { points, geometrySource, start, end } = extractRouteGeometry(raw);
  const hasFullGeometry = points.length >= 2 && geometrySource !== 'endpoints_only';
  const cumM = points.length >= 2 ? buildCumulativeMeters(points) : [];
  const bounds = points.length >= 2 ? computeBounds(points) : null;
  const resampled = hasFullGeometry ? resamplePolyline(points, cumM, options) : null;
  const distanceKm =
    hasFullGeometry && resampled
      ? Number(resampled.totalKm.toFixed(2))
      : Number.isFinite(Number(raw?.distanceKm)) && Number(raw.distanceKm) > 0
        ? Number(Number(raw.distanceKm).toFixed(2))
        : 0;

  const allNames = [title, ...aliases].filter(Boolean);
  const exactKeys = new Set(allNames.map(normTitle).filter(Boolean));
  const coreKeys = new Set(
    allNames.map(coreTitleKey).filter((k) => k && k.length >= 6),
  );
  const canonicalKeys = new Set(
    allNames.map(canonicalTitleKey).filter((k) => k && k.length >= 6),
  );
  const highwayRefs = extractHighwayRefs(highway, title, ...aliases);
  const distinctiveTokens = extractDistinctiveTokens([title, ...aliases].join(' '));

  return {
    id,
    title,
    aliases,
    state,
    highway,
    start,
    end,
    points,
    cumM,
    bounds,
    resampled,
    geometrySource,
    hasFullGeometry,
    pointCount: points.length,
    distanceKm,
    exactTitle: normTitle(title),
    exactKeys,
    coreKeys,
    canonicalKeys,
    highwayRefs,
    distinctiveTokens,
  };
}

function compareTitlesAndAliases(cand, live) {
  const matchTypes = [];
  const matchedAlias = [];

  if (cand.exactTitle && live.exactTitle && cand.exactTitle === live.exactTitle) {
    matchTypes.push('title_exact');
  } else {
    for (const key of cand.exactKeys) {
      if (live.exactKeys.has(key)) {
        matchTypes.push('alias_exact');
        matchedAlias.push(key);
      }
    }
  }

  if (matchTypes.length === 0) {
    const candCore = coreTitleKey(cand.title);
    const liveCore = coreTitleKey(live.title);
    if (candCore && candCore.length >= 6 && candCore === liveCore) {
      matchTypes.push('title_core');
    } else {
      for (const key of cand.coreKeys) {
        if (live.coreKeys.has(key)) {
          matchTypes.push('alias_core');
          matchedAlias.push(key);
        }
      }
    }
  }

  if (matchTypes.length === 0) {
    for (const key of cand.canonicalKeys) {
      if (live.canonicalKeys.has(key)) {
        matchTypes.push('title_canonical');
        matchedAlias.push(key);
      }
    }
  }

  const sharedRefs = cand.highwayRefs.filter((r) => live.highwayRefs.includes(r));
  const sharedTokens = [...cand.distinctiveTokens].filter((t) => live.distinctiveTokens.has(t));
  const unionSize = new Set([...cand.distinctiveTokens, ...live.distinctiveTokens]).size;
  const tokenJaccard = unionSize > 0 ? sharedTokens.length / unionSize : 0;

  if (sharedRefs.length > 0 && sharedTokens.length >= 1) {
    matchTypes.push('highway_ref_and_token');
  } else if (sharedTokens.length >= 2 && tokenJaccard >= TOKEN_JACCARD_THRESHOLD) {
    matchTypes.push('title_token_similarity');
  }

  return {
    matchTypes: [...new Set(matchTypes)],
    matchedAlias: [...new Set(matchedAlias)].slice(0, 5),
    sharedRefs,
    sharedTokens: sharedTokens.sort().slice(0, 6),
    tokenJaccard: Number(tokenJaccard.toFixed(3)),
  };
}

function classifySharedSegmentReason(directed) {
  if (directed.runStartFrac === null || directed.runEndFrac === null) {
    return 'brief_junction_or_crossing';
  }
  if (directed.runStartFrac <= 0.15 && directed.runEndFrac <= 0.35) {
    return 'shared_start';
  }
  if (directed.runStartFrac >= 0.65 && directed.runEndFrac >= 0.85) {
    return 'shared_end';
  }
  return 'brief_junction_or_crossing';
}

function evaluateCorridorPair(cand, live, options = {}) {
  const toleranceMeters = options.toleranceMeters ?? DEFAULT_TOLERANCE_METERS;
  const minOverlapKm = options.minOverlapKm ?? DEFAULT_MIN_OVERLAP_KM;
  const endpointDupMeters = options.endpointDupMeters ?? DEFAULT_ENDPOINT_DUP_METERS;

  const titleMatch = compareTitlesAndAliases(cand, live);
  const endpointDup =
    cand.start && cand.end && live.start && live.end
      ? isEndpointDup(cand.start, cand.end, live.start, live.end, endpointDupMeters)
      : false;
  const endpointsDiffer = !endpointDup;

  let geometry = null;
  let overlapLevel = 'none'; // 'high' | 'partial' | 'shared_only' | 'none'
  let sharedReason = null;

  if (
    cand.hasFullGeometry &&
    live.hasFullGeometry &&
    boundsCouldOverlap(cand.bounds, live.bounds, toleranceMeters)
  ) {
    const candToLive = measureDirectedOverlap(cand.resampled, live.points, live.cumM, toleranceMeters);
    const liveToCand = measureDirectedOverlap(live.resampled, cand.points, cand.cumM, toleranceMeters);

    const minCoverage = Math.min(candToLive.coverageRatio, liveToCand.coverageRatio);
    const maxCoverage = Math.max(candToLive.coverageRatio, liveToCand.coverageRatio);
    const overlapKm = Math.max(candToLive.overlapKm, liveToCand.overlapKm);
    const maxContiguousKm = Math.max(candToLive.maxContiguousKm, liveToCand.maxContiguousKm);
    const shorterKm = Math.min(cand.distanceKm, live.distanceKm);
    const effectiveMinKm =
      shorterKm > 0 && shorterKm < SHORT_ROUTE_KM
        ? Math.min(minOverlapKm, shorterKm * 0.65)
        : minOverlapKm;

    const isReverse =
      candToLive.direction === 'reverse' ||
      (candToLive.direction === 'unknown' && liveToCand.direction === 'reverse');
    const direction =
      candToLive.direction !== 'unknown' ? candToLive.direction : liveToCand.direction;

    geometry = {
      candCoverageRatio: candToLive.coverageRatio,
      liveCoverageRatio: liveToCand.coverageRatio,
      minCoverageRatio: Number(minCoverage.toFixed(3)),
      maxCoverageRatio: Number(maxCoverage.toFixed(3)),
      overlapKm: Number(overlapKm.toFixed(2)),
      maxContiguousKm: Number(maxContiguousKm.toFixed(2)),
      meanMatchedDistM: candToLive.meanMatchedDistM ?? liveToCand.meanMatchedDistM,
      direction,
      directionScore: candToLive.directionScore,
      isReverse,
      candRunStartFrac: candToLive.runStartFrac,
      candRunEndFrac: candToLive.runEndFrac,
      liveRunStartFrac: liveToCand.runStartFrac,
      liveRunEndFrac: liveToCand.runEndFrac,
      toleranceMeters,
    };

    if (minCoverage >= HIGH_OVERLAP_RATIO && maxContiguousKm >= effectiveMinKm) {
      overlapLevel = 'high';
    } else if (
      (maxCoverage >= PARTIAL_CONTAINMENT_RATIO && overlapKm >= effectiveMinKm) ||
      (maxContiguousKm >= SPINE_OVERLAP_KM && maxCoverage >= SPINE_MIN_COVERAGE)
    ) {
      overlapLevel = 'partial';
    } else if (overlapKm > 0) {
      overlapLevel = 'shared_only';
      sharedReason =
        candToLive.coverageRatio >= liveToCand.coverageRatio
          ? classifySharedSegmentReason(candToLive)
          : classifySharedSegmentReason(liveToCand);
    }
  }

  const hasTitleOrAlias = titleMatch.matchTypes.length > 0;
  const hasCorridorOverlap = overlapLevel === 'high' || overlapLevel === 'partial';

  if (!hasTitleOrAlias && !endpointDup && !hasCorridorOverlap) {
    if (overlapLevel === 'shared_only' && geometry) {
      return {
        flagged: false,
        suppressedShared: true,
        sharedReason,
        liveId: live.id,
        liveTitle: live.title,
        liveState: live.state,
        geometry,
      };
    }
    return null;
  }

  const matchTypes = [...titleMatch.matchTypes];
  if (endpointDup) matchTypes.push('endpoint_100m');
  if (overlapLevel === 'high') {
    matchTypes.push(geometry.isReverse ? 'corridor_reverse_high' : 'corridor_overlap_high');
  } else if (overlapLevel === 'partial') {
    matchTypes.push(geometry.isReverse ? 'corridor_reverse_partial' : 'corridor_overlap_partial');
  }

  const direction = geometry?.direction ?? 'unknown';
  const isReverse = Boolean(geometry?.isReverse);

  let classification = 'title_alias_review';
  if (matchTypes.includes('title_exact') || matchTypes.includes('alias_exact')) {
    classification = 'exact_or_alias_duplicate';
  } else if (overlapLevel === 'high' && isReverse) {
    classification = 'corridor_reverse_overlap';
  } else if (overlapLevel === 'high') {
    classification = 'corridor_duplicate';
  } else if (overlapLevel === 'partial' && isReverse) {
    classification = 'corridor_reverse_overlap';
  } else if (overlapLevel === 'partial') {
    classification = 'corridor_partial_overlap';
  } else if (endpointDup) {
    classification = 'endpoint_duplicate';
  }

  return {
    flagged: true,
    suppressedShared: false,
    liveId: live.id,
    liveTitle: live.title,
    liveState: live.state,
    liveHighway: live.highway,
    liveGeometrySource: live.geometrySource,
    classification,
    matchTypes: [...new Set(matchTypes)],
    endpointsDiffer,
    endpointDup,
    direction,
    isReverse,
    titleMatch,
    geometry,
  };
}

function normalizeLiveCatalogInput(rawData, options = {}) {
  const sourceRows = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object' && Array.isArray(rawData.routes)
      ? rawData.routes
      : rawData?.liveIndex && Array.isArray(rawData.liveIndex.routes)
        ? rawData.liveIndex.routes
        : [];

  const extractedMeta = Array.isArray(rawData)
    ? { complete: true, meta: { source: 'public_route_array', routeCount: rawData.length } }
    : extractLiveIndexFromData(rawData, options.sourceLabel ?? 'live_input');

  const profiles = [];
  let skippedInvalidCount = 0;
  let fullGeometryCount = 0;

  for (const row of sourceRows) {
    if (!row || typeof row !== 'object') {
      skippedInvalidCount += 1;
      continue;
    }
    const id = typeof row.id === 'string' ? row.id.trim() : '';
    const title = sanitizeControlChars(row.title);
    if (!id || !title) {
      skippedInvalidCount += 1;
      continue;
    }
    const profile = buildRouteProfile(row, options);
    if (profile.hasFullGeometry) fullGeometryCount += 1;
    profiles.push(profile);
  }

  return {
    profiles,
    meta: {
      source: extractedMeta.meta?.source ?? options.sourceLabel ?? 'live_input',
      complete: Boolean(extractedMeta.complete) && skippedInvalidCount === 0,
      routeCount: profiles.length,
      fullGeometryCount,
      endpointsOnlyCount: profiles.filter((p) => p.geometrySource === 'endpoints_only').length,
      missingGeometryCount: profiles.filter((p) => p.geometrySource === 'missing').length,
      skippedInvalidCount,
    },
  };
}

function normalizeCandidatesInput(rawData, options = {}) {
  const rawList = Array.isArray(rawData)
    ? rawData
    : rawData && typeof rawData === 'object' && rawData.verifiedCandidatesNeedingScriptAssetAndOsrmCheck
      ? (() => {
          const out = [];
          for (const [cc, list] of Object.entries(rawData.verifiedCandidatesNeedingScriptAssetAndOsrmCheck)) {
            if (!Array.isArray(list)) continue;
            for (const item of list) {
              if (item && typeof item === 'object') {
                out.push({ ...item, state: item.state ?? cc });
              }
            }
          }
          return out;
        })()
      : null;

  if (!rawList) {
    // Delegate error message consistency to existing validator schema check.
    return normalizeCandidateList(rawData).map((item) => buildRouteProfile(item, options));
  }

  // Validate base fields with catalog-validate-candidates.mjs schema while
  // preserving corridor fields (id, aliases, polyline, geometry, coordinates).
  const baseNormalized = normalizeCandidateList(rawList);
  return rawList.map((raw, idx) =>
    buildRouteProfile(
      {
        ...baseNormalized[idx],
        id: raw?.id ?? null,
        aliases: raw?.aliases ?? [],
        polyline: raw?.polyline ?? null,
        geometry: raw?.geometry ?? null,
        coordinates: raw?.coordinates ?? null,
        decodedGeometry: raw?.decodedGeometry ?? null,
        effectiveWaypoints: raw?.effectiveWaypoints ?? null,
        distanceKm: raw?.distanceKm ?? null,
      },
      options,
    ),
  );
}

const CLASSIFICATION_RANK = {
  exact_or_alias_duplicate: 6,
  corridor_reverse_overlap: 5,
  corridor_duplicate: 4,
  corridor_partial_overlap: 3,
  endpoint_duplicate: 2,
  title_alias_review: 1,
  clear: 0,
};

/**
 * Offline corridor comparison entry point for both CLI and unit tests.
 */
function compareCandidatesAgainstLive(candidatesRaw, liveRaw, options = {}) {
  const opts = {
    toleranceMeters: options.toleranceMeters ?? DEFAULT_TOLERANCE_METERS,
    minOverlapKm: options.minOverlapKm ?? DEFAULT_MIN_OVERLAP_KM,
    sampleSpacingMeters: options.sampleSpacingMeters ?? DEFAULT_SAMPLE_SPACING_METERS,
    endpointDupMeters: options.endpointDupMeters ?? DEFAULT_ENDPOINT_DUP_METERS,
    includeShared: Boolean(options.includeShared),
    sourceLabel: options.sourceLabel ?? 'live_input',
  };

  const candidates = normalizeCandidatesInput(candidatesRaw, opts);
  const live = normalizeLiveCatalogInput(liveRaw, opts);

  const results = [];
  const classificationCounts = {};
  let reverseMatchCount = 0;
  let suppressedSharedCount = 0;

  for (const cand of candidates) {
    const matches = [];
    const sharedSegments = [];

    for (const liveRoute of live.profiles) {
      const evaluated = evaluateCorridorPair(cand, liveRoute, opts);
      if (!evaluated) continue;
      if (evaluated.flagged) {
        matches.push(evaluated);
      } else if (evaluated.suppressedShared) {
        suppressedSharedCount += 1;
        if (opts.includeShared) sharedSegments.push(evaluated);
      }
    }

    matches.sort((a, b) => {
      const rankDiff =
        (CLASSIFICATION_RANK[b.classification] ?? 0) -
        (CLASSIFICATION_RANK[a.classification] ?? 0);
      if (rankDiff !== 0) return rankDiff;
      const overlapDiff = (b.geometry?.overlapKm ?? 0) - (a.geometry?.overlapKm ?? 0);
      if (overlapDiff !== 0) return overlapDiff;
      return String(a.liveId ?? '').localeCompare(String(b.liveId ?? ''));
    });

    const topClassification = matches.length > 0 ? matches[0].classification : 'clear';
    const hasReverseMatch = matches.some((m) => m.isReverse);
    if (hasReverseMatch) reverseMatchCount += 1;
    classificationCounts[topClassification] = (classificationCounts[topClassification] ?? 0) + 1;

    results.push({
      id: cand.id,
      title: cand.title,
      state: cand.state,
      highway: cand.highway,
      geometrySource: cand.geometrySource,
      pointCount: cand.pointCount,
      distanceKm: cand.distanceKm,
      classification: topClassification,
      hasReverseMatch,
      matchCount: matches.length,
      matches,
      ...(opts.includeShared ? { sharedSegments } : {}),
    });
  }

  return {
    generatedAt: options.generatedAt ?? new Date().toISOString(),
    mode: 'offline_corridor_compare',
    networkRequests: 0,
    parameters: {
      toleranceMeters: opts.toleranceMeters,
      minOverlapKm: opts.minOverlapKm,
      sampleSpacingMeters: opts.sampleSpacingMeters,
      endpointDupMeters: opts.endpointDupMeters,
    },
    liveSummary: live.meta,
    candidateCount: candidates.length,
    flaggedCount: results.filter((r) => r.classification !== 'clear').length,
    clearCount: results.filter((r) => r.classification === 'clear').length,
    reverseMatchCount,
    suppressedSharedCount,
    classificationCounts,
    results,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE_TEXT);
    return;
  }
  if (!args.candidates) throw new Error('Missing required flag: --candidates <path>');
  if (!args.live) throw new Error('Missing required flag: --live <path>');
  if (!existsSync(args.candidates)) {
    throw new Error(`Candidates file not found: ${args.candidates}`);
  }
  if (!existsSync(args.live)) {
    throw new Error(`Live catalog file not found: ${args.live}`);
  }

  const candidatesRaw = JSON.parse(readFileSync(args.candidates, 'utf8'));
  const liveRaw = JSON.parse(readFileSync(args.live, 'utf8'));

  const report = compareCandidatesAgainstLive(candidatesRaw, liveRaw, {
    toleranceMeters: args.toleranceMeters,
    minOverlapKm: args.minOverlapKm,
    sampleSpacingMeters: args.sampleSpacingMeters,
    endpointDupMeters: args.endpointDupMeters,
    includeShared: args.includeShared,
    sourceLabel: args.live,
  });

  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(
    `Wrote ${args.out} (mode=${report.mode}, candidates=${report.candidateCount}, live=${report.liveSummary.routeCount}, fullGeom=${report.liveSummary.fullGeometryCount}, flagged=${report.flaggedCount}, reverse=${report.reverseMatchCount}, suppressedShared=${report.suppressedSharedCount}, net=0)`,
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
  buildRouteProfile,
  canonicalTitleKey,
  compareCandidatesAgainstLive,
  compareTitlesAndAliases,
  decodePolyline5,
  evaluateCorridorPair,
  extractHighwayRefs,
  extractRouteGeometry,
  haversineMeters,
  measureDirectedOverlap,
  normalizeCandidatesInput,
  normalizeLiveCatalogInput,
  resamplePolyline,
};

if (isDirectExecution(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
