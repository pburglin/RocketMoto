#!/usr/bin/env node
/**
 * Read-only RM-003 geometry review queue builder.
 *
 * Consumes a catalog-public snapshot JSON file (specifically
 * `liveSummary.geometryAudit.flagged` and `liveIndex.routes`) and produces a
 * ranked review queue ordered by dirt and loops first, then severity, with
 * public RocketMoto route links and human-readable issue reasons.
 *
 * Guarantees:
 * - Zero external dependencies (Node.js built-ins only).
 * - Strictly offline, read-only local file processing.
 * - Rejects malformed inputs and mismatched route IDs.
 * - Allowlists output fields; never emits credentials, user data, raw notes,
 *   descriptions, coordinates, or polylines.
 *
 * Usage:
 *   node scripts/geometry-review-queue.mjs --input <snapshot.json> [--out <path>] [--format json|markdown] [--base-url https://rocketmoto.us]
 */

import { readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_BASE_URL = 'https://rocketmoto.us';
const LOOP_CLOSURE_METERS = 500;
const DIRT_SURFACES = new Set(['gravel', 'mixed', 'dirt']);
const DIRT_TAGS = new Set(['dirt', 'gravel', 'offroad', 'off-road', 'dual-sport', 'backcountry']);

const SEVERITY_RANK = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const PRIORITY_META = {
  dirt_and_loop: { rank: 0, label: 'Dirt + Loop' },
  dirt: { rank: 1, label: 'Dirt' },
  loop: { rank: 2, label: 'Loop' },
  other: { rank: 3, label: 'Other' },
};

const FLAG_SPECS = {
  missing_polyline: {
    severity: 'critical',
    score: 100,
    reason: () => 'Missing cached route polyline.',
  },
  invalid_polyline: {
    severity: 'critical',
    score: 95,
    reason: () => 'Cached route polyline failed decoding or has fewer than 2 points.',
  },
  rim_road_fr300_excessive_length: {
    severity: 'critical',
    score: 95,
    reason: () => 'Old Rim Road / FR 300 exceeds the plausible length threshold (85 km).',
  },
  extreme_detour_review: {
    severity: 'critical',
    score: 90,
    reason: (detail) =>
      detail
        ? `Extreme detour relative to ordered waypoint chain (${detail} straight-line chain distance).`
        : 'Extreme detour relative to ordered waypoint chain.',
    bonus: (detail) => {
      const m = detail ? detail.match(/^(\d+(?:\.\d+)?)x$/i) : null;
      if (!m) return 0;
      const ratio = Number(m[1]);
      return Number.isFinite(ratio) ? Math.min(8, Math.max(0, Math.round(ratio - 4))) : 0;
    },
  },
  fewer_than_2_waypoints: {
    severity: 'high',
    score: 80,
    reason: () => 'Route has fewer than 2 valid effective waypoints.',
  },
  google_maps_collapsed_loop: {
    severity: 'high',
    score: 78,
    reason: () => 'Loop route has 2 or fewer waypoints, which collapses in Google Maps handoff.',
  },
  endpoint_offset_gt_250m: {
    severity: 'high',
    score: 82,
    reason: () => 'A track endpoint is more than 250 m from the planned start or finish.',
  },
  waypoint_out_of_order: {
    severity: 'high',
    score: 75,
    reason: () => 'One or more waypoints cannot be matched in route order.',
  },
  waypoint_miss_gt_250m: {
    severity: 'high',
    score: 70,
    reason: () => 'One or more waypoints are more than 250 m from the decoded track.',
  },
  high_detour_ratio: {
    severity: 'medium',
    score: 55,
    reason: (detail) =>
      detail
        ? `High detour ratio relative to straight-line endpoints (${detail}).`
        : 'High detour ratio relative to straight-line endpoints.',
    bonus: (detail) => {
      const m = detail ? detail.match(/^(\d+(?:\.\d+)?)x$/i) : null;
      if (!m) return 0;
      const ratio = Number(m[1]);
      return Number.isFinite(ratio) ? Math.min(8, Math.max(0, Math.round((ratio - 2.2) * 2))) : 0;
    },
  },
  excessive_path_gap: {
    severity: 'medium',
    score: 52,
    reason: () => 'Decoded track contains a segment gap larger than 5 km.',
  },
  decoded_vs_declared_mismatch: {
    severity: 'medium',
    score: 48,
    reason: (detail) =>
      detail
        ? `Decoded track length differs from declared route distance by ${detail}.`
        : 'Decoded track length differs from declared route distance.',
    bonus: (detail) => parsePctBonus(detail),
  },
  decoded_vs_cache_mismatch: {
    severity: 'medium',
    score: 46,
    reason: (detail) =>
      detail
        ? `Decoded track length differs from cached route distance by ${detail}.`
        : 'Decoded track length differs from cached route distance.',
    bonus: (detail) => parsePctBonus(detail),
  },
  trail_unverified: {
    severity: 'low',
    score: 25,
    reason: () => 'Dirt, mixed, or backcountry trail is not marked trail-verified.',
  },
};

function parsePctBonus(detail) {
  const m = detail ? detail.match(/^(\d+(?:\.\d+)?)%$/) : null;
  if (!m) return 0;
  const pct = Number(m[1]);
  return Number.isFinite(pct) ? Math.min(8, Math.max(0, Math.floor((pct - 15) / 10))) : 0;
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isValidLatLng(point) {
  return (
    isPlainObject(point) &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

function haversineMeters(a, b) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function normalizeOptionalNumber(value, label, { min = 0 } = {}) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min) {
    throw new Error(`Malformed input: ${label} must be a finite number >= ${min} or null.`);
  }
  return value;
}

function normalizeOptionalString(value, label) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') {
    throw new Error(`Malformed input: ${label} must be a string or null.`);
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeBaseUrl(rawBaseUrl = DEFAULT_BASE_URL) {
  if (typeof rawBaseUrl !== 'string' || rawBaseUrl.trim().length === 0) {
    throw new Error('Malformed baseUrl: expected a non-empty http(s) origin URL.');
  }
  let parsed;
  try {
    parsed = new URL(rawBaseUrl.trim());
  } catch {
    throw new Error(`Malformed baseUrl: invalid URL "${rawBaseUrl}".`);
  }
  if (
    (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
    parsed.username ||
    parsed.password ||
    parsed.search ||
    parsed.hash ||
    (parsed.pathname && parsed.pathname !== '/')
  ) {
    throw new Error(
      'Malformed baseUrl: must be a bare http(s) origin without credentials, path, query, or hash.',
    );
  }
  return parsed.origin;
}

function buildPublicRouteUrl(id, baseUrl = DEFAULT_BASE_URL) {
  if (typeof id !== 'string' || id.trim().length === 0) {
    throw new Error('Malformed route id: expected a non-empty string.');
  }
  const origin = normalizeBaseUrl(baseUrl);
  return `${origin}/routes/${encodeURIComponent(id.trim())}`;
}

function validateAndIndexLiveRoutes(routes) {
  if (!Array.isArray(routes)) {
    throw new Error('Malformed input: liveIndex.routes must be an array.');
  }
  const byId = new Map();
  for (let i = 0; i < routes.length; i += 1) {
    const row = routes[i];
    if (!isPlainObject(row)) {
      throw new Error(`Malformed input: liveIndex.routes[${i}] must be an object.`);
    }
    if (typeof row.id !== 'string' || row.id.trim().length === 0) {
      throw new Error(`Malformed input: liveIndex.routes[${i}].id must be a non-empty string.`);
    }
    const id = row.id.trim();
    if (byId.has(id)) {
      throw new Error(`Malformed input: duplicate route id "${id}" in liveIndex.routes.`);
    }
    const title = normalizeOptionalString(row.title, `liveIndex.routes[${i}].title`);
    const state = normalizeOptionalString(row.state, `liveIndex.routes[${i}].state`);
    const surface = normalizeOptionalString(row.surface, `liveIndex.routes[${i}].surface`);
    const difficulty = normalizeOptionalString(row.difficulty, `liveIndex.routes[${i}].difficulty`);

    if (row.start !== undefined && row.start !== null && !isValidLatLng(row.start)) {
      throw new Error(`Malformed input: liveIndex.routes[${i}].start must be a valid {lat, lng} or null.`);
    }
    if (row.end !== undefined && row.end !== null && !isValidLatLng(row.end)) {
      throw new Error(`Malformed input: liveIndex.routes[${i}].end must be a valid {lat, lng} or null.`);
    }

    let tags = [];
    if (row.tags !== undefined && row.tags !== null) {
      if (!Array.isArray(row.tags) || row.tags.some((t) => typeof t !== 'string')) {
        throw new Error(`Malformed input: liveIndex.routes[${i}].tags must be an array of strings.`);
      }
      tags = [...new Set(row.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))].sort();
    }

    byId.set(id, {
      id,
      title,
      state: state ? state.toUpperCase() : null,
      surface: surface ? surface.toLowerCase() : null,
      difficulty,
      start: row.start ? { lat: row.start.lat, lng: row.start.lng } : null,
      end: row.end ? { lat: row.end.lat, lng: row.end.lng } : null,
      tags,
      hasStageRow: row.hasStageRow === true,
      stageAligned: row.stageAligned === true,
      hasCache: row.hasCache === true,
      cacheAligned: row.cacheAligned === true,
      trailVerified: row.trailVerified === true,
      distanceKm: normalizeOptionalNumber(row.distanceKm, `liveIndex.routes[${i}].distanceKm`),
    });
  }
  return byId;
}

function validateFlaggedEntry(entry, index, indexById) {
  if (!isPlainObject(entry)) {
    throw new Error(`Malformed input: liveSummary.geometryAudit.flagged[${index}] must be an object.`);
  }
  if (typeof entry.id !== 'string' || entry.id.trim().length === 0) {
    throw new Error(`Malformed input: liveSummary.geometryAudit.flagged[${index}].id must be a non-empty string.`);
  }
  const id = entry.id.trim();
  if (!indexById.has(id)) {
    throw new Error(
      `Malformed input: flagged route id "${id}" is missing from liveIndex.routes.`,
    );
  }
  const indexEntry = indexById.get(id);

  const rawTitle = normalizeOptionalString(
    entry.title,
    `liveSummary.geometryAudit.flagged[${index}].title`,
  );
  const title = rawTitle ?? indexEntry.title;
  if (!title) {
    throw new Error(
      `Malformed input: flagged route "${id}" must have a non-empty title in flagged entry or liveIndex.routes.`,
    );
  }

  if (!Array.isArray(entry.flags) || entry.flags.length === 0) {
    throw new Error(
      `Malformed input: liveSummary.geometryAudit.flagged[${index}].flags must be a non-empty array of strings.`,
    );
  }
  const flags = [];
  const seenFlags = new Set();
  for (let j = 0; j < entry.flags.length; j += 1) {
    const rawFlag = entry.flags[j];
    if (typeof rawFlag !== 'string' || rawFlag.trim().length === 0) {
      throw new Error(
        `Malformed input: liveSummary.geometryAudit.flagged[${index}].flags[${j}] must be a non-empty string.`,
      );
    }
    const trimmed = rawFlag.trim();
    if (!seenFlags.has(trimmed)) {
      seenFlags.add(trimmed);
      flags.push(trimmed);
    }
  }

  if (entry.isTrail !== undefined && entry.isTrail !== null && typeof entry.isTrail !== 'boolean') {
    throw new Error(`Malformed input: liveSummary.geometryAudit.flagged[${index}].isTrail must be a boolean.`);
  }
  if (entry.isLoop !== undefined && entry.isLoop !== null && typeof entry.isLoop !== 'boolean') {
    throw new Error(`Malformed input: liveSummary.geometryAudit.flagged[${index}].isLoop must be a boolean.`);
  }

  const state =
    normalizeOptionalString(entry.state, `liveSummary.geometryAudit.flagged[${index}].state`)?.toUpperCase() ??
    indexEntry.state ??
    'UNSET';
  const surface =
    normalizeOptionalString(entry.surface, `liveSummary.geometryAudit.flagged[${index}].surface`)?.toLowerCase() ??
    indexEntry.surface;
  const difficulty =
    normalizeOptionalString(entry.difficulty, `liveSummary.geometryAudit.flagged[${index}].difficulty`) ??
    indexEntry.difficulty;

  return {
    id,
    title,
    state,
    surface,
    difficulty,
    isTrail: entry.isTrail === true,
    isLoopHint: entry.isLoop === true,
    trailVerified: entry.trailVerified === true || indexEntry.trailVerified,
    hasStageRow: entry.hasStageRow === true || indexEntry.hasStageRow,
    distanceKm:
      normalizeOptionalNumber(entry.distanceKm, `liveSummary.geometryAudit.flagged[${index}].distanceKm`) ??
      indexEntry.distanceKm,
    cacheDistanceKm: normalizeOptionalNumber(
      entry.cacheDistanceKm,
      `liveSummary.geometryAudit.flagged[${index}].cacheDistanceKm`,
    ),
    decodedKm: normalizeOptionalNumber(
      entry.decodedKm,
      `liveSummary.geometryAudit.flagged[${index}].decodedKm`,
    ),
    decodedPoints: normalizeOptionalNumber(
      entry.decodedPoints,
      `liveSummary.geometryAudit.flagged[${index}].decodedPoints`,
    ),
    detourRatio: normalizeOptionalNumber(
      entry.detourRatio,
      `liveSummary.geometryAudit.flagged[${index}].detourRatio`,
    ),
    flags,
    indexEntry,
  };
}

function classifyFlag(rawFlag) {
  const sepIndex = rawFlag.indexOf(':');
  const key = sepIndex >= 0 ? rawFlag.slice(0, sepIndex) : rawFlag;
  const detail = sepIndex >= 0 ? rawFlag.slice(sepIndex + 1).trim() : '';
  const spec = FLAG_SPECS[key];

  if (!spec) {
    return {
      flag: rawFlag,
      key,
      severity: 'low',
      rank: SEVERITY_RANK.low,
      score: 20,
      reason: `Unclassified geometry flag: ${rawFlag}.`,
    };
  }

  const bonus = typeof spec.bonus === 'function' ? spec.bonus(detail) : 0;
  return {
    flag: rawFlag,
    key,
    severity: spec.severity,
    rank: SEVERITY_RANK[spec.severity],
    score: spec.score + bonus,
    reason: spec.reason(detail),
  };
}

function detectDirtAndLoop(record) {
  const dirtBasis = [];
  if (record.isTrail) dirtBasis.push('is_trail');
  if (record.surface && DIRT_SURFACES.has(record.surface)) {
    dirtBasis.push(`surface:${record.surface}`);
  }
  if (record.difficulty && record.difficulty.toLowerCase() === 'backcountry') {
    dirtBasis.push('difficulty:backcountry');
  }
  for (const tag of record.indexEntry.tags) {
    if (DIRT_TAGS.has(tag)) dirtBasis.push(`tag:${tag}`);
  }

  const loopBasis = [];
  if (record.flags.some((f) => f === 'google_maps_collapsed_loop' || f.startsWith('google_maps_collapsed_loop:'))) {
    loopBasis.push('collapsed_loop_flag');
  }
  if (
    record.indexEntry.start &&
    record.indexEntry.end &&
    haversineMeters(record.indexEntry.start, record.indexEntry.end) < LOOP_CLOSURE_METERS
  ) {
    loopBasis.push('endpoint_closure_lt_500m');
  }
  if (record.indexEntry.tags.includes('loop')) {
    loopBasis.push('tag:loop');
  }
  if (record.isLoopHint && loopBasis.length === 0) {
    loopBasis.push('is_loop_flag');
  }

  const isDirt = dirtBasis.length > 0;
  const isLoop = loopBasis.length > 0;
  const priorityGroup =
    isDirt && isLoop ? 'dirt_and_loop' : isDirt ? 'dirt' : isLoop ? 'loop' : 'other';

  return {
    isDirt,
    isLoop,
    dirtBasis: [...new Set(dirtBasis)],
    loopBasis: [...new Set(loopBasis)],
    priorityGroup,
    priorityLabel: PRIORITY_META[priorityGroup].label,
    priorityRank: PRIORITY_META[priorityGroup].rank,
  };
}

/**
 * Validates a catalog-public snapshot and returns a ranked RM-003 review queue.
 */
function buildGeometryReviewQueue(snapshot, options = {}) {
  const baseUrl = normalizeBaseUrl(options.baseUrl ?? DEFAULT_BASE_URL);

  if (!isPlainObject(snapshot)) {
    throw new Error('Malformed input: snapshot must be a JSON object.');
  }
  if (!isPlainObject(snapshot.liveSummary)) {
    throw new Error('Malformed input: missing or invalid liveSummary object.');
  }
  if (!isPlainObject(snapshot.liveSummary.geometryAudit)) {
    throw new Error('Malformed input: missing or invalid liveSummary.geometryAudit object.');
  }
  if (!Array.isArray(snapshot.liveSummary.geometryAudit.flagged)) {
    throw new Error('Malformed input: missing or invalid liveSummary.geometryAudit.flagged array.');
  }
  if (!isPlainObject(snapshot.liveIndex)) {
    throw new Error('Malformed input: missing or invalid liveIndex object.');
  }

  const indexById = validateAndIndexLiveRoutes(snapshot.liveIndex.routes);
  const flaggedRaw = [...snapshot.liveSummary.geometryAudit.flagged];
  const flaggedIds = new Set(flaggedRaw.map(row => row?.id));
  const paths = new Map();
  for (const path of snapshot.liveSummary.pathAudit?.routes ?? []) {
    if (!indexById.has(path?.id) || paths.has(path.id) || !Array.isArray(path.flags)) {
      throw new Error('Malformed input: invalid path audit route.');
    }
    paths.set(path.id, path);
    if (path.flags.length && !flaggedIds.has(path.id)) flaggedRaw.push(path);
  }
  const seenFlaggedIds = new Set();
  const items = [];

  for (let i = 0; i < flaggedRaw.length; i += 1) {
    const record = validateFlaggedEntry(flaggedRaw[i], i, indexById);
    if (seenFlaggedIds.has(record.id)) {
      throw new Error(
        `Malformed input: duplicate route id "${record.id}" in liveSummary.geometryAudit.flagged.`,
      );
    }
    seenFlaggedIds.add(record.id);

    const path = paths.get(record.id);
    if (path) {
      record.isLoopHint ||= path.isLoop === true;
      record.flags = [...new Set([...record.flags, ...path.flags])];
    }
    const classified = record.flags
      .map(classifyFlag)
      .sort((a, b) => b.rank - a.rank || b.score - a.score || a.flag.localeCompare(b.flag));

    const topFlag = classified[0];
    const multiFlagBonus = Math.min(9, (classified.length - 1) * 3);
    const severityScore = topFlag.score + multiFlagBonus;
    const category = detectDirtAndLoop(record);

    items.push({
      id: record.id,
      title: record.title,
      state: record.state,
      publicUrl: buildPublicRouteUrl(record.id, baseUrl),
      priorityGroup: category.priorityGroup,
      priorityLabel: category.priorityLabel,
      priorityRank: category.priorityRank,
      isDirt: category.isDirt,
      isLoop: category.isLoop,
      dirtBasis: category.dirtBasis,
      loopBasis: category.loopBasis,
      severity: topFlag.severity,
      severityRank: topFlag.rank,
      severityScore,
      surface: record.surface,
      difficulty: record.difficulty,
      trailVerified: record.trailVerified,
      hasStageRow: record.hasStageRow,
      stageAligned: record.indexEntry.stageAligned,
      hasCache: record.indexEntry.hasCache,
      cacheAligned: record.indexEntry.cacheAligned,
      distanceKm: record.distanceKm,
      cacheDistanceKm: record.cacheDistanceKm,
      decodedKm: record.decodedKm,
      decodedPoints: record.decodedPoints,
      detourRatio: record.detourRatio,
      flags: classified.map((c) => c.flag),
      reasons: classified.map((c) => c.reason),
    });
  }

  items.sort(
    (a, b) =>
      a.priorityRank - b.priorityRank ||
      b.severityRank - a.severityRank ||
      b.severityScore - a.severityScore ||
      a.title.localeCompare(b.title) ||
      a.id.localeCompare(b.id),
  );

  const countsByPriority = { dirtAndLoop: 0, dirt: 0, loop: 0, other: 0 };
  const countsBySeverity = { critical: 0, high: 0, medium: 0, low: 0 };

  const queue = items.map((item, idx) => {
    if (item.priorityGroup === 'dirt_and_loop') countsByPriority.dirtAndLoop += 1;
    else if (item.priorityGroup === 'dirt') countsByPriority.dirt += 1;
    else if (item.priorityGroup === 'loop') countsByPriority.loop += 1;
    else countsByPriority.other += 1;

    countsBySeverity[item.severity] += 1;

    const { priorityRank, severityRank, ...publicItem } = item;
    void priorityRank;
    void severityRank;
    return {
      rank: idx + 1,
      ...publicItem,
    };
  });

  return {
    schemaVersion: 1,
    source: 'catalog_public_geometry_audit',
    baseUrl,
    totalRoutesInIndex: indexById.size,
    totalFlagged: queue.length,
    countsByPriority,
    countsBySeverity,
    queue,
  };
}

function escapeMarkdownCell(value) {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function formatReviewQueueMarkdown(report) {
  if (!isPlainObject(report) || !Array.isArray(report.queue)) {
    throw new Error('Malformed report: expected object with queue array.');
  }
  const lines = [
    '# RM-003 Geometry Review Queue',
    '',
    `Total routes in index: ${report.totalRoutesInIndex} | Flagged: ${report.totalFlagged}`,
    `Priority counts: Dirt + Loop ${report.countsByPriority.dirtAndLoop}, Dirt ${report.countsByPriority.dirt}, Loop ${report.countsByPriority.loop}, Other ${report.countsByPriority.other}`,
    `Severity counts: Critical ${report.countsBySeverity.critical}, High ${report.countsBySeverity.high}, Medium ${report.countsBySeverity.medium}, Low ${report.countsBySeverity.low}`,
    '',
  ];

  if (report.queue.length === 0) {
    lines.push('No flagged routes.');
    return `${lines.join('\n')}\n`;
  }

  lines.push('| Rank | Priority | Severity | Route | State | Reasons |');
  lines.push('| --- | --- | --- | --- | --- | --- |');
  for (const item of report.queue) {
    const link = `[${escapeMarkdownCell(item.title)}](${item.publicUrl})`;
    const reasons = item.reasons.map(escapeMarkdownCell).join(' ');
    lines.push(
      `| ${item.rank} | ${escapeMarkdownCell(item.priorityLabel)} | ${escapeMarkdownCell(item.severity)} | ${link} | ${escapeMarkdownCell(item.state)} | ${reasons} |`,
    );
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const args = {
    input: null,
    out: null,
    format: 'json',
    baseUrl: DEFAULT_BASE_URL,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('Flag --input requires a file path.');
      args.input = next;
      i += 1;
    } else if (arg === '--out') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('Flag --out requires a file path.');
      args.out = next;
      i += 1;
    } else if (arg === '--format') {
      const next = argv[i + 1];
      if (next !== 'json' && next !== 'markdown') {
        throw new Error('Flag --format must be "json" or "markdown".');
      }
      args.format = next;
      i += 1;
    } else if (arg === '--base-url') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) throw new Error('Flag --base-url requires an origin URL.');
      args.baseUrl = next;
      i += 1;
    } else if (!arg.startsWith('-') && args.input === null) {
      args.input = arg;
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }

  if (!args.input) {
    throw new Error('Missing required input snapshot path (--input <snapshot.json>).');
  }
  return args;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const raw = readFileSync(args.input, 'utf8');
  let snapshot;
  try {
    snapshot = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Malformed JSON input: ${err.message}`);
  }

  const report = buildGeometryReviewQueue(snapshot, { baseUrl: args.baseUrl });
  const output =
    args.format === 'markdown'
      ? formatReviewQueueMarkdown(report)
      : `${JSON.stringify(report, null, 2)}\n`;

  if (args.out) {
    writeFileSync(args.out, output, { encoding: 'utf8', flag: 'wx' });
    console.log(
      `Wrote geometry review queue ${args.out} (flagged=${report.totalFlagged}, dirtAndLoop=${report.countsByPriority.dirtAndLoop}, dirt=${report.countsByPriority.dirt}, loop=${report.countsByPriority.loop}, other=${report.countsByPriority.other})`,
    );
  } else {
    process.stdout.write(output);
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
  DEFAULT_BASE_URL,
  LOOP_CLOSURE_METERS,
  buildGeometryReviewQueue,
  buildPublicRouteUrl,
  formatReviewQueueMarkdown,
  parseArgs,
};

if (isDirectExecution(import.meta.url)) {
  try {
    main();
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
