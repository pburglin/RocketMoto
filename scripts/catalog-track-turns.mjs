#!/usr/bin/env node
/**
 * Read-only offline out-and-back spike detector for RM-003.
 *
 * Scans public nonprivate route rows of the shape `{ route_id, polyline }`,
 * decodes each polyline5 track, and detects/ranks short out-and-back spikes
 * using cumulative track distance. Flags returns within 15 m after 80-1500 m
 * of travel only when outbound and inbound legs share a high retrace fraction,
 * suppressing false positives on loops, hairpins, and long out-and-back rides.
 *
 * Strictly offline and read-only:
 * - Zero network requests, credentials, or database access.
 * - Never echoes raw polylines or unexpected/private input fields.
 * - Output is for manual review only; never modifies routes.
 *
 * Usage:
 *   node scripts/catalog-track-turns.mjs --help
 *   node scripts/catalog-track-turns.mjs --input routes.json
 *   cat routes.json | node scripts/catalog-track-turns.mjs
 *   node scripts/catalog-track-turns.mjs routes.json --out report.json
 */

import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePolyline5, haversineMeters } from './catalog-corridors.mjs';

const DEFAULT_RETURN_TOLERANCE_METERS = 15;
const DEFAULT_MIN_LOOP_DISTANCE_METERS = 80;
const DEFAULT_MAX_LOOP_DISTANCE_METERS = 1500;
const DEFAULT_MIN_RETRACE_SHARE = 0.75;
const DEFAULT_RETRACE_TOLERANCE_METERS = 15;
const DEFAULT_SAMPLE_SPACING_METERS = 10;

const MIN_LEG_SAMPLES = 8;
const MAX_LEG_SAMPLES = 200;
const METERS_PER_DEG_LAT = 111_320;

const USAGE_TEXT = `Usage:
  node scripts/catalog-track-turns.mjs [input.json | -] [options]

Input:
  JSON array of public nonprivate rows: [{ "route_id": "...", "polyline": "..." }]
  Reads from stdin when no input file is supplied.

Options:
  --input <path>                   Input JSON file path (or "-" for stdin)
  --out <path>                     Optional output JSON report path (default: stdout)
  --return-meters <n>              Max start-to-end return distance in meters (default: ${DEFAULT_RETURN_TOLERANCE_METERS})
  --min-span-meters <n>            Min spike path length in meters (default: ${DEFAULT_MIN_LOOP_DISTANCE_METERS})
  --max-span-meters <n>            Max spike path length in meters (default: ${DEFAULT_MAX_LOOP_DISTANCE_METERS})
  --min-retrace-share <0..1>       Min bidirectional retrace share (default: ${DEFAULT_MIN_RETRACE_SHARE})
  --retrace-meters <n>             Lateral leg match tolerance in meters (default: ${DEFAULT_RETRACE_TOLERANCE_METERS})
  --sample-spacing-meters <n>      Arc-length sampling step in meters (default: ${DEFAULT_SAMPLE_SPACING_METERS})
  --help                           Show this help text and exit
`;

function sanitizeText(value) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function wrapDeltaLng(dLng) {
  if (dLng > 180) return dLng - 360;
  if (dLng < -180) return dLng + 360;
  return dLng;
}

function isValidLatLng(point) {
  return (
    point !== null &&
    typeof point === 'object' &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

function parsePositiveNumber(raw, flagName) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`Flag ${flagName} requires a positive number.`);
  }
  return value;
}

function parseUnitInterval(raw, flagName) {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0 || value > 1) {
    throw new Error(`Flag ${flagName} requires a number in (0, 1].`);
  }
  return value;
}

