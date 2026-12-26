// Offline generator. Input rows are public US road caches screened for alignment.
// Supply a directory of Terrarium x-y.png files (or zoom/x/y.png with --tile-paths). Missing tiles stop the build.
// Usage: NODE_PATH=... node scripts/build-terrain-fallback.mjs rows.json tiles [11|12|13] [--world] [--list-tiles] [--tile-paths] [--diagnostics] > terrain.json
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { decodePolyline5 } from './catalog-corridors.mjs';
import {
  sampleTrack,
  terrariumPixel,
  terrariumFeet,
  reviewTerrainProfile,
  summarizeTerrainProfile,
} from './catalog-terrain.mjs';

const [input, tileDir, level = '11', ...flags] = process.argv.slice(2);
if (!['11', '12', '13'].includes(level)) throw Error('Expected zoom 11, 12, or 13');
let world = false;
let listTiles = false;
let tilePaths = false;
let diagnostics = false;
for (const flag of flags) {
  if (flag === '--world' && !world) world = true;
  else if (flag === '--list-tiles' && !listTiles) listTiles = true;
  else if (flag === '--tile-paths' && !tilePaths) tilePaths = true;
  else if (flag === '--diagnostics' && !diagnostics) diagnostics = true;
  else throw Error('Expected optional --world, --list-tiles, --tile-paths, and/or --diagnostics flags');
}
function tileKey(x, y) {
  return tilePaths ? level + '/' + x + '/' + y : x + '-' + y;
}
const SOURCE_ORDER = ['eudem', 'srtm', 'gmted', 'etopo', 'uk_lidar', 'ned', 'arcticdem'];
const SOURCE_MAP = { eudem: 'eudem', srtm: 'srtm', gmted: 'gmted', etopo1: 'etopo', uk_lidar: 'uk_lidar', ned: 'ned', ned13: 'ned', pgdc_5m: 'arcticdem' };
const PNG = listTiles ? null : createRequire(import.meta.url)('pngjs').PNG;
const rows = JSON.parse(readFileSync(input, 'utf8'));
const cache = new Map();
function readTileSources(base) {
  const file = base + '.json';
  const raw = JSON.parse(readFileSync(join(tileDir, file), 'utf8'));
  if (typeof raw !== 'string') throw Error('Invalid tile sources in ' + file);
  const parts = raw.split(',').map(s => s.trim());
  if (!raw.trim() || parts.some(p => !p)) throw Error('Missing tile source in ' + file);
  const found = new Set();
  for (const part of parts) {
    const slash = part.indexOf('/');
    if (slash <= 0) throw Error('Unknown tile source in ' + file + ': ' + part);
    const prefix = part.slice(0, slash).toLowerCase();
    if (!Object.hasOwn(SOURCE_MAP, prefix)) throw Error('Unknown tile source in ' + file + ': ' + part);
    found.add(SOURCE_MAP[prefix]);
  }
  if (!found.size) throw Error('Missing tile source in ' + file);
  return found;
}
function elevation(point, routeSources) {
  const { x, y, px, py } = terrariumPixel(point.lat, point.lng, Number(level));
  const base = tileKey(x, y);
  const name = base + '.png';
  if (!cache.has(name)) {
    const png = PNG.sync.read(readFileSync(join(tileDir, name)));
    if (png.width !== 256 || png.height !== 256) throw Error('Unexpected tile dimensions ' + name);
    const sources = world ? readTileSources(base) : null;
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(name, { data: png.data, sources });
  }
  const { data, sources } = cache.get(name);
  if (world) {
    for (const source of sources) routeSources.add(source);
  }
  const offset = (py * 256 + px) * 4;
  if (data[offset + 3] !== 255) throw Error('Missing pixel in ' + name);
  return terrariumFeet(data[offset], data[offset + 1], data[offset + 2]);
}

const seen = new Set();
const tiles = new Set();
const output = Object.create(null);
for (const { route_id, polyline, distance_km } of rows) {
  const line = decodePolyline5(polyline);
  if (!/^[a-f0-9-]{36}$/.test(route_id) || seen.has(route_id) || line.length < 2 ||
      (!world && line.some(p => p.lat <= 24 || p.lat >= 49 || p.lng <= -125 || p.lng >= -67))) {
    throw Error(world ? 'Check route input' : 'Check US route input');
  }
  seen.add(route_id);
  const points = sampleTrack(line, distance_km);
  if (listTiles) {
    for (const p of points) {
      const { x, y } = terrariumPixel(p.lat, p.lng, Number(level));
      tiles.add(tileKey(x, y));
    }
    continue;
  }
  const routeSources = world ? new Set() : null;
  const profile = points.map(p => ({ distanceKm: p.distanceKm, elevationFt: elevation(p, routeSources) }));
  if (diagnostics) {
    console.error('Terrain audit ' + JSON.stringify({ route_id, ...summarizeTerrainProfile(profile) }));
  }
  const spacing = distance_km / (points.length - 1);
  if (profile.length > 10000 || !reviewTerrainProfile(profile, distance_km).ok ||
      profile.some((p, i) => i && Math.abs(p.elevationFt - profile[i - 1].elevationFt) * 0.3048 > spacing * 150)) {
    console.error('Withheld', route_id);
    continue;
  }
  if (profile.every(p => p.elevationFt === 0)) {
    console.error('Withheld', route_id, '(all-zero elevation profile; manual review required)');
    continue;
  }
  const digest = createHash('sha256').update(polyline).digest('hex');
  if (world) {
    const ordered = SOURCE_ORDER.filter(s => routeSources.has(s));
    if (!ordered.length) throw Error('Missing tile sources for ' + route_id);
    output[route_id] = [digest, profile.map(p => p.elevationFt), 'world:' + ordered.join(',')];
  } else {
    output[route_id] = [digest, profile.map(p => p.elevationFt)];
  }
}
if (listTiles) {
  console.log(JSON.stringify([...tiles].sort()));
} else {
  console.error(Object.keys(output).length, 'retained of', rows.length);
  console.log('{\n' + Object.entries(output).map(([id, row]) => '  "' + id + '": ' + JSON.stringify(row)).join(',\n') + '\n}');
}
