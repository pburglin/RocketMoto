import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { analyzeTrackTurns, detectTrackSpikes } from '../scripts/catalog-track-turns.mjs';

const SCRIPT_PATH = fileURLToPath(new URL('../scripts/catalog-track-turns.mjs', import.meta.url));

const BASE_LAT = 34.0;
const BASE_LNG = -112.0;
const METERS_PER_DEG_LAT = 111_320;
const METERS_PER_DEG_LNG = METERS_PER_DEG_LAT * Math.cos((BASE_LAT * Math.PI) / 180);

function xyPoint(eastMeters, northMeters) {
  return {
    lat: BASE_LAT + northMeters / METERS_PER_DEG_LAT,
    lng: BASE_LNG + eastMeters / METERS_PER_DEG_LNG,
  };
}

function interpolateLine(startX, startY, endX, endY, steps) {
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    pts.push(xyPoint(startX + t * (endX - startX), startY + t * (endY - startY)));
  }
  return pts;
}

function buildRouteWithSpike(spikeLengthMeters, offsetMeters = 0) {
  const approach = interpolateLine(0, 0, 200, 0, 10);
  const out = interpolateLine(200, 0, 200, spikeLengthMeters, 10).slice(1);
  const back = interpolateLine(200 + offsetMeters, spikeLengthMeters, 200 + offsetMeters, 0, 10);
  const exit = interpolateLine(200 + offsetMeters, 0, 450, 0, 10).slice(1);
  return [...approach, ...out, ...back, ...exit];
}

function buildCircleLoop(circumferenceMeters, steps = 40) {
  const radius = circumferenceMeters / (2 * Math.PI);
  const pts = [];
  for (let i = 0; i <= steps; i += 1) {
    const angle = (i / steps) * Math.PI * 2;
    pts.push(xyPoint(radius * (1 - Math.cos(angle)), radius * Math.sin(angle)));
  }
  return pts;
}

function buildHairpin(legMeters, separationMeters) {
  const inbound = interpolateLine(0, 0, legMeters, 0, 20);
  const turn = [];
  const radius = separationMeters / 2;
  for (let i = 1; i <= 12; i += 1) {
    const angle = -Math.PI / 2 + (i / 12) * Math.PI;
    turn.push(xyPoint(legMeters + radius * Math.cos(angle), radius + radius * Math.sin(angle)));
  }
  const outbound = interpolateLine(legMeters, separationMeters, 0, separationMeters, 20).slice(1);
  return [...inbound, ...turn, ...outbound];
}

test('detects a short out-and-back spike and merges overlapping windows', () => {
  const track = buildRouteWithSpike(200, 2);
  const spikes = detectTrackSpikes(track);

  assert.equal(spikes.length, 1);
  const spike = spikes[0];
  assert.equal(spike.rank, 1);
  assert.ok(spike.spanMeters >= 380 && spike.spanMeters <= 430);
  assert.ok(spike.returnDistanceMeters <= 15);
  assert.ok(spike.retraceShare >= 0.9);
  assert.ok(spike.apexDistanceMeters >= 190 && spike.apexDistanceMeters <= 210);
  assert.ok(spike.score > 0);
});

test('ranks longer higher-confidence spikes ahead of shorter spikes', () => {
  const shortSpikeRow = {
    route_id: 'route-short',
    polyline: encodePolyline5(buildRouteWithSpike(80, 0)),
  };
  const longSpikeRow = {
    route_id: 'route-long',
    polyline: encodePolyline5(buildRouteWithSpike(350, 0)),
  };
  const cleanRow = {
    route_id: 'route-clean',
    polyline: encodePolyline5(interpolateLine(0, 0, 800, 0, 20)),
  };

  const report = analyzeTrackTurns([shortSpikeRow, cleanRow, longSpikeRow]);

  assert.equal(report.readOnly, true);
  assert.equal(report.reviewOnly, true);
  assert.equal(report.autoModified, false);
  assert.equal(report.networkRequests, 0);
  assert.equal(report.summary.totalRows, 3);
  assert.equal(report.summary.analyzedTracks, 3);
  assert.equal(report.summary.invalidTracks, 0);
  assert.equal(report.summary.flaggedRoutes, 2);
  assert.equal(report.rankedRoutes[0].route_id, 'route-long');
  assert.equal(report.rankedRoutes[0].rank, 1);
  assert.equal(report.rankedRoutes[1].route_id, 'route-short');
  assert.equal(report.rankedRoutes[1].rank, 2);
});