function normalizeOptions(raw = {}) {
  const returnToleranceMeters = raw.returnToleranceMeters ?? DEFAULT_RETURN_TOLERANCE_METERS;
  const minLoopDistanceMeters = raw.minLoopDistanceMeters ?? DEFAULT_MIN_LOOP_DISTANCE_METERS;
  const maxLoopDistanceMeters = raw.maxLoopDistanceMeters ?? DEFAULT_MAX_LOOP_DISTANCE_METERS;
  const minRetraceShare = raw.minRetraceShare ?? DEFAULT_MIN_RETRACE_SHARE;
  const retraceToleranceMeters = raw.retraceToleranceMeters ?? DEFAULT_RETRACE_TOLERANCE_METERS;
  const sampleSpacingMeters = raw.sampleSpacingMeters ?? DEFAULT_SAMPLE_SPACING_METERS;

  if (!Number.isFinite(returnToleranceMeters) || returnToleranceMeters <= 0) {
    throw new Error('returnToleranceMeters must be a positive number.');
  }
  if (!Number.isFinite(minLoopDistanceMeters) || minLoopDistanceMeters <= 0) {
    throw new Error('minLoopDistanceMeters must be a positive number.');
  }
  if (!Number.isFinite(maxLoopDistanceMeters) || maxLoopDistanceMeters < minLoopDistanceMeters) {
    throw new Error('maxLoopDistanceMeters must be >= minLoopDistanceMeters.');
  }
  if (!Number.isFinite(minRetraceShare) || minRetraceShare <= 0 || minRetraceShare > 1) {
    throw new Error('minRetraceShare must be a number in (0, 1].');
  }
  if (!Number.isFinite(retraceToleranceMeters) || retraceToleranceMeters <= 0) {
    throw new Error('retraceToleranceMeters must be a positive number.');
  }
  if (!Number.isFinite(sampleSpacingMeters) || sampleSpacingMeters <= 0) {
    throw new Error('sampleSpacingMeters must be a positive number.');
  }

  return {
    returnToleranceMeters,
    minLoopDistanceMeters,
    maxLoopDistanceMeters,
    minRetraceShare,
    retraceToleranceMeters,
    sampleSpacingMeters,
  };
}

function buildCumulativeMeters(points) {
  const cumM = [0];
  for (let i = 1; i < points.length; i += 1) {
    cumM.push(cumM[i - 1] + haversineMeters(points[i - 1], points[i]));
  }
  return cumM;
}

function resampleLeg(points, legCumM, spacingMeters) {
  const totalM = legCumM[legCumM.length - 1];
  if (points.length < 2 || !Number.isFinite(totalM) || totalM <= 0) {
    return [];
  }

  const intervals = Math.max(
    MIN_LEG_SAMPLES - 1,
    Math.min(MAX_LEG_SAMPLES - 1, Math.round(totalM / spacingMeters)),
  );
  const stepM = totalM / intervals;
  const samples = [];
  let segIdx = 0;

  for (let i = 0; i <= intervals; i += 1) {
    const targetM = i === intervals ? totalM : i * stepM;
    while (segIdx < points.length - 2 && legCumM[segIdx + 1] < targetM) {
      segIdx += 1;
    }
    const segStartM = legCumM[segIdx];
    const segEndM = legCumM[segIdx + 1];
    const segLen = segEndM - segStartM;
    const t = segLen > 0 ? Math.max(0, Math.min(1, (targetM - segStartM) / segLen)) : 0;
    const a = points[segIdx];
    const b = points[segIdx + 1];
    samples.push({
      lat: a.lat + t * (b.lat - a.lat),
      lng: a.lng + t * wrapDeltaLng(b.lng - a.lng),
    });
  }

  return samples;
}

function closestDistanceToPolylineMeters(point, polyline) {
  const refLatRad = (point.lat * Math.PI) / 180;
  const metersPerDegLng = METERS_PER_DEG_LAT * Math.max(0.05, Math.cos(refLatRad));
  let bestDistM = Infinity;

  for (let i = 0; i < polyline.length - 1; i += 1) {
    const a = polyline[i];
    const b = polyline[i + 1];
    const px = wrapDeltaLng(point.lng - a.lng) * metersPerDegLng;
    const py = (point.lat - a.lat) * METERS_PER_DEG_LAT;
    const bx = wrapDeltaLng(b.lng - a.lng) * metersPerDegLng;
    const by = (b.lat - a.lat) * METERS_PER_DEG_LAT;
    const segLenSq = bx * bx + by * by;

    let distM;
    if (segLenSq <= 1e-6) {
      distM = Math.hypot(px, py);
    } else {
      const t = Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq));
      distM = Math.hypot(px - t * bx, py - t * by);
    }
    if (distM < bestDistM) bestDistM = distM;
  }

  return bestDistM;
}

function measureLegRetrace(samples, otherLeg, toleranceMeters) {
  if (samples.length === 0 || otherLeg.length < 2) {
    return { share: 0, distanceSum: 0, count: 0 };
  }
  let matched = 0;
  let distanceSum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const dist = closestDistanceToPolylineMeters(samples[i], otherLeg);
    distanceSum += dist;
    if (dist <= toleranceMeters) matched += 1;
  }
  return {
    share: matched / samples.length,
    distanceSum,
    count: samples.length,
  };
}

/**
 * Checks whether a candidate window is merely an inner slice of a longer
 * out-and-back leg that continues retracing itself beyond maxLoopDistanceMeters.
 */
