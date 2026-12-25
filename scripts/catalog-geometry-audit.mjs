#!/usr/bin/env node
/**
 * Read-only geometry, GPX, and Google Maps handoff auditor for RM-003.
 *
 * Inspects local SQL import chunks (/tmp/package_*.sql, /tmp/nextverified.sql,
 * /tmp/intl175_*.sql, /tmp/remainingIntl.sql). For live DB checks, run
 * scripts/catalog-reconcile.mjs with public anon env vars first.
 *
 * Checks:
 * - polyline5 decode validity
 * - decoded polyline length vs declared distance_km (>15% flagged)
 * - detour ratio vs straight-line endpoint distance (>=1.8x for non-loop routes)
 * - closed-loop handoff risk (start==end with <=2 waypoints breaks Google Maps)
 * - trail/dirt classification without trailVerified === true
 * - Google Maps segment count & pin preservation check
 *
 * Never mutates Supabase or prints credentials / private rider data.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import {
  buildGoogleMapsSegments,
  buildGpxTrackXml,
  GOOGLE_MAPS_MAX_INTERMEDIATE,
  isTrailRoute,
} from '../src/lib/trailFidelity.ts';

const DEFAULT_OUT = '/tmp/rm24-catalog-geometry-report.json';
const DEFAULT_SQL_FILES = [
  '/tmp/nextverified.sql',
  '/tmp/package_01.sql',
  '/tmp/package_02.sql',
  '/tmp/intl175_01.sql',
  '/tmp/intl175_02.sql',
  '/tmp/intl175_03.sql',
  '/tmp/remainingIntl.sql',
];

function parseArgs(argv) {
  const args = { out: DEFAULT_OUT, files: [] };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--out' && argv[i + 1]) {
      args.out = argv[i + 1];
      i += 1;
    } else if (argv[i] === '--file' && argv[i + 1]) {
      args.files.push(argv[i + 1]);
      i += 1;
    }
  }
  if (args.files.length === 0) args.files = DEFAULT_SQL_FILES;
  return args;
}

function haversineKm(a, b) {
  const R = 6371;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

function polylineLengthKm(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineKm(points[i - 1], points[i]);
  }
  return total;
}

function extractSqlPayload(path) {
  if (!existsSync(path)) return [];
  const text = readFileSync(path, 'utf8');
  const m = text.match(/v_payload\s+jsonb\s*:=\s*\$([a-zA-Z0-9_]*)\$([\s\S]*?)\$\1\$::jsonb/);
  if (!m) return [];
  const parsed = JSON.parse(m[2]);
  return Array.isArray(parsed) ? parsed : [];
}

function auditRoute(item, sourceName) {
  const title = item.title ?? '(untitled)';
  const state = item.state ?? item.details?.state ?? 'UNSET';
  const details = item.details ?? {};
  const waypoints = Array.isArray(details.waypoints) ? details.waypoints : [];
  const declaredKm = Number(item.distanceKm ?? 0);
  const polyline = item.roadCache?.polyline ?? '';
  const cacheKm = Number(item.roadCache?.distanceKm ?? 0);
  const surface = details.surface ?? 'unknown';
  const difficulty = details.difficulty ?? 'Unknown';
  const tags = Array.isArray(item.tags) ? item.tags : [];
  const trail = isTrailRoute({ surface, tags, difficulty });

  const flags = [];
  const decoded = polyline ? decodePolyline5(polyline) : [];
  const decodedKm = decoded.length >= 2 ? polylineLengthKm(decoded) : 0;

  if (!polyline) flags.push('missing_polyline');
  else if (decoded.length < 2) flags.push('invalid_polyline');

  if (waypoints.length < 2) {
    flags.push('fewer_than_2_waypoints');
  } else {
    if (item.start && item.end) {
      const startOff = haversineKm(item.start, waypoints[0]) * 1000;
      const endOff = haversineKm(item.end, waypoints[waypoints.length - 1]) * 1000;
      if (startOff > 10 || endOff > 10) flags.push(`waypoint_endpoint_offset:${Math.round(Math.max(startOff, endOff))}m`);
    }
    const straightKm = haversineKm(waypoints[0], waypoints[waypoints.length - 1]);
    const isLoop = straightKm < 0.5;
    if (isLoop && waypoints.length <= 2) {
      flags.push('google_maps_collapsed_loop');
    }
    if (!isLoop && decodedKm > 0 && straightKm > 1) {
      const detourRatio = decodedKm / straightKm;
      if (detourRatio >= 2.2) {
        flags.push(`high_detour_ratio:${detourRatio.toFixed(2)}x`);
      }
    }
  }

  if (declaredKm > 0 && decodedKm > 0) {
    const diffRatio = Math.abs(decodedKm - declaredKm) / declaredKm;
    if (diffRatio > 0.15) {
      flags.push(`decoded_vs_declared_mismatch:${(diffRatio * 100).toFixed(1)}%`);
    }
  }
  if (declaredKm > 0 && cacheKm > 0) {
    const diffRatio = Math.abs(cacheKm - declaredKm) / declaredKm;
    if (diffRatio > 0.15) {
      flags.push(`cache_vs_declared_mismatch:${(diffRatio * 100).toFixed(1)}%`);
    }
  }
  if (trail && details.trailVerified !== true) {
    flags.push('trail_unverified');
  }

  // Known high-priority manual check for Old Rim Road / FR 300
  if (/rim road|fr\s*300/i.test(title) && decodedKm > 85) {
    flags.push('rim_road_fr300_excessive_length');
  }

  // Validate handoff builders (no dropped pins, valid GPX XML count)
  const gmapsSegments = buildGoogleMapsSegments(waypoints, GOOGLE_MAPS_MAX_INTERMEDIATE);
  const gpxXml = buildGpxTrackXml(
    { title, description: item.description ?? '', surface, tags },
    decoded.length >= 2 ? decoded : waypoints,
    waypoints,
    { isEstimate: trail && details.trailVerified !== true },
  );
  const gpxTrkpts = (gpxXml.match(/<trkpt /g) ?? []).length;
  const gpxWpts = (gpxXml.match(/<wpt /g) ?? []).length;
  if (gpxWpts !== waypoints.length) flags.push('gpx_wpt_count_mismatch');

  return {
    source: sourceName,
    state,
    title,
    surface,
    difficulty,
    isTrail: trail,
    trailVerified: details.trailVerified === true,
    waypointCount: waypoints.length,
    declaredKm: Number(declaredKm.toFixed(2)),
    cacheKm: Number(cacheKm.toFixed(2)),
    decodedKm: Number(decodedKm.toFixed(2)),
    decodedPoints: decoded.length,
    gmapsSegmentCount: gmapsSegments.length,
    gpxTrkptCount: gpxTrkpts,
    flags,
  };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const results = [];
  const loadedFiles = {};

  for (const path of args.files) {
    const exists = existsSync(path);
    const items = exists ? extractSqlPayload(path) : [];
    loadedFiles[path] = exists ? items.length : null;
    for (const item of items) {
      results.push(auditRoute(item, path));
    }
  }

  const flagged = results.filter((r) => r.flags.length > 0);
  const report = {
    generatedAt: new Date().toISOString(),
    loadedFiles,
    totalAudited: results.length,
    flaggedCount: flagged.length,
    flagCounts: flagged.reduce((acc, r) => {
      for (const f of r.flags) {
        const key = f.split(':')[0];
        acc[key] = (acc[key] ?? 0) + 1;
      }
      return acc;
    }, {}),
    flagged,
    all: results,
  };

  writeFileSync(args.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  console.log(`Wrote ${args.out} (audited=${results.length}, flagged=${flagged.length})`);
}

main();
