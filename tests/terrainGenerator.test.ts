import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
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

test('build-terrain-fallback --tile-paths with --list-tiles emits sorted unique zoom/x/y paths at zoom 12 and 13', () => {
  const usRouteA = [
    { lat: 33.4484, lng: -112.074 },
    { lat: 33.52, lng: -111.98 },
  ];
  const usRouteB = [
    { lat: 33.52, lng: -111.98 },
    { lat: 33.4484, lng: -112.074 },
  ];
  const worldRouteA = [
    { lat: 51.5074, lng: -0.1278 },
    { lat: 51.58, lng: -0.02 },
  ];
  const worldRouteB = [
    { lat: 51.58, lng: -0.02 },
    { lat: 51.5074, lng: -0.1278 },
  ];

  const cases = [
    { zoom: 12, world: false, lines: [usRouteA, usRouteB] },
    { zoom: 12, world: true, lines: [worldRouteA, worldRouteB] },
    { zoom: 13, world: false, lines: [usRouteA, usRouteB] },
    { zoom: 13, world: true, lines: [worldRouteA, worldRouteB] },
  ];

  for (const { zoom, world, lines } of cases) {
    const rows = lines.map((line, index) => ({
      route_id: `00000000-0000-4000-8000-00000000001${index}`,
      polyline: encodePolyline5(line),
      distance_km: 12,
    }));

    const expectedSet = new Set<string>();
    for (const line of lines) {
      for (const point of sampleTrack(line, 12)) {
        const { x, y } = terrariumPixel(point.lat, point.lng, zoom);
        expectedSet.add(`${zoom}/${x}/${y}`);
      }
    }
    const expected = [...expectedSet].sort();
    const args = world
      ? [String(zoom), '--list-tiles', '--tile-paths', '--world']
      : [String(zoom), '--list-tiles', '--tile-paths'];

    withInput(rows, (inputPath, missingTileDir) => {
      const result = spawnSync(
        process.execPath,
        [SCRIPT_PATH, inputPath, missingTileDir, ...args],
        { encoding: 'utf8' },
      );

      assert.equal(result.status, 0, result.stderr);
      const actual = JSON.parse(result.stdout);
      assert.ok(expected.length > 1);
      assert.deepEqual(actual, expected);
      assert.equal(new Set(actual).size, actual.length);
      for (const key of actual) {
        assert.match(key, new RegExp(`^${zoom}/\\d+/\\d+$`));
        assert.doesNotMatch(key, /^\d+-\d+$/);
      }
    });
  }
});

test('build-terrain-fallback rejects duplicate CLI flags', () => {
  const rows = [
    {
      route_id: '00000000-0000-4000-8000-000000000020',
      polyline: encodePolyline5([
        { lat: 33.4484, lng: -112.074 },
        { lat: 33.46, lng: -112.05 },
      ]),
      distance_km: 3,
    },
  ];

  const duplicateFlagSets = [
    ['13', '--list-tiles', '--tile-paths', '--tile-paths'],
    ['12', '--list-tiles', '--list-tiles', '--tile-paths'],
    ['13', '--world', '--world', '--list-tiles', '--tile-paths'],
  ];

  withInput(rows, (inputPath, missingTileDir) => {
    for (const args of duplicateFlagSets) {
      const result = spawnSync(
        process.execPath,
        [SCRIPT_PATH, inputPath, missingTileDir, ...args],
        { encoding: 'utf8' },
      );

      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /Expected optional|duplicate/i);
    }
  });
});

test('build-terrain-fallback --tile-paths --world withholds all-zero profiles and retains nonzero constant profiles', () => {
  const zoom = 13;
  const zeroRouteId = '00000000-0000-4000-8000-000000000030';
  const nonzeroRouteId = '00000000-0000-4000-8000-000000000031';
  const zeroLine = [
    { lat: 51.5074, lng: -0.1278 },
    { lat: 51.515, lng: -0.12 },
  ];
  const nonzeroLine = [
    { lat: 48.8566, lng: 2.3522 },
    { lat: 48.864, lng: 2.36 },
  ];
  const zeroPolyline = encodePolyline5(zeroLine);
  const nonzeroPolyline = encodePolyline5(nonzeroLine);
  const rows = [
    { route_id: zeroRouteId, polyline: zeroPolyline, distance_km: 1 },
    { route_id: nonzeroRouteId, polyline: nonzeroPolyline, distance_km: 1 },
  ];
  const nonzeroSamples = sampleTrack(nonzeroLine, 1);

  withInput(rows, (inputPath) => {
    const workDir = dirname(inputPath);
    const tileDir = join(workDir, 'tiles');
    const stubDir = join(workDir, 'node_modules', 'pngjs');
    const stubPath = resolve(stubDir, 'index.js');
    const preloadPath = join(workDir, 'preload-pngjs.cjs');
    mkdirSync(stubDir, { recursive: true });
    writeFileSync(
      stubPath,
      [
        "'use strict';",
        'exports.PNG = { sync: { read(buf) {',
        '  const data = Buffer.alloc(256 * 256 * 4);',
        '  for (let i = 0; i < data.length; i += 4) {',
        '    data[i] = buf[0]; data[i + 1] = buf[1]; data[i + 2] = buf[2]; data[i + 3] = 255;',
        '  }',
        '  return { width: 256, height: 256, data };',
        '} } };',
      ].join('\n'),
      'utf8',
    );
    writeFileSync(
      preloadPath,
      [
        "'use strict';",
        `const stub = require(${JSON.stringify(stubPath)});`,
        'try {',
        "  const resolved = require.resolve('pngjs', { paths: [process.cwd()] });",
        '  require.cache[resolved] = { id: resolved, filename: resolved, loaded: true, exports: stub };',
        '} catch (error) {',
        "  if (!error || error.code !== 'MODULE_NOT_FOUND') throw error;",
        '}',
      ].join('\n'),
      'utf8',
    );

    const writeTiles = (line: Array<{ lat: number; lng: number }>, rgb: [number, number, number]) => {
      for (const point of sampleTrack(line, 1)) {
        const { x, y } = terrariumPixel(point.lat, point.lng, zoom);
        const nestedDir = join(tileDir, String(zoom), String(x));
        mkdirSync(nestedDir, { recursive: true });
        writeFileSync(join(nestedDir, `${y}.png`), Buffer.from(rgb));
        writeFileSync(join(nestedDir, `${y}.json`), JSON.stringify('srtm/sample.hgt'), 'utf8');
      }
    };

    writeTiles(zeroLine, [128, 0, 0]); // 0 m -> 0 ft
    writeTiles(nonzeroLine, [128, 100, 0]); // 100 m -> 328 ft

    const result = spawnSync(
      process.execPath,
      ['--require', preloadPath, SCRIPT_PATH, inputPath, tileDir, String(zoom), '--tile-paths', '--world'],
      {
        encoding: 'utf8',
        env: { ...process.env, NODE_PATH: join(workDir, 'node_modules') },
      },
    );

    assert.equal(result.status, 0, result.stderr);
    assert.match(
      result.stderr,
      new RegExp(`Withheld ${zeroRouteId} \\(all-zero elevation profile; manual review required\\)`),
    );
    assert.match(stripVTControlCharacters(result.stderr), /1 retained of 2/);

    const output = JSON.parse(result.stdout);
    assert.equal(zeroRouteId in output, false);
    assert.deepEqual(output[nonzeroRouteId], [
      createHash('sha256').update(nonzeroPolyline).digest('hex'),
      nonzeroSamples.map(() => 328),
      'world:srtm',
    ]);
  });
});