function isExtendedOutAndBack(points, cumM, startIndex, endIndex, options) {
  let left = startIndex;
  let right = endIndex;
  const maxSpan = options.maxLoopDistanceMeters;
  const tol = options.returnToleranceMeters;

  while (left > 0 && right < points.length - 1) {
    left -= 1;
    right += 1;
    const dist = haversineMeters(points[left], points[right]);
    if (dist > tol) return false;
    if (cumM[right] - cumM[left] > maxSpan) return true;
  }
  return false;
}

function evaluateCandidateWindow(points, cumM, startIndex, endIndex, options) {
  const spanMeters = cumM[endIndex] - cumM[startIndex];
  const returnDistanceMeters = haversineMeters(points[startIndex], points[endIndex]);

  if (
    spanMeters < options.minLoopDistanceMeters ||
    spanMeters > options.maxLoopDistanceMeters ||
    returnDistanceMeters > options.returnToleranceMeters
  ) {
    return null;
  }

  let apexIndex = -1;
  let apexDistanceMeters = -1;
  for (let k = startIndex + 1; k < endIndex; k += 1) {
    const dist = haversineMeters(points[startIndex], points[k]);
    if (dist > apexDistanceMeters) {
      apexDistanceMeters = dist;
      apexIndex = k;
    }
  }
  if (apexIndex <= startIndex || apexIndex >= endIndex || apexDistanceMeters <= 0) {
    return null;
  }

  const outboundPoints = points.slice(startIndex, apexIndex + 1);
  const inboundPoints = points.slice(apexIndex, endIndex + 1);
  const outboundCumM = cumM.slice(startIndex, apexIndex + 1).map((d) => d - cumM[startIndex]);
  const inboundCumM = cumM.slice(apexIndex, endIndex + 1).map((d) => d - cumM[apexIndex]);
  const outboundMeters = outboundCumM[outboundCumM.length - 1];
  const inboundMeters = inboundCumM[inboundCumM.length - 1];

  if (outboundPoints.length < 2 || inboundPoints.length < 2 || outboundMeters <= 0 || inboundMeters <= 0) {
    return null;
  }

  const outSamples = resampleLeg(outboundPoints, outboundCumM, options.sampleSpacingMeters);
  const inSamples = resampleLeg(inboundPoints, inboundCumM, options.sampleSpacingMeters);
  const outRetrace = measureLegRetrace(outSamples, inboundPoints, options.retraceToleranceMeters);
  const inRetrace = measureLegRetrace(inSamples, outboundPoints, options.retraceToleranceMeters);
  const retraceShare = Math.min(outRetrace.share, inRetrace.share);

  if (retraceShare < options.minRetraceShare) {
    return null;
  }

  if (isExtendedOutAndBack(points, cumM, startIndex, endIndex, options)) {
    return null;
  }

  const totalSamples = outRetrace.count + inRetrace.count;
  const meanSeparationMeters =
    totalSamples > 0 ? (outRetrace.distanceSum + inRetrace.distanceSum) / totalSamples : 0;
  const apexRatio = spanMeters > 0 ? apexDistanceMeters / (spanMeters / 2) : 0;
  const tightnessFactor = Math.max(
    0.5,
    1 - returnDistanceMeters / (options.returnToleranceMeters * 2),
  );
  const score = spanMeters * retraceShare * tightnessFactor;

  return {
    startIndex,
    endIndex,
    apexIndex,
    startDistanceMeters: round(cumM[startIndex]),
    endDistanceMeters: round(cumM[endIndex]),
    spanMeters: round(spanMeters),
    returnDistanceMeters: round(returnDistanceMeters),
    apexDistanceMeters: round(apexDistanceMeters),
    apexRatio: round(apexRatio, 3),
    outboundMeters: round(outboundMeters),
    inboundMeters: round(inboundMeters),
    outboundRetraceShare: round(outRetrace.share, 3),
    inboundRetraceShare: round(inRetrace.share, 3),
    retraceShare: round(retraceShare, 3),
    meanSeparationMeters: round(meanSeparationMeters),
    score: round(score),
    start: { lat: round(points[startIndex].lat, 6), lng: round(points[startIndex].lng, 6) },
    apex: { lat: round(points[apexIndex].lat, 6), lng: round(points[apexIndex].lng, 6) },
    end: { lat: round(points[endIndex].lat, 6), lng: round(points[endIndex].lng, 6) },
  };
}