test('avoids false flags on loops, hairpins, tiny spurs, and long out-and-back rides', () => {
  // 80 m and 400 m closed loops (low retrace share)
  assert.deepEqual(detectTrackSpikes(buildCircleLoop(80, 32)), []);
  assert.deepEqual(detectTrackSpikes(buildCircleLoop(400, 48)), []);

  // Hairpin with 30 m separation (> 15 m return tolerance)
  assert.deepEqual(detectTrackSpikes(buildHairpin(300, 30)), []);

  // Tiny 25 m out / 25 m back spur (50 m total < 80 m minimum)
  assert.deepEqual(detectTrackSpikes(buildRouteWithSpike(25, 0)), []);

  // Deliberate long 2500 m out-and-back route (5000 m total > 1500 m max)
  const out = interpolateLine(0, 0, 2500, 0, 100);
  const back = interpolateLine(2500, 0, 0, 0, 100).slice(1);
  assert.deepEqual(detectTrackSpikes([...out, ...back]), []);
});

test('reports malformed tracks safely and excludes private fields and raw polylines', () => {
  const spikeTrack = buildRouteWithSpike(150, 0);
  const report = analyzeTrackTurns([
    null,
    { polyline: encodePolyline5(spikeTrack) },
    { route_id: 'no-poly', polyline: '' },
    { route_id: 'bad-poly', polyline: 'invalid\x00bytes' },
    { route_id: 'one-point', polyline: encodePolyline5([xyPoint(0, 0)]) },
    { route_id: 'zero-length', polyline: encodePolyline5([xyPoint(0, 0), xyPoint(0, 0)]) },
    {
      route_id: 'public-ok',
      polyline: encodePolyline5(spikeTrack),
      created_by: '00000000-0000-0000-0000-000000000099',
      email: 'rider@example.invalid',
      notes: 'private-note',
    },
  ]);

  assert.equal(report.summary.totalRows, 7);
  assert.equal(report.summary.invalidTracks, 6);
  assert.equal(report.summary.analyzedTracks, 1);
  assert.equal(report.summary.flaggedRoutes, 1);
  assert.deepEqual(
    report.invalidTracks.map((item) => item.reason),
    [
      'invalid_row',
      'missing_route_id',
      'missing_polyline',
      'invalid_polyline',
      'insufficient_points',
      'zero_length_track',
    ],
  );

  const serialized = JSON.stringify(report);
  for (const forbidden of ['created_by', 'rider@example.invalid', 'private-note', '"polyline":']) {
    assert.equal(serialized.includes(forbidden), false, `report leaked ${forbidden}`);
  }
});

test('detects subtle divider return slightly offset under 15 m threshold', () => {
  // Outbound and inbound legs separated by 10 m, total spike ~300 m.
  const track = buildRouteWithSpike(150, 10);
  const spikes = detectTrackSpikes(track);

  assert.equal(spikes.length, 1);
  assert.ok(spikes[0].returnDistanceMeters <= 15);
  assert.ok(spikes[0].retraceShare >= 0.85);
});

function withTempDir(fn: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), 'rocketmoto-track-turns-'));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function runCli(args: string[], options: { input?: string } = {}) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], {
    encoding: 'utf8',
    input: options.input,
  });
}

