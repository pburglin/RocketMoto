import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { buildIgnProfiles } from '../scripts/catalog-ign-profile.mjs';

const source = 'https://www.data.gouv.fr/datasets/bd-topo-r';
const coordinates = [[0, 0, 0], [0.009, 0, 304.8]];
const feature = {
  type: 'Feature',
  properties: { cpx_numero: 'D290' },
  geometry: { type: 'LineString', coordinates },
};
const route = {
  highway: 'D290', distanceKm: 1.02, sources: ['https://example.org/'],
  details: { highway: 'D290', sources: ['https://example.org/'], roadNotes: 'Preserve me' },
  roadCache: {
    distanceKm: 1.02,
    polyline: encodePolyline5([{ lat: 0, lng: 0 }, { lat: 0, lng: 0.001 }, { lat: 0, lng: 0.009 }]),
  },
};

test('RM-107: scaled distances, interpolated feet and exact final partial step survive catalog generation', () => {
  const wrongRoad = { ...feature, properties: { cpx_numero: 'D559' }, geometry: {
    type: 'LineString', coordinates: [[0, 0, 42], [0.009, 0, 42]],
  } };
  const unavailable = { ...wrongRoad, properties: { ...feature.properties, methode_d_acquisition_altimetrique: 'Pas de Z' } };
  const reversed = { ...feature, geometry: { ...feature.geometry, coordinates: [...coordinates].reverse() } };
  const { catalog, reports } = buildIgnProfiles([route], [wrongRoad, unavailable, reversed]);
  const [row] = catalog;
  assert.deepEqual(row.details.elevationProfile, [0, 0.2, 0.4, 0.6, 0.8, 1, 1.02].map(distanceKm => ({
    distanceKm, elevationFt: Math.round(1000 * distanceKm / 1.02),
  })));
  assert.equal(row.details.elevationSource, 'IGN BD TOPO · December 2026 · estimated every 200 m');
  assert.equal(row.details.elevationSourceUrl, source);
  assert.deepEqual(row.sources, [...route.sources, source]);
  assert.deepEqual(row.details.sources, row.sources);
  assert.deepEqual(row.roadCache, route.roadCache);
  assert.equal(row.details.roadNotes, route.details.roadNotes);
  assert.ok(!('elevationProfile' in route.details));
  assert.deepEqual(buildIgnProfiles(catalog, [feature]).catalog, catalog);
  assert.equal(reports[0].outliers.length, 6);
  assert.ok(Math.abs(reports[0].maxGradePercent - 304.8 / 10.2) < 1e-8);
});

test('RM-107: avoid bridging gaps and reject invalid geometry, missing road data and bad heights', () => {
  const line = (coords: number[][]) => ({ ...feature, geometry: { ...feature.geometry, coordinates: coords } });
  const gap = [line([[0, 0, 10], [0.001, 0, 10]]), line([[0.008, 0, 10], [0.009, 0, 10]])];
  assert.throws(() => buildIgnProfiles([route], gap), /0.2 km.*exceeds 25 m/);
  const shifted = (lat: number) => line([[0, lat, 10], [0.009, lat, 10]]);
  assert.throws(() => buildIgnProfiles([route], [shifted(0.00023)]), /exceeds 25 m/);
  assert.ok(buildIgnProfiles([route], [shifted(0.00022)]).reports[0].maxOffsetM > 24);
  for (const point of [[0, 0], [0, 99, 2], [0, 0, NaN], [0, 0, -1000], [0, 0, 9999]]) {
    assert.throws(() => buildIgnProfiles([route], [line([point, coordinates[1]])]), /invalid IGN/);
  }
  assert.throws(() => buildIgnProfiles([route], [{ ...feature, properties: { cpx_numero: 'D559' } }]), /no matching/);
  assert.throws(() => buildIgnProfiles([{ ...route, distanceKm: 0 }], [feature]), /distance/);
  assert.throws(() => buildIgnProfiles([{ ...route, roadCache: { ...route.roadCache, polyline: '?' } }], [feature]), /polyline/);
});

test('RM-107: CLI writes a new output file only after every road passes', t => {
  const dir = mkdtempSync(join(tmpdir(), 'rm-ign-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json'), ign = join(dir, 'ign.json'), out = join(dir, 'out.json');
  const run = () => spawnSync(process.execPath, [
    'scripts/catalog-ign-profile.mjs', '--input', input, '--ign', ign, '--out', out,
  ], { encoding: 'utf8' });
  writeFileSync(ign, JSON.stringify([feature]));
  writeFileSync(input, JSON.stringify([route, { ...route, highway: 'D559' }]));
  assert.equal(run().status, 1);
  writeFileSync(input, JSON.stringify([route]));
  const success = run();
  assert.equal(success.status, 0, success.stderr);
  assert.equal(JSON.parse(success.stdout)[0].samples, 7);
  assert.equal(run().status, 1);
  assert.deepEqual(JSON.parse(readFileSync(out, 'utf8')), buildIgnProfiles([route], [feature]).catalog);
});