function mergeOverlappingSpikes(candidates, returnToleranceMeters) {
  if (candidates.length === 0) return [];

  const sorted = [...candidates].sort((a, b) => {
    if (b.spanMeters !== a.spanMeters) return b.spanMeters - a.spanMeters;
    if (b.retraceShare !== a.retraceShare) return b.retraceShare - a.retraceShare;
    if (a.returnDistanceMeters !== b.returnDistanceMeters) {
      return a.returnDistanceMeters - b.returnDistanceMeters;
    }
    return a.startIndex - b.startIndex;
  });

  const kept = [];
  for (const cand of sorted) {
    let overlapIdx = -1;
    for (let i = 0; i < kept.length; i += 1) {
      const existing = kept[i];
      if (cand.startIndex <= existing.endIndex && existing.startIndex <= cand.endIndex) {
        overlapIdx = i;
        break;
      }
    }
    if (overlapIdx === -1) {
      kept.push(cand);
      continue;
    }
    const existing = kept[overlapIdx];
    const similarSpan = Math.abs(existing.spanMeters - cand.spanMeters) <= returnToleranceMeters * 2;
    const muchTighter = cand.returnDistanceMeters + 1 < existing.returnDistanceMeters;
    const comparableRetrace = cand.retraceShare >= existing.retraceShare - 0.02;
    if (similarSpan && muchTighter && comparableRetrace) {
      kept[overlapIdx] = cand;
    }
  }

  return kept
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.spanMeters !== a.spanMeters) return b.spanMeters - a.spanMeters;
      return a.startIndex - b.startIndex;
    })
    .map((spike, idx) => ({ rank: idx + 1, ...spike }));
}

/**
 * Detects and ranks short out-and-back spikes along a decoded lat/lng track.
 */
export function detectTrackSpikes(points, rawOptions = {}) {
  const options = normalizeOptions(rawOptions);
  if (!Array.isArray(points) || points.length < 3) return [];
  if (!points.every(isValidLatLng)) return [];

  const cumM = buildCumulativeMeters(points);
  const totalMeters = cumM[cumM.length - 1];
  if (!Number.isFinite(totalMeters) || totalMeters < options.minLoopDistanceMeters) {
    return [];
  }

  const candidates = [];
  for (let i = 0; i < points.length - 2; i += 1) {
    for (let j = i + 2; j < points.length; j += 1) {
      const spanMeters = cumM[j] - cumM[i];
      if (spanMeters < options.minLoopDistanceMeters) continue;
      if (spanMeters > options.maxLoopDistanceMeters) break;
      const returnDist = haversineMeters(points[i], points[j]);
      if (returnDist > options.returnToleranceMeters) continue;

      const evaluated = evaluateCandidateWindow(points, cumM, i, j, options);
      if (evaluated) candidates.push(evaluated);
    }
  }

  return mergeOverlappingSpikes(candidates, options.returnToleranceMeters);
}

/**
 * Analyzes public nonprivate rows of shape `{ route_id, polyline }` and returns
 * a read-only JSON report for manual review. Never echoes polylines or extra fields.
 */
export function analyzeTrackTurns(rows, rawOptions = {}) {
  const options = normalizeOptions(rawOptions);
  if (!Array.isArray(rows)) {
    throw new Error('Expected JSON array of { route_id, polyline } rows.');
  }

  const invalidTracks = [];
  const flaggedRoutes = [];
  let analyzedTracks = 0;
  let totalSpikes = 0;

  for (let idx = 0; idx < rows.length; idx += 1) {
    const row = rows[idx];
    if (!row || typeof row !== 'object' || Array.isArray(row)) {
      invalidTracks.push({ index: idx, route_id: null, reason: 'invalid_row' });
      continue;
    }

    const routeId = typeof row.route_id === 'string' ? sanitizeText(row.route_id) : '';
    if (!routeId) {
      invalidTracks.push({ index: idx, route_id: null, reason: 'missing_route_id' });
      continue;
    }

    if (typeof row.polyline !== 'string' || !row.polyline.trim()) {
      invalidTracks.push({ index: idx, route_id: routeId, reason: 'missing_polyline' });
      continue;
    }

    const points = decodePolyline5(row.polyline.trim());
    if (points.length === 0) {
      invalidTracks.push({ index: idx, route_id: routeId, reason: 'invalid_polyline' });
      continue;
    }
    if (points.length < 2) {
      invalidTracks.push({ index: idx, route_id: routeId, reason: 'insufficient_points' });
      continue;
    }

    const cumM = buildCumulativeMeters(points);
    const trackLengthMeters = cumM[cumM.length - 1];
    if (!(trackLengthMeters > 0)) {
      invalidTracks.push({ index: idx, route_id: routeId, reason: 'zero_length_track' });
      continue;
    }

    analyzedTracks += 1;
    const spikes = detectTrackSpikes(points, options);
    if (spikes.length === 0) continue;

    totalSpikes += spikes.length;
    const totalSpikeMeters = spikes.reduce((sum, s) => sum + s.spanMeters, 0);
    const maxSpanMeters = Math.max(...spikes.map((s) => s.spanMeters));
    const topScore = spikes[0].score;

    flaggedRoutes.push({
      route_id: routeId,
      pointCount: points.length,
      trackLengthMeters: round(trackLengthMeters),
      turnCount: spikes.length,
      totalSpikeMeters: round(totalSpikeMeters),
      maxSpanMeters: round(maxSpanMeters),
      topScore: round(topScore),
      reviewAction: 'manual_review_only',
      spikes,
    });
  }

  flaggedRoutes.sort((a, b) => {
    if (b.topScore !== a.topScore) return b.topScore - a.topScore;
    if (b.totalSpikeMeters !== a.totalSpikeMeters) return b.totalSpikeMeters - a.totalSpikeMeters;
    return a.route_id.localeCompare(b.route_id);
  });

  const rankedRoutes = flaggedRoutes.map((entry, idx) => ({
    rank: idx + 1,
    ...entry,
  }));

  return {
    schemaVersion: 1,
    readOnly: true,
    reviewOnly: true,
    autoModified: false,
    networkRequests: 0,
    parameters: options,
    summary: {
      totalRows: rows.length,
      analyzedTracks,
      invalidTracks: invalidTracks.length,
      flaggedRoutes: rankedRoutes.length,
      totalSpikes,
    },
    rankedRoutes,
    invalidTracks,
  };
}

