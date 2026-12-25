// Offline generator. Input rows are public US road caches screened for alignment.
// Supply a directory of Terrarium x-y.png files. Missing tiles stop the build.
// Usage: NODE_PATH=... node scripts/build-terrain-fallback.mjs rows.json tiles [11|12|13] [--list-tiles] > terrain.json
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { decodePolyline5 } from './catalog-corridors.mjs';
import { sampleTrack, terrariumPixel, terrariumFeet, reviewTerrainProfile } from './catalog-terrain.mjs';

const [input, tileDir, level = '11', flag] = process.argv.slice(2);
if (!['11', '12', '13'].includes(level)) throw Error('Expected zoom 11, 12, or 13');
if (flag !== undefined && flag !== '--list-tiles') throw Error('Expected optional --list-tiles flag');
const listTiles = flag === '--list-tiles';
const PNG = listTiles ? null : createRequire(import.meta.url)('pngjs').PNG;
const rows = JSON.parse(readFileSync(input, 'utf8'));
const cache = new Map();
function elevation(point) {
  const { x, y, px, py } = terrariumPixel(point.lat, point.lng, Number(level));
  const name = x + '-' + y + '.png';
  if (!cache.has(name)) {
    const png = PNG.sync.read(readFileSync(join(tileDir, name)));
    if (png.width !== 256 || png.height !== 256) throw Error('Unexpected tile dimensions ' + name);
    if (cache.size >= 64) cache.delete(cache.keys().next().value);
    cache.set(name, png.data);
  }
  const data = cache.get(name);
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
      line.some(p => p.lat <= 24 || p.lat >= 49 || p.lng <= -125 || p.lng >= -67)) {
    throw Error('Check US route input');
  }
  seen.add(route_id);
  const points = sampleTrack(line, distance_km);
  if (listTiles) {
    for (const p of points) {
      const { x, y } = terrariumPixel(p.lat, p.lng, Number(level));
      tiles.add(x + '-' + y);
    }
    continue;
  }
  const profile = points.map(p => ({ distanceKm: p.distanceKm, elevationFt: elevation(p) }));
  const spacing = distance_km / (points.length - 1);
  if (profile.length > 10000 || !reviewTerrainProfile(profile, distance_km).ok ||
      profile.some((p, i) => i && Math.abs(p.elevationFt - profile[i - 1].elevationFt) * 0.3048 > spacing * 150)) {
    console.error('Withheld', route_id);
    continue;
  }
  const digest = createHash('sha256').update(polyline).digest('hex');
  output[route_id] = [digest, profile.map(p => p.elevationFt)];
}
if (listTiles) {
  console.log(JSON.stringify([...tiles].sort()));
} else {
  console.error(Object.keys(output).length, 'retained of', rows.length);
  console.log('{\n' + Object.entries(output).map(([id, row]) => '  "' + id + '": ' + JSON.stringify(row)).join(',\n') + '\n}');
}
