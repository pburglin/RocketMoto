import { stripVTControlCharacters } from 'node:util';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { summarizeTerrainProfile, terrariumPixel } from '../scripts/catalog-terrain.mjs';

const SCRIPT_PATH = join(process.cwd(), 'scripts/build-terrain-fallback.mjs');
const AUDIT_PREFIX = 'Terrain audit ';

interface TerrainStats {
  sampleCount: number;
  minFt: number;
  maxFt: number;
  belowZeroCount: number;
  steepGradeCount: number;
  maxAbsGradePct: number;
  maxAbsGradeEndKm: number;
}

interface TerrainAuditLine extends TerrainStats {
  route_id: string;
}

function encodeTerrariumMeters(meters: number): [number, number, number] {
  const raw = Math.round((meters + 32768) * 256);
  const r = Math.floor(raw / 65536) & 255;
  const g = Math.floor(raw / 256) & 255;
  const b = raw & 255;
  return [r, g, b];
}

function createFixture(
  routes: Array<{
    route_id: string;
    coords: Array<{ lat: number; lng: number }>;
    distance_km: number;
    elevationsFt: number[];
  }>,
) {
  const dir = mkdtempSync(join(tmpdir(), 'rm-terrain-diag-'));
  const tileBuffers = new Map<string, Buffer>();

  const rows = routes.map((route) => {
    const polyline = encodePolyline5(route.coords);
    // All fixture routes are short 2-point segments so sampleTrack returns exact endpoints.
    for (let i = 0; i < route.coords.length; i += 1) {
      const pt = route.coords[i];
      const { x, y, px, py } = terrariumPixel(pt.lat, pt.lng, 11);
      const name = `${x}-${y}.png`;
      let buf = tileBuffers.get(name);
      if (!buf) {
        buf = Buffer.alloc(256 * 256 * 4, 0);
        // Default opaque sea-level pixel everywhere (128, 0, 0, 255).
        for (let o = 0; o < buf.length; o += 4) {
          buf[o] = 128;
          buf[o + 3] = 255;
        }
        tileBuffers.set(name, buf);
      }
      const [r, g, b] = encodeTerrariumMeters(route.elevationsFt[i] * 0.3048);
      const offset = (py * 256 + px) * 4;
      buf[offset] = r;
      buf[offset + 1] = g;
      buf[offset + 2] = b;
      buf[offset + 3] = 255;
    }
    return { route_id: route.route_id, polyline, distance_km: route.distance_km };
  });

  for (const [name, buf] of tileBuffers.entries()) {
    writeFileSync(join(dir, name), buf);
  }
  const rowsPath = join(dir, 'rows.json');
  writeFileSync(rowsPath, JSON.stringify(rows));

  // Minimal pngjs stub so tests run without external pngjs installed.
  writeFileSync(
    join(dir, 'pngjs.js'),
    'module.exports = { PNG: { sync: { read: (data) => ({ width: 256, height: 256, data }) } } };\n',
  );

  return { dir, rowsPath };
}

function runGenerator(args: string[], nodePath: string) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    env: { ...process.env, NODE_PATH: nodePath },
  });
}

function parseAuditLines(stderr: string): TerrainAuditLine[] {
  return stderr
    .split('\n')
    .filter((line) => line.startsWith(AUDIT_PREFIX))
    .map((line) => JSON.parse(line.slice(AUDIT_PREFIX.length)) as TerrainAuditLine);
}

test('summarizeTerrainProfile reports counts, bounds, below-zero count, and max grade', () => {
  const stats = summarizeTerrainProfile([
    { distanceKm: 0, elevationFt: -50 },
    { distanceKm: 0.25, elevationFt: 0 },
    { distanceKm: 0.5, elevationFt: 123 },
    { distanceKm: 0.75, elevationFt: -1 },
    { distanceKm: 1.0, elevationFt: 20 },
  ]) as TerrainStats;

  assert.equal(stats.sampleCount, 5);
  assert.equal(stats.minFt, -50);
  assert.equal(stats.maxFt, 123);
  assert.equal(stats.belowZeroCount, 2);
  assert.equal(stats.steepGradeCount, 1);
  // Steepest adjacent segment: 123 -> -1 (124 ft over 0.25 km).
  const expectedMaxGradePct = ((124 * 0.3048) / 250) * 100;
  assert.ok(Math.abs(stats.maxAbsGradePct - expectedMaxGradePct) < 1e-9);
  assert.equal(stats.maxAbsGradeEndKm, 0.75);
});

test('summarizeTerrainProfile handles flat and exactly-15%-boundary profiles', () => {
  const flat = summarizeTerrainProfile([
    { distanceKm: 0, elevationFt: 500 },
    { distanceKm: 0.25, elevationFt: 500 },
    { distanceKm: 0.5, elevationFt: 500 },
  ]) as TerrainStats;
  assert.deepEqual(flat, {
    sampleCount: 3,
    minFt: 500,
    maxFt: 500,
    belowZeroCount: 0,
    steepGradeCount: 0,
    maxAbsGradePct: 0,
    maxAbsGradeEndKm: 0.25,
  });

  // 123 ft over 250 m is 14.99616%, below the 15% threshold.
  const boundary = summarizeTerrainProfile([
    { distanceKm: 0, elevationFt: 0 },
    { distanceKm: 0.25, elevationFt: 123 },
  ]) as TerrainStats;
  assert.equal(boundary.steepGradeCount, 0);
  assert.ok(boundary.maxAbsGradePct < 15);
  assert.equal(boundary.maxAbsGradeEndKm, 0.25);
});

