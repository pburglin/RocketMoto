#!/usr/bin/env node
// Offline only. Supply one local GeoJSON feature array per road.
// node scripts/catalog-ign-profile.mjs --input docs/catalog/france-highways.json \
//   --ign /tmp/rm46-290.json --ign /tmp/rm46-559.json --out /tmp/rm46-profile.json
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { decodePolyline5, haversineMeters } from './catalog-corridors.mjs';

const SOURCE_URL = 'https://www.data.gouv.fr/datasets/bd-topo-r';
const SOURCE = 'IGN BD TOPO · December 2026 · estimated every 200 m';
const METERS_PER_DEGREE = 6371000 * Math.PI / 180;
const MAX_OFFSET_M = 25;
const STEP_M = 200;

function segmentsByRoad(features) {
  if (!Array.isArray(features) || !features.length) throw new Error('Expected IGN feature array');
  const roads = new Map();
  for (const feature of features) {
    const road = feature?.properties?.cpx_numero;
    const coords = feature?.geometry?.coordinates;
    if (feature?.type !== 'Feature' || typeof road !== 'string' || !road.trim() ||
        feature.geometry?.type !== 'LineString' || !Array.isArray(coords) || coords.length < 2) {
      throw new Error('Invalid IGN road feature');
    }
    // IGN explicitly marks some entire lines as missing altitude. Never treat -1000 as a height.
    const noHeight = feature.properties.methode_d_acquisition_altimetrique === 'Pas de Z';
    for (const point of coords) {
      if (!Array.isArray(point) || !point.every(Number.isFinite) || point.length !== 3 ||
          Math.abs(point[0]) > 180 || Math.abs(point[1]) > 90 ||
          (!(noHeight && point[2] === -1000) && (point[2] < -500 || point[2] > 5000))) {
        throw new Error(`${road}: invalid IGN coordinate or height`);
      }
    }
    if (noHeight) continue;
    if (!roads.has(road)) roads.set(road, []);
    const segments = roads.get(road);
    for (let i = 1; i < coords.length; i++) {
      const a = coords[i - 1], b = coords[i];
      if (a[0] !== b[0] || a[1] !== b[1]) segments.push({ a, b });
    }
  }
  return roads;
}

function nearestHeight(lat, lng, segments) {
  const scale = METERS_PER_DEGREE * Math.cos(lat * Math.PI / 180);
  let bestSquared = Infinity;
  let height;
  for (const { a, b } of segments) {
    const x = (a[0] - lng) * scale;
    const y = (a[1] - lat) * METERS_PER_DEGREE;
    const dx = (b[0] - a[0]) * scale;
    const dy = (b[1] - a[1]) * METERS_PER_DEGREE;
    const t = Math.max(0, Math.min(1, -(x * dx + y * dy) / (dx * dx + dy * dy)));
    const squared = (x + t * dx) ** 2 + (y + t * dy) ** 2;
    if (squared < bestSquared) {
      bestSquared = squared;
      height = a[2] + t * (b[2] - a[2]);
    }
  }
  return { height, offset: Math.sqrt(bestSquared) };
}

function profileForRoute(route, segments) {
  const { highway, distanceKm, roadCache, details } = route;
  if (!segments?.length) throw new Error(`${highway}: no matching IGN segments with heights`);
  if (!Number.isFinite(distanceKm) || distanceKm <= 0 || roadCache?.distanceKm !== distanceKm ||
      details?.highway !== highway || !Array.isArray(route.sources) || !Array.isArray(details.sources)) {
    throw new Error(`${highway}: invalid route metadata or distance`);
  }
  const points = decodePolyline5(roadCache.polyline);
  const meters = [0];
  for (let i = 1; i < points.length; i++) {
    meters.push(meters[i - 1] + haversineMeters(points[i - 1], points[i]));
  }
  const length = meters.at(-1);
  if (!(length > 0) || Math.abs(length / (distanceKm * 1000) - 1) > 0.05) {
    throw new Error(`${highway}: invalid or inconsistent polyline length`);
  }

  const elevationProfile = [];
  const report = { highway, maxOffsetM: 0, maxGradePercent: 0, outliers: [] };
  let edge = 1;
  let previousHeight;
  // Sample on the displayed distance axis. Scale proportionally to decoded arc length.
  for (let m = 0; ; m += STEP_M) {
    const km = Math.min(m / 1000, distanceKm);
    const target = (km / distanceKm) * length;
    while (edge < meters.length - 1 && (meters[edge] < target || meters[edge] === meters[edge - 1])) edge++;
    const a = points[edge - 1], b = points[edge];
    const t = (target - meters[edge - 1]) / (meters[edge] - meters[edge - 1]);
    const { height, offset } = nearestHeight(a.lat + t * (b.lat - a.lat), a.lng + t * (b.lng - a.lng), segments);
    if (!Number.isFinite(height) || offset > MAX_OFFSET_M) {
      throw new Error(`${highway} at ${km} km: nearest IGN height ${offset.toFixed(1)} m away exceeds 25 m`);
    }
    report.maxOffsetM = Math.max(report.maxOffsetM, offset);
    const previous = elevationProfile.at(-1);
    if (previous) {
      const grade = (height - previousHeight) / ((km - previous.distanceKm) * 1000) * 100;
      report.maxGradePercent = Math.max(report.maxGradePercent, Math.abs(grade));
      if (Math.abs(grade) > 12) report.outliers.push({ fromKm: previous.distanceKm, toKm: km, grade });
    }
    elevationProfile.push({ distanceKm: km, elevationFt: Math.round(height / 0.3048) });
    previousHeight = height;
    if (km === distanceKm) break;
  }
  const withSource = sources => [...new Set([...sources, SOURCE_URL])];
  return {
    route: {
      ...route,
      sources: withSource(route.sources),
      details: {
        ...details, sources: withSource(details.sources), elevationProfile,
        elevationSource: SOURCE, elevationSourceUrl: SOURCE_URL,
      },
    },
    report: { ...report, samples: elevationProfile.length },
  };
}

export function buildIgnProfiles(routes, features) {
  if (!Array.isArray(routes) || !routes.length) throw new Error('Expected catalog array');
  const roads = segmentsByRoad(features);
  const results = routes.map(route => profileForRoute(route, roads.get(route.highway)));
  return { catalog: results.map(item => item.route), reports: results.map(item => item.report) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({ options: {
    input: { type: 'string' }, ign: { type: 'string', multiple: true }, out: { type: 'string' },
  } });
  if (!values.input || !values.ign || !values.out) throw new Error('Require --input, --ign and --out');
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const { catalog, reports } = buildIgnProfiles(read(values.input), values.ign.flatMap(read));
  writeFileSync(values.out, JSON.stringify(catalog, null, 2) + '\n', { flag: 'wx' });
  console.log(JSON.stringify(reports, null, 2));
}
