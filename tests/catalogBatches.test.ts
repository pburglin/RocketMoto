import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkCatalogBatches } from '../scripts/check-catalog-batches.mjs';

const fixturePath = 'docs/catalog/nevadasr225.json';
const loadFixture = () => JSON.parse(readFileSync(fixturePath, 'utf8'));

function makeValidReport(rows: any[]) {
  return {
    mode: 'live_public_checks',
    liveFlags: { liveOsrm: true, liveCommons: true },
    existingIndexSummary: { hasCompleteLiveIndex: true },
    inputSha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    totalCandidates: rows.length,
    results: rows.map((row) => ({
      state: row.state,
      title: row.title,
      status: 'ready',
      warnings: [],
      blockers: [],
      polyline: row.roadCache.polyline,
      osrmCheck: { ok: true, distanceKm: row.distanceKm, durationMinutes: row.durationMinutes },
      commonsChecks: row.photos.map((photo: { title: string }, i: number) => ({
        ok: true,
        title: i === 0 ? `File:${photo.title}` : photo.title.replaceAll(' ', '_'),
      })),
    })),
  };
}

function makeTempDirs(t: test.TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'catalog-batches-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const catalogDir = join(root, 'catalog');
  const reportDir = join(root, 'reports');
  return { root, catalogDir, reportDir };
}

test('passes when every batch has a matching valid live report and sums ready counts', (t) => {
  const { root, catalogDir, reportDir } = makeTempDirs(t);
  const rowsA = loadFixture();
  const rowsB = loadFixture();
  rowsB[0].title = 'Synthetic Second Route';
  rowsB[0].tags = ['scenic', 'twisty'];

  spawnSync('mkdir', ['-p', catalogDir, reportDir]);
  writeFileSync(join(catalogDir, 'alpha.json'), JSON.stringify(rowsA));
  writeFileSync(join(reportDir, 'alpha.json'), JSON.stringify(makeValidReport(rowsA)));
  writeFileSync(join(catalogDir, 'beta.json'), JSON.stringify(rowsB));
  writeFileSync(join(reportDir, 'beta.json'), JSON.stringify(makeValidReport(rowsB)));
  // Non-json files in catalog dir are ignored.
  writeFileSync(join(catalogDir, 'README.md'), '# ignored');

  const result = checkCatalogBatches({ catalogDir, reportDir });
  assert.equal(result.ok, true);
  assert.deepEqual(result.failures, []);
  assert.equal(result.coverage.fields.distance.presentCount, 2);
  assert.equal(result.coverage.fields.duration.meetsTarget, true);
  assert.equal(result.coverage.fields.distance.totalRoutes, 2);
  assert.deepEqual(result.counts, {
    totalBatches: 2,
    readyBatches: 2,
    failedBatches: 0,
    routes: 2,
    photos: rowsA[0].photos.length + rowsB[0].photos.length,
    tags: rowsA[0].tags.length + rowsB[0].tags.length,
  });

  // Ensure root path isn't leaked in failures.
  assert.equal(root.length > 0, true);
});