test('CLI writes a new report file with mode 0600 without modifying input', () => {
  withTempDir((dir) => {
    const inputPath = join(dir, 'routes.json');
    const outputPath = join(dir, 'report.json');
    const inputContent = JSON.stringify([
      { route_id: 'spike-route', polyline: encodePolyline5(buildRouteWithSpike(200, 0)) },
    ]);
    writeFileSync(inputPath, inputContent, 'utf8');

    const result = runCli(['--input', inputPath, '--out', outputPath]);

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, '');
    assert.equal(readFileSync(inputPath, 'utf8'), inputContent);

    const report = JSON.parse(readFileSync(outputPath, 'utf8'));
    assert.equal(report.readOnly, true);
    assert.equal(report.summary.flaggedRoutes, 1);
    assert.equal(report.rankedRoutes[0].route_id, 'spike-route');

    if (process.platform !== 'win32') {
      assert.equal(statSync(outputPath).mode & 0o777, 0o600);
    }
  });
});

test('CLI refuses to overwrite the input file directly or via symlink', () => {
  withTempDir((dir) => {
    const inputPath = join(dir, 'routes.json');
    const linkPath = join(dir, 'routes-link.json');
    const inputContent = JSON.stringify([
      { route_id: 'spike-route', polyline: encodePolyline5(buildRouteWithSpike(150, 0)) },
    ]);
    writeFileSync(inputPath, inputContent, 'utf8');
    symlinkSync(inputPath, linkPath);

    const directResult = runCli(['--input', inputPath, '--out', inputPath]);
    assert.notEqual(directResult.status, 0);
    assert.match(directResult.stderr, /must not match input path/i);
    assert.equal(readFileSync(inputPath, 'utf8'), inputContent);

    const symlinkResult = runCli(['--input', inputPath, '--out', linkPath]);
    assert.notEqual(symlinkResult.status, 0);
    assert.match(symlinkResult.stderr, /must not match input path/i);
    assert.equal(readFileSync(inputPath, 'utf8'), inputContent);
  });
});

test('CLI refuses to overwrite an existing output file directly or via symlink', () => {
  withTempDir((dir) => {
    const inputPath = join(dir, 'routes.json');
    const existingOutPath = join(dir, 'existing-report.json');
    const linkOutPath = join(dir, 'existing-report-link.json');
    const sentinel = '{"keep":"existing"}\n';

    writeFileSync(
      inputPath,
      JSON.stringify([{ route_id: 'clean', polyline: encodePolyline5(interpolateLine(0, 0, 500, 0, 10)) }]),
      'utf8',
    );
    writeFileSync(existingOutPath, sentinel, 'utf8');
    symlinkSync(existingOutPath, linkOutPath);

    const directResult = runCli(['--input', inputPath, '--out', existingOutPath]);
    assert.notEqual(directResult.status, 0);
    assert.match(directResult.stderr, /already exists/i);
    assert.equal(readFileSync(existingOutPath, 'utf8'), sentinel);

    const symlinkResult = runCli(['--input', inputPath, '--out', linkOutPath]);
    assert.notEqual(symlinkResult.status, 0);
    assert.match(symlinkResult.stderr, /already exists/i);
    assert.equal(readFileSync(existingOutPath, 'utf8'), sentinel);
  });
});

test('CLI sanitizes invalid JSON errors without echoing private input text', () => {
  const secret = 'PRIVATE_RIDER_SECRET_MARKER_12345';
  const badPayload = `${secret} not valid json`;

  const stdinResult = runCli([], { input: badPayload });
  assert.notEqual(stdinResult.status, 0);
  assert.equal(stdinResult.stderr.trim(), 'Invalid JSON input.');
  assert.equal(stdinResult.stderr.includes(secret), false);
  assert.equal(stdinResult.stdout.includes(secret), false);

  withTempDir((dir) => {
    const badFilePath = join(dir, 'bad.json');
    writeFileSync(badFilePath, badPayload, 'utf8');

    const fileResult = runCli(['--input', badFilePath]);
    assert.notEqual(fileResult.status, 0);
    assert.equal(fileResult.stderr.trim(), 'Invalid JSON input.');
    assert.equal(fileResult.stderr.includes(secret), false);
    assert.equal(fileResult.stdout.includes(secret), false);
  });
});