function parseArgs(argv) {
  const args = {
    help: false,
    input: null,
    out: null,
    options: {},
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else if (arg === '--input') {
      const next = argv[++i];
      if (!next) throw new Error('Flag --input requires a file path or "-".');
      args.input = next;
    } else if (arg === '--out') {
      const next = argv[++i];
      if (!next || next.startsWith('-')) throw new Error('Flag --out requires a file path.');
      args.out = next;
    } else if (arg === '--return-meters') {
      args.options.returnToleranceMeters = parsePositiveNumber(argv[++i], '--return-meters');
    } else if (arg === '--min-span-meters') {
      args.options.minLoopDistanceMeters = parsePositiveNumber(argv[++i], '--min-span-meters');
    } else if (arg === '--max-span-meters') {
      args.options.maxLoopDistanceMeters = parsePositiveNumber(argv[++i], '--max-span-meters');
    } else if (arg === '--min-retrace-share') {
      args.options.minRetraceShare = parseUnitInterval(argv[++i], '--min-retrace-share');
    } else if (arg === '--retrace-meters') {
      args.options.retraceToleranceMeters = parsePositiveNumber(argv[++i], '--retrace-meters');
    } else if (arg === '--sample-spacing-meters') {
      args.options.sampleSpacingMeters = parsePositiveNumber(argv[++i], '--sample-spacing-meters');
    } else if (arg === '-' || !arg.startsWith('-')) {
      if (args.input !== null) throw new Error(`Unexpected argument: ${arg}`);
      args.input = arg;
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }

  return args;
}

function isDirectExecution(metaUrl) {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(metaUrl);
  }
}

function resolveComparablePath(filePath) {
  const resolved = resolve(filePath);
  try {
    return realpathSync(resolved);
  } catch {
    return resolved;
  }
}

function parseJsonInput(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON input.');
  }
}

function writeReportExclusive(outputPath, json) {
  try {
    writeFileSync(outputPath, json, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'EEXIST') {
      throw new Error('Output file already exists; refusing to overwrite.');
    }
    throw error;
  }
}

if (isDirectExecution(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2));
    if (args.help) {
      process.stdout.write(USAGE_TEXT);
      process.exit(0);
    }

    if (
      args.out &&
      args.input &&
      args.input !== '-' &&
      resolveComparablePath(args.out) === resolveComparablePath(args.input)
    ) {
      throw new Error('Output path must not match input path.');
    }

    let raw;
    if (!args.input || args.input === '-') {
      raw = readFileSync(0, 'utf8');
    } else {
      if (!existsSync(args.input)) {
        throw new Error(`Input file not found: ${args.input}`);
      }
      raw = readFileSync(args.input, 'utf8');
    }

    const report = analyzeTrackTurns(parseJsonInput(raw), args.options);
    const json = `${JSON.stringify(report, null, 2)}\n`;
    if (args.out) {
      writeReportExclusive(args.out, json);
    } else {
      process.stdout.write(json);
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