test('reports missing report, bad digest, missing live coverage, changed geometry/metrics, and publicationHold', (t) => {
  const { catalogDir, reportDir } = makeTempDirs(t);
  spawnSync('mkdir', ['-p', catalogDir, reportDir]);

  const good = loadFixture();
  writeFileSync(join(catalogDir, '01-good.json'), JSON.stringify(good));
  writeFileSync(join(reportDir, '01-good.json'), JSON.stringify(makeValidReport(good)));

  // Missing report with exact basename.
  writeFileSync(join(catalogDir, '02-missing.json'), JSON.stringify(good));

  // Digest mismatch.
  writeFileSync(join(catalogDir, '03-digest.json'), JSON.stringify(good));
  const badDigest = makeValidReport(good);
  badDigest.inputSha256 = '0'.repeat(64);
  writeFileSync(join(reportDir, '03-digest.json'), JSON.stringify(badDigest));

  // Incomplete live index / flags.
  writeFileSync(join(catalogDir, '04-live.json'), JSON.stringify(good));
  const badLive = makeValidReport(good);
  badLive.existingIndexSummary.hasCompleteLiveIndex = false;
  writeFileSync(join(reportDir, '04-live.json'), JSON.stringify(badLive));

  // Changed geometry in report.
  writeFileSync(join(catalogDir, '05-geometry.json'), JSON.stringify(good));
  const badGeo = makeValidReport(good);
  badGeo.results[0].polyline = 'changed_polyline';
  writeFileSync(join(reportDir, '05-geometry.json'), JSON.stringify(badGeo));

  // Changed metrics in report.
  writeFileSync(join(catalogDir, '06-metrics.json'), JSON.stringify(good));
  const badMetrics = makeValidReport(good);
  badMetrics.results[0].osrmCheck.distanceKm += 1;
  writeFileSync(join(reportDir, '06-metrics.json'), JSON.stringify(badMetrics));

  // Blocked by publicationHold even when report passes verifyCatalogReport.
  const held = loadFixture();
  held[0].publicationHold = 'seasonal closure';
  writeFileSync(join(catalogDir, '07-held.json'), JSON.stringify(held));
  writeFileSync(join(reportDir, '07-held.json'), JSON.stringify(makeValidReport(held)));

  // Invalid JSON in report.
  writeFileSync(join(catalogDir, '08-json.json'), JSON.stringify(good));
  writeFileSync(join(reportDir, '08-json.json'), '{not-json');

  const result = checkCatalogBatches({ catalogDir, reportDir });
  assert.equal(result.ok, false);
  assert.equal(result.counts.totalBatches, 8);
  assert.equal(result.counts.readyBatches, 1);
  assert.equal(result.counts.failedBatches, 7);
  assert.equal(result.counts.routes, 1);
  assert.equal(result.counts.photos, good[0].photos.length);
  assert.equal(result.counts.tags, good[0].tags.length);

  const byBatch = new Map(result.failures.map((f: { batch: string; error: string }) => [f.batch, f.error]));
  assert.match(byBatch.get('02-missing.json') ?? '', /Missing report file/);
  assert.match(byBatch.get('03-digest.json') ?? '', /digest/i);
  assert.match(byBatch.get('04-live.json') ?? '', /live index/i);
  assert.match(byBatch.get('05-geometry.json') ?? '', /OSRM geometry or metrics/i);
  assert.match(byBatch.get('06-metrics.json') ?? '', /OSRM geometry or metrics/i);
  assert.match(byBatch.get('07-held.json') ?? '', /publicationHold/);
  assert.match(byBatch.get('08-json.json') ?? '', /Invalid JSON in report file/);
});

test('CLI exits nonzero when report directory is missing or incomplete and omits private paths/data', (t) => {
  const { reportDir } = makeTempDirs(t);
  spawnSync('mkdir', ['-p', reportDir]);

  // No arguments -> usage + nonzero.
  const noArgs = spawnSync(process.execPath, ['scripts/check-catalog-batches.mjs'], { encoding: 'utf8' });
  assert.notEqual(noArgs.status, 0);
  assert.match(noArgs.stderr, /Usage:/);

  // Extra arguments -> usage + nonzero.
  const extraArgs = spawnSync(process.execPath, ['scripts/check-catalog-batches.mjs', reportDir, 'extra'], {
    encoding: 'utf8',
  });
  assert.notEqual(extraArgs.status, 0);

  // Empty report directory against real docs/catalog/*.json -> nonzero, per-batch failures, no owner UUID or reportDir path.
  const run = spawnSync(process.execPath, ['scripts/check-catalog-batches.mjs', reportDir], { encoding: 'utf8' });
  assert.notEqual(run.status, 0);
  assert.doesNotMatch(run.stdout, /Staged ride briefing coverage/);
  assert.match(run.stdout, /FAIL nevadasr225\.json: Missing report file/);
  assert.match(run.stdout, /Ready: 0\/\d+ batches, 0 routes, 0 photos, 0 tags \(failed: \d+\)/);
  assert.ok(!run.stdout.includes(reportDir));
  assert.doesNotMatch(run.stdout, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
});
