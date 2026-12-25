import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { sampleTrack, terrariumPixel } from '../scripts/catalog-terrain.mjs';

const SCRIPT_PATH = resolve('scripts/build-terrain-fallback.mjs');

function encodeValue(value: number): string {
  let v = value < 0 ? ~(value << 1) : value << 1;
  let out = '';
  while (v >= 0x20) {
    out += String.fromCharCode((0x20 | (v & 0x1f)) + 63);
    v >>= 5;
  }
  out += String.fromCharCode(v + 63);
  return out;
}

function encodePolyline5(points: Array<{ lat: number; lng: number }>): string {
  let prevLat = 0;
  let prevLng = 0;
  let out = '';
  for (const point of points) {
    const lat = Math.round(point.lat * 1e5);
    const lng = Math.round(point.lng * 1e5);
    out += encodeValue(lat - prevLat) + encodeValue(lng - prevLng);
    prevLat = lat;
    prevLng = lng;
  }
  return out;
}

function withInput(rows: unknown[], run: (inputPath: string, missingTileDir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'rm-terrain-cli-'));
  try {
    const inputPath = join(dir, 'rows.json');
    writeFileSync(inputPath, JSON.stringify(rows), 'utf8');
    run(inputPath, join(dir, 'missing-tiles'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('build-terrain-fallback --list-tiles emits sorted unique zoom 13 tiles without pngjs or tile reads', () => {
  const routeA = [
    { lat: 33.4484, lng: -112.074 },
    { lat: 33.52, lng: -111.98 },
  ];
  const routeB = [
    { lat: 33.52, lng: -111.98 },
    { lat: 33.4484, lng: -112.074 },
  ];
  const rows = [
    {
      route_id: '00000000-0000-4000-8000-000000000001',
      polyline: encodePolyline5(routeA),
      distance_km: 12,
    },
    {
      route_id: '00000000-0000-4000-8000-000000000002',
      polyline: encodePolyline5(routeB),
      distance_km: 12,
    },
  ];

  const expectedSet = new Set<string>();
  for (const line of [routeA, routeB]) {
    for (const point of sampleTrack(line, 12)) {
      const { x, y } = terrariumPixel(point.lat, point.lng, 13);
      expectedSet.add(`${x}-${y}`);
    }
  }
  const expected = [...expectedSet].sort();

  withInput(rows, (inputPath, missingTileDir) => {
    const result = spawnSync(
      process.execPath,
      [SCRIPT_PATH, inputPath, missingTileDir, '13', '--list-tiles'],
      { encoding: 'utf8' },
    );

    assert.equal(result.status, 0, result.stderr);
    const actual = JSON.parse(result.stdout);
    assert.ok(expected.length > 1);
    assert.deepEqual(actual, expected);
    for (const key of actual) {
      assert.match(key, /^\d+-\d+$/);
    }
  });
});

test('build-terrain-fallback rejects invalid zoom levels', () => {
  const rows = [
    {
      route_id: '00000000-0000-4000-8000-000000000003',
      polyline: encodePolyline5([
        { lat: 33.4484, lng: -112.074 },
        { lat: 33.46, lng: -112.05 },
      ]),
      distance_km: 3,
    },
  ];

  withInput(rows, (inputPath, missingTileDir) => {
    for (const zoom of ['10', '14']) {
      const result = spawnSync(
        process.execPath,
        [SCRIPT_PATH, inputPath, missingTileDir, zoom, '--list-tiles'],
        { encoding: 'utf8' },
      );

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Expected zoom 11, 12, or 13/);
    }
  });
});

test('build-terrain-fallback rejects out-of-region coordinates in --list-tiles mode', () => {
  const rows = [
    {
      route_id: '00000000-0000-4000-8000-000000000004',
      polyline: encodePolyline5([
        { lat: 51.5074, lng: -0.1278 },
        { lat: 51.52, lng: -0.1 },
      ]),
      distance_km: 3,
    },
  ];

  withInput(rows, (inputPath, missingTileDir) => {
    const result = spawnSync(
      process.execPath,
      [SCRIPT_PATH, inputPath, missingTileDir, '13', '--list-tiles'],
      { encoding: 'utf8' },
    );

    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /Check US route input/);
  });
});