test('summarizeTerrainProfile rejects invalid profiles and non-increasing distances', () => {
  assert.throws(() => summarizeTerrainProfile(null));
  assert.throws(() => summarizeTerrainProfile([{ distanceKm: 0, elevationFt: 0 }]));
  assert.throws(() =>
    summarizeTerrainProfile([
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.2, elevationFt: Number.NaN },
    ]),
  );
  assert.throws(() =>
    summarizeTerrainProfile([
      { distanceKm: 0.2, elevationFt: 0 },
      { distanceKm: 0.2, elevationFt: 10 },
    ]),
  );
  assert.throws(() =>
    summarizeTerrainProfile([
      { distanceKm: 0.2, elevationFt: 0 },
      { distanceKm: 0.1, elevationFt: 10 },
    ]),
  );
});

test('build-terrain-fallback emits diagnostics only when --diagnostics is passed and preserves default output', () => {
  const validId = '00000000-0000-4000-8000-000000000001';
  const steepId = '00000000-0000-4000-8000-000000000002';
  const zeroId = '00000000-0000-4000-8000-000000000003';
  const fixture = createFixture([
    {
      route_id: validId,
      coords: [
        { lat: 34.0, lng: -112.0 },
        { lat: 34.001, lng: -112.0 },
      ],
      distance_km: 0.25,
      elevationsFt: [-20, 40],
    },
    {
      route_id: steepId,
      coords: [
        { lat: 34.002, lng: -112.0 },
        { lat: 34.003, lng: -112.0 },
      ],
      distance_km: 0.25,
      elevationsFt: [100, 300],
    },
    {
      route_id: zeroId,
      coords: [
        { lat: 34.004, lng: -112.0 },
        { lat: 34.005, lng: -112.0 },
      ],
      distance_km: 0.25,
      elevationsFt: [0, 0],
    },
  ]);

  try {
    const defaultRun = runGenerator([fixture.rowsPath, fixture.dir, '11'], fixture.dir);
    assert.equal(defaultRun.status, 0, defaultRun.stderr);
    assert.equal(parseAuditLines(defaultRun.stderr).length, 0);
    assert.match(defaultRun.stderr, new RegExp(`Withheld ${steepId}`));
    assert.match(defaultRun.stderr, new RegExp(`Withheld ${zeroId} \\(all-zero elevation profile`));
    assert.match(stripVTControlCharacters(defaultRun.stderr), /1 retained of 3/);

    const diagRun = runGenerator(
      [fixture.rowsPath, fixture.dir, '11', '--diagnostics'],
      fixture.dir,
    );
    assert.equal(diagRun.status, 0, diagRun.stderr);
    assert.equal(diagRun.stdout, defaultRun.stdout);

    const audits = parseAuditLines(diagRun.stderr);
    assert.equal(audits.length, 3);

    assert.equal(audits[0].route_id, validId);
    assert.equal(audits[0].sampleCount, 2);
    assert.equal(audits[0].minFt, -20);
    assert.equal(audits[0].maxFt, 40);
    assert.equal(audits[0].belowZeroCount, 1);
    assert.equal(audits[0].steepGradeCount, 0);
    assert.equal(audits[0].maxAbsGradeEndKm, 0.25);

    assert.equal(audits[1].route_id, steepId);
    assert.equal(audits[1].sampleCount, 2);
    assert.equal(audits[1].minFt, 100);
    assert.equal(audits[1].maxFt, 300);
    assert.equal(audits[1].belowZeroCount, 0);
    assert.equal(audits[1].steepGradeCount, 1);
    assert.ok(audits[1].maxAbsGradePct > 15);
    assert.equal(audits[1].maxAbsGradeEndKm, 0.25);

    assert.equal(audits[2].route_id, zeroId);
    assert.equal(audits[2].sampleCount, 2);
    assert.equal(audits[2].minFt, 0);
    assert.equal(audits[2].maxFt, 0);
    assert.equal(audits[2].belowZeroCount, 0);
    assert.equal(audits[2].steepGradeCount, 0);
    assert.equal(audits[2].maxAbsGradePct, 0);
    assert.equal(audits[2].maxAbsGradeEndKm, 0.25);

    // Acceptance gates and summary stderr lines remain intact.
    assert.match(diagRun.stderr, new RegExp(`Withheld ${steepId}`));
    assert.match(diagRun.stderr, new RegExp(`Withheld ${zeroId} \\(all-zero elevation profile`));
    assert.match(stripVTControlCharacters(diagRun.stderr), /1 retained of 3/);

    // --list-tiles remains unchanged and emits no audit lines.
    const listRun = runGenerator(
      [fixture.rowsPath, fixture.dir, '11', '--list-tiles', '--diagnostics'],
      fixture.dir,
    );
    assert.equal(listRun.status, 0, listRun.stderr);
    assert.equal(parseAuditLines(listRun.stderr).length, 0);
    const tileList = JSON.parse(listRun.stdout) as string[];
    assert.ok(tileList.length > 0);
  } finally {
    rmSync(fixture.dir, { recursive: true, force: true });
  }
});
