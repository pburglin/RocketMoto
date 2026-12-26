import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, writeFileSync, readdirSync, readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { decodePolyline5, haversineMeters } from '../scripts/catalog-corridors.mjs';
import { isEndpointDup, projectPointToSegment } from '../scripts/catalog-reconcile.mjs';
import { resolveCommonsCredit } from '../src/lib/commonsCredit.ts';
import { buildElevationStats } from '../src/lib/rideBriefing.ts';
import { isTerrainEstimate } from '../src/lib/terrainEstimate.ts';
import { extractRouteProvenance } from '../src/lib/routeConfidence.ts';
import { buildCatalogImport, verifyCatalogReport } from '../scripts/build-catalog-import.mjs';

const owner = '12345678-1234-4234-8234-123456789012';
const input = 'docs/catalog/nevadasr225.json';
const fixture = () => JSON.parse(readFileSync(input, 'utf8'));
function extractPayload(sql: string) {
  const pieces = sql.split('$rm_data$');
  assert.equal(pieces.length, 3);
  assert.equal(sql.split('$rm_import$').length, 3);
  return JSON.parse(pieces[1]);
}

test('reviewed import is deterministic, atomic and guards duplicate titles and both endpoint orientations', () => {
  const rows = fixture();
  const { sql, counts } = buildCatalogImport(rows, owner);
  assert.equal(sql, buildCatalogImport(rows, owner).sql);
  assert.deepEqual(counts, { routes: 1, photos: 2, tags: 3 });
  const [row] = extractPayload(sql);
  assert.deepEqual(row.details.waypoints, rows[0].details.waypoints);
  assert.deepEqual(row.roadCache, rows[0].roadCache);
  assert.deepEqual(row.photos[0], { url: rows[0].photos[0].url, caption: rows[0].photos[0].caption, order: 0 });
  assert.match(sql, /begin;[\s\S]*lock table public\.routes in share row exclusive mode;[\s\S]*commit;\s*$/);
  assert.ok(sql.includes(`v_owner constant uuid := '${owner}'::uuid`));
  assert.match(sql, /not exists \(select 1 from public\.users where id = v_owner\)/);
  assert.match(sql, /lower\(btrim\(r\.title\)\) = lower\(btrim\(item->>'title'\)\)/);
  for (const endpoint of ['start_point', 'end_point']) {
    for (const point of ['first_point', 'last_point']) {
      assert.ok(sql.includes(`st_dwithin(r.${endpoint}::geography, ${point}::geography, 100)`));
    }
  }
  assert.ok(sql.indexOf('continue;') < sql.indexOf('insert into public.routes'));
  for (const table of ['routes', 'route_tags', 'route_stages', 'route_road_cache', 'route_photos']) {
    assert.ok(sql.includes('insert into public.' + table + ' '));
  }
  assert.match(sql, /item#>'\{details,waypoints\}'/);
  assert.match(sql, /inserted=%, skipped_duplicates=%, stages=%, road_cache=%, photos=%, tags=%/);
  assert.doesNotMatch(sql, /\b(update|delete|execute|truncate|drop)\b/i);
});

test('SQL treats captions and quoted titles as data and omits unapproved metadata', () => {
  const rows = fixture();
  const row = rows[0];
  row.title = "O'Brien $rm_import$ $rm_data$ $$ ; --";
  row.photos[0].caption += " $rm_data$::jsonb; end; $rm_import$; select 'x';";
  row.details.privateNotes = 'omit-this';
  row.created_by = 'omit-this';
  row.photos[0].owner = 'omit-this';
  row.details.waypoints[1].note = 'omit-this';
  const { sql } = buildCatalogImport(rows, owner);
  const [payload] = extractPayload(sql);
  assert.equal(payload.title, row.title);
  assert.equal(payload.photos[0].caption, row.photos[0].caption);
  assert.doesNotMatch(sql, /omit-this/);
  for (const value of [undefined, null, '', 'owner', owner + "'; commit; --"]) {
    assert.throws(() => buildCatalogImport(rows, value), /owner UUID/);
  }
});

test('one invalid row prevents generation of the entire batch', () => {
  const [row] = fixture();
  const [first, second] = row.photos;
  const cache = row.roadCache;
  for (const invalid of [
    null, { title: ' ' }, { description: 'bad\u0000text' }, { start: { lat: 91, lng: 0 } },
    { end: row.start }, { durationMinutes: 1.5 }, { distanceKm: -1 },
    { tags: [] }, { tags: ['street', ' STREET '] }, { tags: [';'] },
    { photos: [first] }, { photos: [first, { ...second, caption: ' ' }] },
    { photos: [first, { ...second, order: 0 }] }, { photos: [first, { ...first, order: 1 }] },
    { photos: [first, { ...second, attribution: 'unmatched author' }] },
    { photos: [first, { ...second, url: 'javascript:alert(1)' }] },
    { details: { ...row.details, sources: ['http://example.org'] } },
    { details: { ...row.details, waypoints: [row.start] } },
    { via: row.via.slice().reverse() }, { roadCache: null },
    { roadCache: { ...cache, polyline: 'bad' } }, { roadCache: { ...cache, durationMinutes: 2 } },
    { distanceKm: 1, roadCache: { ...cache, distanceKm: 1 } },
    { via: undefined, details: { ...row.details, waypoints: [row.start, ...row.via.slice().reverse(), row.end] } },
    { via: undefined, details: { ...row.details, waypoints: [row.start, { lat: 0, lng: 0 }, row.end] } },
  ]) {
    assert.throws(() => buildCatalogImport([row, invalid && { ...row, ...invalid }], owner), /Row 2/);
  }
  for (const bad of [null, [], {}, row]) assert.throws(() => buildCatalogImport(bad, owner), /array/);
});

function liveReport(rows = fixture()) {
  return {
    mode: 'live_public_checks',
    liveFlags: { liveOsrm: true, liveCommons: true },
    existingIndexSummary: { hasCompleteLiveIndex: true },
    inputSha256: createHash('sha256').update(JSON.stringify(rows)).digest('hex'),
    totalCandidates: rows.length,
    results: rows.map((row: any) => ({
      state: row.state, title: row.title, status: 'ready', warnings: [], blockers: [],
      polyline: row.roadCache.polyline,
      osrmCheck: { ok: true, distanceKm: row.distanceKm, durationMinutes: row.durationMinutes },
      commonsChecks: row.photos.map((photo: { title: string }, i: number) => ({
        ok: true, title: i === 0 ? 'File:' + photo.title : photo.title.replaceAll(' ', '_'),
      })),
    })),
  };
}

test('CLI requires a paired live report and explicit owner before writing a fresh SQL file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-import-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'review.sql');
  const report = join(dir, 'report.json');
  const run = (...args: string[]) => spawnSync(process.execPath, [
    'scripts/build-catalog-import.mjs', '--input', input, '--out', out, ...args,
  ], { encoding: 'utf8' });
  const args = ['--owner', owner, '--report', report];
  assert.match(run('--owner', owner).stderr, /--report/);
  assert.match(run('--report', report).stderr, /--owner/);
  writeFileSync(report, JSON.stringify({ ...liveReport(), inputSha256: 'stale' }));
  assert.match(run(...args).stderr, /input digest/);
  assert.equal(existsSync(out), false);
  writeFileSync(report, JSON.stringify(liveReport()));
  const success = run(...args);
  assert.equal(success.status, 0, success.stderr);
  assert.doesNotMatch(success.stdout, new RegExp(owner));
  assert.equal(run(...args).status, 1);
  assert.equal(readFileSync(out, 'utf8'), buildCatalogImport(fixture(), owner).sql);
});

test('report must cover the same parsed input, full live checks, complete index and ordered rows', () => {
  const rows = readBatch('france-highways.json');
  const report = liveReport(rows);
  verifyCatalogReport(rows, report);
  for (const changes of [
    { mode: 'offline' }, { liveFlags: { liveOsrm: true } }, { liveFlags: { liveCommons: true } },
    { existingIndexSummary: { hasCompleteLiveIndex: false } }, { inputSha256: undefined },
    { totalCandidates: 1 }, { results: report.results.slice(0, 1) }, { results: [...report.results].reverse() },
  ]) assert.throws(() => verifyCatalogReport(rows, { ...report, ...changes }), /Invalid report/);
  rows[0].description += ' changed';
  assert.throws(() => verifyCatalogReport(rows, report), /input digest/);
});

test('report rejects unresolved warnings and mismatched OSRM or Commons evidence', () => {
  const rows = fixture();
  const report = liveReport(rows);
  const [result] = report.results;
  const [first, second] = result.commonsChecks;
  verifyCatalogReport(rows, report);
  for (const changes of [
    { title: 'Other' }, { state: 'CA' }, { status: 'needs_review' }, { warnings: ['review'] },
    { blockers: ['invalid'] }, { warnings: undefined }, { blockers: null },
    { polyline: 'different' }, { osrmCheck: null }, { osrmCheck: { ...result.osrmCheck, ok: false } },
    { osrmCheck: { ...result.osrmCheck, distanceKm: 1 } },
    { osrmCheck: { ...result.osrmCheck, durationMinutes: 1 } },
    { commonsChecks: [] }, { commonsChecks: [first] }, { commonsChecks: [first, first] },
    { commonsChecks: [first, { ...second, ok: false }] },
    { commonsChecks: [first, { ...second, title: 'File:Other.jpg' }] },
  ]) {
    assert.throws(() => verifyCatalogReport(rows, { ...report, results: [{ ...result, ...changes }] }), /report row 1/);
  }
});

const expectedBatches = {
  'arizona-alpine-north.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-douglas-east.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-cactus-forest.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-highways.json': { routes: 3, photos: 6, tags: 9 },
  'arizona-southeast.json': { routes: 2, photos: 4, tags: 6 },
  'arizona-sr188.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr286.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr288.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr289.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr79.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr83-south.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr85.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr86.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr90.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr92.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-seven-springs.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr95.json': { routes: 1, photos: 2, tags: 3 },
  'washington-sr11.json': { routes: 1, photos: 2, tags: 3 },
  'washington-sr14.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr211.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr279.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr46.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr313.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-spring.json': { routes: 1, photos: 2, tags: 3 },
  'oregon-or34.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-us60-east.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-tonalea.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-mesa.json': { routes: 1, photos: 2, tags: 3 },
  'oregon-us101.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-echo-cliffs.json': { routes: 3, photos: 6, tags: 9 },
  'arizona-rim-highways.json': { routes: 2, photos: 4, tags: 6 },
  'arizona-us93-south.json': { routes: 2, photos: 4, tags: 6 },
  'arizona-us60-west.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr64.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr89.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-us180.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-sr73.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-topock.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-us70.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-us93.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-us89.json': { routes: 1, photos: 2, tags: 3 },
  'arizona-white-mountains.json': { routes: 2, photos: 4, tags: 6 },
  'california-ca25.json': { routes: 1, photos: 2, tags: 3 },
  'california-ca94.json': { routes: 1, photos: 2, tags: 3 },
  'california-highways.json': { routes: 1, photos: 2, tags: 3 },
  'california-j41.json': { routes: 1, photos: 2, tags: 3 },
  'california-palomar.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-coal-creek.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-grand-mesa.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-co141.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-co114.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-co125.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-ar7.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-ar23.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-ar88.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-ar27.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-glenn.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-rich.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-delta.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-parks.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-bank.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-camden.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-dragon.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-gordo.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-paint.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-coffee.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-marsh.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-northern.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-shore.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-roundtop.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-waimea.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-sawtooth.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-salmon.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-pine.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-elkcity.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-banks.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-windward.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-alton.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-stone.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-gorge.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-blackmt.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-snake.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-prairie.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-landsky.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-wetlands.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-glacial.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-pony.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-freedom.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-harlanky.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-grandla.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-leveela.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-boomla.json': { routes: 1, photos: 2, tags: 2 },
  'massachusetts-mohawkma.json': { routes: 1, photos: 2, tags: 2 },
  'massachusetts-driftma.json': { routes: 1, photos: 2, tags: 2 },
  'massachusetts-otisma.json': { routes: 1, photos: 2, tags: 2 },
  'massachusetts-pondma.json': { routes: 1, photos: 2, tags: 2 },
  'nevada-sr359.json': { routes: 1, photos: 2, tags: 2 },
  'nevada-sr206.json': { routes: 1, photos: 2, tags: 2 },
  'massachusetts-annma.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-chicotla.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-bayoula.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-frenchla.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-pointla.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-horsela.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-bushla.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-riverla.json': { routes: 1, photos: 2, tags: 2 },
  'louisiana-boeufla.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-ridgeky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-ohioky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-tenky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-caveky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-musicky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-riverky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-highky.json': { routes: 1, photos: 2, tags: 2 },
  'kentucky-fallsky.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-frontier.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-smoky.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-vistas.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-ks66.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-dunes.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-monroe.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-morgan.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-flint.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-gypsum.json': { routes: 1, photos: 2, tags: 2 },
  'kansas-postrock.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-wabash.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-brown.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-nineveh.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-sugar.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-bass.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-valpo.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-ohioin.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-in43.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-in450.json': { routes: 1, photos: 2, tags: 2 },
  'indiana-paoli.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-kankakee.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-peruil.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-orchards.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-giantcity.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-starved.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-blackjack.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-belvidere.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-salem.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-bluffil.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-derinda.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-scales.json': { routes: 1, photos: 2, tags: 2 },
  'illinois-rockriver.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-clearwater.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-losttrail.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-elkriver.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-lochsa.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-whitebird.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-craters.json': { routes: 1, photos: 2, tags: 2 },
  'idaho-lemhi.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-volcano.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-makapuu.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-hana.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-kohala.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-kona.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-hamakua.json': { routes: 1, photos: 2, tags: 2 },
  'hawaii-cook.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-forge.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-roast.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-quiet.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-chaplin.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-morris.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-sharon.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-baltic.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-kent.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-plateau.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-gulf.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-lake.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-rim.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-sky.json': { routes: 1, photos: 2, tags: 2 },
  'alabama-trace.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-durham.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-griswold.json': { routes: 1, photos: 2, tags: 2 },
  'connecticut-waramaug.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-eklutna.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-seward.json': { routes: 1, photos: 2, tags: 2 },
  'alaska-sterling.json': { routes: 1, photos: 2, tags: 2 },
  'arkansas-st-francis.json': { routes: 1, photos: 2, tags: 2 },
  'arkansas-ar125.json': { routes: 1, photos: 2, tags: 2 },
  'arkansas-ar141.json': { routes: 1, photos: 2, tags: 2 },
  'arkansas-ar154.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-us71.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-ar309.json': { routes: 1, photos: 2, tags: 3 },
  'arkansas-ar341.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-co134.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-co139.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-cumbres.json': { routes: 1, photos: 2, tags: 3 },
  'colorado-foothills.json': { routes: 2, photos: 4, tags: 6 },
  'colorado-highways.json': { routes: 1, photos: 2, tags: 3 },
  'france-highways.json': { routes: 2, photos: 2, tags: 6 },
  'indonesia-highways.json': { routes: 3, photos: 3, tags: 9 },
  'morocco-highways.json': { routes: 4, photos: 4, tags: 12 },
  'netherlands-highways.json': { routes: 3, photos: 3, tags: 9 },
  'netherlands-achterhoek.json': { routes: 1, photos: 1, tags: 3 },
  'netherlands-brabant.json': { routes: 2, photos: 2, tags: 6 },
  'netherlands-flevoland.json': { routes: 1, photos: 1, tags: 3 },
  'netherlands-oesterdam.json': { routes: 1, photos: 1, tags: 3 },
  'netherlands-lauwersmeer.json': { routes: 1, photos: 2, tags: 3 },
  'netherlands-maasduinen.json': { routes: 1, photos: 1, tags: 3 },
  'netherlands-veluwe-ijssel.json': { routes: 2, photos: 2, tags: 6 },
  'nevada-highways.json': { routes: 5, photos: 10, tags: 15 },
  'nevada-spring-mountains.json': { routes: 3, photos: 6, tags: 9 },
  'nevada-sr228.json': { routes: 1, photos: 2, tags: 3 },
  'nevada-sr290.json': { routes: 1, photos: 2, tags: 3 },
  'nevada-sr361.json': { routes: 1, photos: 2, tags: 3 },
  'nevadasr225.json': { routes: 1, photos: 2, tags: 3 },
  'scotland-highways.json': { routes: 4, photos: 4, tags: 12 },
  'turkey-aegean.json': { routes: 2, photos: 2, tags: 6 },
  'turkey-coasts.json': { routes: 5, photos: 5, tags: 15 },
  'turkey-highways.json': { routes: 2, photos: 2, tags: 6 },
  'utah-fish-lake.json': { routes: 1, photos: 2, tags: 3 },
  'utah-highways.json': { routes: 1, photos: 2, tags: 3 },
  'utah-little-cottonwood.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr14.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr143.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr20.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr31.json': { routes: 1, photos: 2, tags: 3 },
  'utah-sr62.json': { routes: 1, photos: 2, tags: 3 },
};

function readBatch(name: string) {
  return JSON.parse(readFileSync(join('docs/catalog', name), 'utf8'));
}

for (const [name, expected] of Object.entries(expectedBatches)) {
  test(`reviewed catalog counts for ${name}`, () => {
    assert.deepEqual(buildCatalogImport(readBatch(name), owner).counts, expected);
  });
  test(`export stops follow the reviewed track in order for ${name}`, () => {
    for (const route of readBatch(name)) {
      const [ride] = extractPayload(buildCatalogImport([route], owner).sql);
      const path = decodePolyline5(ride.roadCache.polyline);
      const stops = ride.details.waypoints;
      assert.ok(haversineMeters(path[0], stops[0]) <= 10, ride.title);
      assert.ok(haversineMeters(path.at(-1), stops.at(-1)) <= 10, ride.title);
      // Take the first passing segment. The closest point may be on the return leg of a loop.
      let segment = 1;
      for (const [index, stop] of stops.slice(1, -1).entries()) {
        while (segment < path.length &&
          projectPointToSegment(stop, path[segment - 1], path[segment]).distanceMeters > 10) {
          segment++;
        }
        assert.ok(segment < path.length, `${ride.title} misses stop ${index + 2} in travel order`);
      }
    }
  });
}

for (const [name, code] of [
  ['france-highways.json', 'FR'],
  ['indonesia-highways.json', 'ID'],
  ['morocco-highways.json', 'MA'],
  ['netherlands-highways.json', 'NL'],
  ['netherlands-achterhoek.json', 'NL'],
  ['netherlands-brabant.json', 'NL'],
  ['netherlands-flevoland.json', 'NL'],
  ['netherlands-lauwersmeer.json', 'NL'],
  ['netherlands-maasduinen.json', 'NL'],
  ['netherlands-oesterdam.json', 'NL'],
  ['netherlands-veluwe-ijssel.json', 'NL'],
  ['scotland-highways.json', 'GB'],
  ['turkey-aegean.json', 'TR'],
  ['turkey-coasts.json', 'TR'],
  ['turkey-highways.json', 'TR'],
]) {
  test(`${code} reviewed routes require at least one photo each`, () => {
    for (const route of readBatch(name)) {
      assert.equal(route.state, code);
      assert.ok(route.photos.length >= 1);
      assert.equal(buildCatalogImport([route], owner).counts.photos, route.photos.length);
      assert.equal(buildCatalogImport([{ ...route, photos: route.photos.slice(0, 1) }], owner).counts.photos, 1);
      assert.throws(() => buildCatalogImport([{ ...route, photos: [] }], owner), /Invalid photos/);
    }
  });
}

test('California G16 uses the corrected Carmel Valley endpoints and avoids the historical side detour', () => {
  const [route] = readBatch('california-highways.json');
  const [imported] = extractPayload(buildCatalogImport([route], owner).sql);
  assert.equal(imported.details.state, 'CA');
  assert.equal(imported.details.highway, 'County G16');
  assert.deepEqual(imported.start, { lat: 36.479953, lng: -121.732753 });
  assert.deepEqual(imported.end, { lat: 36.317806, lng: -121.240869 });
  const detour = { lat: 36.40982, lng: -121.57695 };
  const path = decodePolyline5(imported.roadCache.polyline);
  assert.ok(path.length >= 2);
  for (let i = 1; i < path.length; i++) {
    assert.ok(projectPointToSegment(detour, path[i - 1], path[i]).distanceMeters > 250);
  }
});

test('Coal Creek Canyon Drive ends at the CO 119 junction and uses the canyon approach as the last via', () => {
  const [route] = readBatch('colorado-coal-creek.json');
  const [imported] = extractPayload(buildCatalogImport([route], owner).sql);
  assert.equal(imported.details.state, 'CO');
  assert.match(imported.title, /Coal Creek Canyon Drive/);
  const junction = { lat: 39.940053, lng: -105.503972 };
  const approach = { lat: 39.935457, lng: -105.449448 };
  assert.deepEqual(imported.end, junction);
  assert.equal(imported.details.waypoints.length, 7);
  assert.deepEqual(imported.details.waypoints.at(-2), approach);
  assert.deepEqual(imported.details.waypoints.at(-1), junction);
  const path = decodePolyline5(imported.roadCache.polyline);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(path.at(-1), junction) <= 10);
  assert.ok(path.some(point => haversineMeters(point, approach) <= 10));
});

test('Colorado CO-17 ends at Cumbres Pass and avoids the former FR 119.1A waypoint', () => {
  const [route] = readBatch('colorado-cumbres.json');
  const [imported] = extractPayload(buildCatalogImport([route], owner).sql);
  assert.equal(imported.details.state, 'CO');
  assert.equal(imported.details.highway, 'CO-17');
  const summit = { lat: 37.019167, lng: -106.44865 };
  const sideRoad = { lat: 37.020854, lng: -106.449556 };
  const path = decodePolyline5(imported.roadCache.polyline);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(imported.end, summit) <= 30);
  assert.ok(haversineMeters(path.at(-1), summit) <= 30);
  for (const stop of imported.details.waypoints) {
    assert.ok(haversineMeters(stop, sideRoad) > 100);
  }
  for (let i = 1; i < path.length; i++) {
    assert.ok(projectPointToSegment(sideRoad, path[i - 1], path[i]).distanceMeters > 100);
  }
});

test('Rim Rock Drive uses the corrected endpoints and avoids the historic Water Tank Service Road stop', () => {
  const [route] = readBatch('colorado-highways.json');
  assert.equal(route.state, 'CO');
  assert.match(route.title, /^Rim Rock Drive/);
  assert.deepEqual(route.start, { lat: 39.121458, lng: -108.731699 });
  assert.deepEqual(route.end, { lat: 39.037727, lng: -108.629118 });
  const historicEnd = { lat: 39.062131, lng: -108.634156 };
  const path = decodePolyline5(route.roadCache.polyline);
  assert.ok(path.length >= 2);
  for (let i = 1; i < path.length; i++) {
    assert.ok(projectPointToSegment(historicEnd, path[i - 1], path[i]).distanceMeters > 250);
  }
  assert.equal(route.photos.length, 2);
  assert.throws(() => buildCatalogImport([{ ...route, photos: route.photos.slice(0, 1) }], owner), /Invalid photos/);
});

test('Utah Wolf Creek Pass preserves UT-35 seasonal advice and differs from Colorado US 160', () => {
  const [route] = readBatch('utah-highways.json');
  const [imported] = extractPayload(buildCatalogImport([route], owner).sql);
  assert.match(imported.title, /Wolf Creek Pass/);
  assert.equal(imported.details.state, 'UT');
  assert.equal(imported.details.highway, 'UT-35');
  assert.match(imported.details.roadNotes, /seasonal/i);
  assert.match(imported.details.roadNotes, /UDOT/i);
  assert.match(imported.details.roadNotes, /closur/i);
  assert.deepEqual(imported.start, { lat: 40.61051, lng: -111.28068 });
  assert.deepEqual(imported.end, { lat: 40.35448, lng: -110.71406 });
  // Public catalog route 3437300e-f896-44b4-bab1-246570cf4553 shares the pass name.
  const coloradoStart = { lat: 37.6696, lng: -106.63974 };
  const coloradoEnd = { lat: 37.26947, lng: -107.00978 };
  assert.equal(isEndpointDup(imported.start, imported.end, coloradoStart, coloradoEnd), false);
});

test('only supported international codes allow a single photo and unsupported codes always fail', () => {
  const [row] = fixture();
  const generate = (state: string, count: number) => buildCatalogImport([{
    ...row, state, details: { ...row.details, state }, photos: row.photos.slice(0, count),
  }], owner);
  for (const code of ['FR', 'GB', 'NL', 'MA', 'TR', 'CN', 'ID']) {
    assert.equal(generate(code, 1).counts.photos, 1);
    assert.throws(() => generate(code, 0), /Invalid photos/);
  }
  for (const code of ['AZ', 'CA', 'CO', 'NV', 'UT', 'US-ID', 'US-MA', 'US-OR', 'US-AR', 'US-WA']) {
    assert.equal(generate(code, 2).counts.photos, 2);
    assert.throws(() => generate(code, 1), /Invalid photos/);
  }
  for (const code of ['ZZ', 'UK', 'US', 'DE', 'US-ZZ', 'US-DC', 'US-IDaho', 'gb', 'constructor', '__proto__']) {
    assert.throws(() => generate(code, 1), /Invalid state/);
    assert.throws(() => generate(code, 2), /Invalid state/);
  }
  assert.throws(() => buildCatalogImport([{ ...row, state: 'GB' }], owner), /Invalid state/);
});

test('RM-001 and RM-002 combined reviewed catalog preserves route details and unique photos with runtime Commons credits', () => {
  const names = readdirSync('docs/catalog').filter(name => name.endsWith('.json')).sort();
  assert.deepEqual(names, Object.keys(expectedBatches).sort(), 'Missing or unreviewed catalog batch');
  const rows = names.flatMap(readBatch);
  const credits = JSON.parse(readFileSync('public/commons-credits.json', 'utf8'));
  const { sql, counts } = buildCatalogImport(rows, owner);
  const payload = extractPayload(sql);
  for (const field of ['routes', 'photos', 'tags'] as const) {
    const expected = Object.values(expectedBatches).reduce((sum, batch) => sum + batch[field], 0);
    assert.equal(counts[field], expected, field);
  }
  assert.equal(payload.length, rows.length);
  const titles = new Set<string>();
  const files = new Set<string>();

  for (const [i, row] of rows.entries()) {
    const imported = payload[i];
    const title = row.title.trim().toLowerCase();
    assert.ok(!titles.has(title), `Duplicate route: ${row.title}`);
    titles.add(title);
    assert.equal(imported.title, row.title);
    for (const key of ['state', 'highway', 'surface', 'difficulty', 'sources']) {
      assert.deepEqual(row.details[key], row[key], `${row.title} · ${key}`);
      assert.deepEqual(imported.details[key], row[key]);
    }
    assert.equal(imported.details.roadNotes, row.accessNote);
    assert.deepEqual(imported.details.waypoints, [row.start, ...row.via, row.end]);
    assert.equal(imported.photos.length, row.photos.length);

    for (const [order, photo] of row.photos.entries()) {
      const { url, caption } = photo;
      assert.deepEqual(imported.photos[order], { url, caption, order });
      const credit = resolveCommonsCredit(url, credits);
      assert.ok(credit && credit.status === 'credited', url);
      assert.equal(credit.fileKey, photo.title.replaceAll(' ', '_'));
      assert.ok(!files.has(credit.fileKey), `Reused photo: ${credit.fileKey}`);
      files.add(credit.fileKey);
      assert.equal(credit.sourceUrl, photo.sourcePage);
      assert.equal(credit.author, photo.attribution);
      assert.equal(credit.license, photo.license);
      assert.equal(credit.licenseUrl, photo.licenseUrl);
      // Public-domain files can lack a license deed. Keep their source link in the caption.
      if (!credit.licenseUrl) {
        assert.equal(credit.license, 'Public domain');
        assert.match(credit.sourceUrl, /^https:\/\/commons\.wikimedia\.org\/wiki\/File:/);
      }
      const link = credit.licenseUrl
        ? new URL(credit.licenseUrl).pathname.endsWith('/deed.en')
          ? credit.licenseUrl
          : credit.licenseUrl.replace(/\/+$/, '') + '/'
        : credit.sourceUrl;
      const author = credit.author ? credit.author + ", " : "";
      assert.doesNotMatch(caption, /— (null|undefined),/);
      const suffix = ` — ${author}Wikimedia Commons • ${credit.license} ${link}`;
      assert.ok(caption.endsWith(suffix) && caption.slice(0, -suffix.length).trim(), caption);
    }
  }
  assert.equal(files.size, counts.photos);
});

test('RM-107 import preserves sourced distance and elevation samples without extra fields', () => {
  const [row] = fixture();
  const elevationSource = 'Sample terrain dataset';
  const elevationSourceUrl = 'https://example.org/terrain';
  const profile = [
    { distanceKm: 0, elevationFt: -20 },
    { distanceKm: 5.25, elevationFt: 150.25 },
    { distanceKm: row.distanceKm, elevationFt: 120 },
  ];
  Object.assign(row.details, {
    elevationSource, elevationSourceUrl, sources: [...row.details.sources, elevationSourceUrl],
    elevationProfile: profile.map(sample => ({ ...sample, privateNote: 'omit-this' })),
    elevationGainFt: 88888,
    peakElevationFt: 77777,
    peakElevation: 99999,
  });
  const { sql } = buildCatalogImport([row], owner);
  const [{ details }] = extractPayload(sql);
  assert.deepEqual(details.elevationProfile, profile);
  assert.equal(details.elevationSource, elevationSource);
  assert.equal(details.elevationSourceUrl, elevationSourceUrl);
  assert.equal(details.elevationGainFt, 170);
  assert.equal(details.peakElevationFt, 150);
  assert.equal(details.peakElevation, undefined);
  assert.doesNotMatch(sql, /omit-this/);
});

test('RM-107,302 import omits forged elevation totals without a sourced profile and handles flat, below-sea-level and nonfinite gain', () => {
  const [noProfile] = fixture();
  delete noProfile.details.elevationProfile;
  delete noProfile.details.elevationSource;
  delete noProfile.details.elevationSourceUrl;
  Object.assign(noProfile.details, { elevationGainFt: 1234, peakElevationFt: 5678 });
  const [{ details: noProfileDetails }] = extractPayload(buildCatalogImport([noProfile], owner).sql);
  assert.equal(noProfileDetails.elevationGainFt, undefined);
  assert.equal(noProfileDetails.peakElevationFt, undefined);

  const withProfile = (profile: Array<{ distanceKm: number; elevationFt: number }>) => {
    const [row] = fixture();
    const elevationSourceUrl = row.details.sources[0];
    Object.assign(row.details, {
      elevationSource: 'Sample terrain dataset',
      elevationSourceUrl,
      elevationProfile: profile,
      elevationGainFt: 99999,
      peakElevationFt: 88888,
    });
    return row;
  };

  // Flat positive profile: peak is finite positive, gain is 0 so omitted.
  const [{ details: flatPositive }] = extractPayload(
    buildCatalogImport([withProfile([
      { distanceKm: 0, elevationFt: 100 },
      { distanceKm: noProfile.distanceKm, elevationFt: 100 },
    ])], owner).sql,
  );
  assert.equal(flatPositive.elevationGainFt, undefined);
  assert.equal(flatPositive.peakElevationFt, 100);

  // Flat at sea level: neither gain nor peak is positive.
  const [{ details: flatZero }] = extractPayload(
    buildCatalogImport([withProfile([
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: noProfile.distanceKm, elevationFt: 0 },
    ])], owner).sql,
  );
  assert.equal(flatZero.elevationGainFt, undefined);
  assert.equal(flatZero.peakElevationFt, undefined);

  // Below sea level with climb: gain is finite positive, peak is negative so omitted.
  const [{ details: belowSea }] = extractPayload(
    buildCatalogImport([withProfile([
      { distanceKm: 0, elevationFt: -200 },
      { distanceKm: 5, elevationFt: -100 },
      { distanceKm: noProfile.distanceKm, elevationFt: -150 },
    ])], owner).sql,
  );
  assert.equal(belowSea.elevationGainFt, 100);
  assert.equal(belowSea.peakElevationFt, undefined);

  // Non-finite elevation gain from finite extreme samples must be rejected.
  assert.throws(
    () => buildCatalogImport([withProfile([
      { distanceKm: 0, elevationFt: -1e308 },
      { distanceKm: noProfile.distanceKm, elevationFt: 1e308 },
    ])], owner),
    /Row 1: Invalid elevation stats/,
  );
});

test('RM-107 import rejects incomplete or unsourced profiles and invalid distances or elevations', () => {
  const [row] = fixture();
  const first = { distanceKm: 0, elevationFt: 100 };
  const last = { distanceKm: row.distanceKm, elevationFt: 200 };
  const base = {
    ...row.details, elevationSource: 'Sample terrain', elevationSourceUrl: row.details.sources[0],
    elevationProfile: [first, last],
  };
  const invalidProfiles = [
    undefined, null, 'invalid', [], [first], [null, last], [{ ...first, distanceKm: 1 }, last],
    [first, first, last], [first, { ...first, distanceKm: 20 }, { ...first, distanceKm: 5 }, last],
    [first, { ...last, distanceKm: row.distanceKm - 0.01 }],
    ...[NaN, Infinity, -Infinity, null, '100', undefined].flatMap(value => [
      [first, { ...first, distanceKm: value }, last], [first, { ...last, elevationFt: value }],
    ]),
  ];
  for (const invalid of [
    ...invalidProfiles.map(elevationProfile => ({ elevationProfile })),
    { elevationSource: ' ' }, { elevationSource: undefined }, { elevationSourceUrl: undefined },
    { elevationSourceUrl: 'https://example.org/unlisted' },
    { elevationSourceUrl: 'http://example.org/terrain', sources: ['http://example.org/terrain'] },
    { elevationSourceUrl: 'https://u:p@example.org/terrain', sources: ['https://u:p@example.org/terrain'] },
  ]) {
    assert.throws(() => buildCatalogImport([{ ...row, details: { ...base, ...invalid } }], owner), /Row 1/);
  }
});

test('Palomar preserves the six South Grade stops between CA 76 and East Grade', () => {
  const [route] = readBatch('california-palomar.json');
  const [imported] = extractPayload(buildCatalogImport([route], owner).sql);
  assert.equal(imported.details.highway, 'South Grade Road');
  assert.equal(imported.details.waypoints.length, 6);
  const path = decodePolyline5(imported.roadCache.polyline);
  assert.ok(haversineMeters(path[0], { lat: 33.29399, lng: -116.90138 }) < 5);
  assert.ok(haversineMeters(path.at(-1), { lat: 33.31386, lng: -116.86521 }) < 5);
  let index = 0;
  for (const stop of imported.details.waypoints) {
    while (index < path.length && haversineMeters(path[index], stop) > 5) index++;
    assert.ok(index < path.length, 'track must visit each stop in order');
    index++;
  }
});

test('California J41 crosses the Inyo–Tulare pass on the way to Kennedy Meadows', () => {
  const [route] = readBatch('california-j41.json');
  const [imported] = extractPayload(buildCatalogImport([route], owner).sql);
  const path = decodePolyline5(imported.roadCache.polyline);
  const pass = { lat: 35 + 51 / 60 + 40 / 3600, lng: -(118 + 29 / 3600) };
  assert.equal(imported.details.state, 'CA');
  assert.equal(imported.details.highway, 'County J41');
  assert.ok(haversineMeters(path[0], { lat: 35.83904, lng: -117.90837 }) < 5);
  assert.ok(path.some(point => haversineMeters(point, pass) < 60));
  assert.ok(haversineMeters(path.at(-1), { lat: 36.02877, lng: -118.12781 }) < 5);
});

test('southeast Arizona routes end on the reviewed highway without the Douglas side turn', () => {
  const batch = readBatch('arizona-southeast.json');
  const [bisbee, sonoita] = extractPayload(buildCatalogImport(batch, owner).sql);
  assert.equal(bisbee.details.highway, 'AZ-80');
  assert.equal(sonoita.details.highway, 'AZ-82');
  for (const [ride, end] of [
    [bisbee, { lat: 31.35063, lng: -109.56063 }],
    [sonoita, { lat: 31.74876, lng: -110.09739 }],
  ]) {
    assert.equal(ride.details.state, 'AZ');
    assert.equal(ride.details.waypoints.length, 6);
    assert.deepEqual(ride.end, end);
    assert.ok(haversineMeters(decodePolyline5(ride.roadCache.polyline).at(-1), end) < 2);
  }
});

test('SR 83 south preserves two photos, ADOT surface and technical sources, one section, either direction, and endpoints', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr83-south.json'), owner).sql);
  const start = { lat: 31.679198, lng: -110.655757 };
  const end = { lat: 31.429112, lng: -110.440312 };
  const hpmsUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54';
  const expectedSections = [
    {
      id: 'sr83-south-bends',
      label: 'Linked bends near Parker Canyon Lake',
      description: 'The curves come closer together near the southern end of SR 83. Set your speed before each bend and leave room for oncoming traffic.',
    },
  ];
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'SR 83');
  assert.equal(ride.photos.length, 2);
  assert.equal(ride.details.surface, 'paved');
  assert.deepEqual(ride.details.surfaceBreakdown, { paved: 100 });
  assert.equal(ride.details.direction, 'either');
  assert.equal(ride.details.surfaceSourceUrl, hpmsUrl);
  assert.equal(ride.details.technicalSourceUrl, hpmsUrl);
  assert.ok(ride.details.sources.includes(hpmsUrl));
  assert.equal(ride.details.technicalSections.length, 1);
  assert.deepEqual(ride.details.technicalSections, expectedSections);
  assert.deepEqual(
    extractRouteProvenance(ride.details).technicalSections,
    expectedSections.map(section => ({ ...section, milepost: undefined, difficulty: undefined, coords: undefined })),
  );
  assert.deepEqual(ride.start, start);
  assert.deepEqual(ride.end, end);
  assert.equal(ride.details.waypoints.length, 5);
  assert.deepEqual(ride.details.waypoints[0], start);
  assert.deepEqual(ride.details.waypoints.at(-1), end);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(path[0], start) <= 10);
  assert.ok(haversineMeters(path.at(-1), end) <= 10);
});

test('SR 85 ends within 10 m of the Kris Eggle Visitor Center turnoff without going south of 31.9537', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr85.json'), owner).sql);
  const endpoint = { lat: 31.953838, lng: -112.799798 };
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.ok(path.length >= 2);
  assert.equal(ride.details.waypoints.length, 7);
  assert.ok(haversineMeters(path.at(-1), endpoint) <= 10);
  assert.ok(path.every(point => point.lat >= 31.9537));
});

test('SR 86 starts near Tucson, has 8 waypoints, and ends at the SR 85 junction in Why without turning north', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr86.json'), owner).sql);
  const start = { lat: 32.17792, lng: -111.011645 };
  const junction = { lat: 32.265537, lng: -112.739778 };
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.ok(path.length >= 2);
  assert.equal(ride.details.waypoints.length, 8);
  assert.ok(haversineMeters(path[0], start) <= 10);
  assert.ok(haversineMeters(path.at(-1), junction) <= 10);
  assert.ok(path.every(point => point.lng > -112.7 || point.lat <= 32.2656));
});

test('SR 188 south runs from US 60 to Roosevelt Lake Bridge with 7 waypoints and pullout warning', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr188.json'), owner).sql);
  const start = { lat: 33.416305, lng: -110.828508 };
  const end = { lat: 33.67676, lng: -111.161036 };
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'AZ-188');
  assert.equal(ride.details.surface, 'paved');
  assert.equal(ride.details.difficulty, 'Unknown');
  assert.equal(ride.details.waypoints.length, 7);
  assert.deepEqual(ride.start, start);
  assert.deepEqual(ride.end, end);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(path[0], start) <= 10);
  assert.ok(haversineMeters(path.at(-1), end) <= 10);
  assert.ok(path.every(point => point.lat <= 33.677 && point.lng >= -111.162));
  assert.match(ride.description, /Young/);
  assert.match(ride.description, /Apache Trail/);
  assert.match(ride.details.roadNotes, /legal pullout/i);
  assert.match(ride.details.roadNotes, /AZ 511/i);
});

test('SR 286 preserves two photos, 100% paved ADOT HPMS source, and either direction', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr286.json'), owner).sql);
  const hpmsUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54';
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'SR 286');
  assert.equal(ride.photos.length, 2);
  assert.equal(ride.details.surface, 'paved');
  assert.deepEqual(ride.details.surfaceBreakdown, { paved: 100 });
  assert.equal(ride.details.direction, 'either');
  assert.equal(ride.details.surfaceSourceUrl, hpmsUrl);
  assert.ok(ride.details.sources.includes(hpmsUrl));
});

test('SR 288 preserves mixed 59/41 sourced surface breakdown, nine anchors and endpoints', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr288.json'), owner).sql);
  const start = { lat: 33.565419, lng: -110.953455 };
  const end = { lat: 34.150984, lng: -110.916491 };
  const hpmsUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54';
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'AZ-288');
  assert.equal(ride.details.surface, 'mixed');
  assert.deepEqual(ride.details.surfaceBreakdown, { paved: 59, gravel: 41 });
  assert.equal(ride.details.surfaceSourceUrl, hpmsUrl);
  assert.ok(ride.details.sources.includes(hpmsUrl));
  assert.ok(ride.details.sources.includes('https://ridebdr.com/news/bite-size-bdrs/'));
  assert.equal(ride.details.waypoints.length, 9);
  assert.deepEqual(ride.start, start);
  assert.deepEqual(ride.end, end);
  assert.deepEqual(ride.details.waypoints[0], start);
  assert.deepEqual(ride.details.waypoints.at(-1), end);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(path[0], start) <= 10);
  assert.ok(haversineMeters(path.at(-1), end) <= 10);
});

test('SR 289 Ruby Road preserves six stops, 100% paved ADOT HPMS source, and excludes FR 39', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr289.json'), owner).sql);
  const start = { lat: 31.430193, lng: -110.971643 };
  const end = { lat: 31.401671, lng: -111.088074 };
  const hpmsUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54';
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'AZ-289');
  assert.equal(ride.details.surface, 'paved');
  assert.deepEqual(ride.details.surfaceBreakdown, { paved: 100 });
  assert.equal(ride.details.surfaceSourceUrl, hpmsUrl);
  assert.ok(ride.details.sources.includes(hpmsUrl));
  assert.equal(ride.details.waypoints.length, 6);
  assert.deepEqual(ride.start, start);
  assert.deepEqual(ride.end, end);
  assert.deepEqual(ride.details.waypoints[0], start);
  assert.deepEqual(ride.details.waypoints.at(-1), end);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(path[0], start) <= 10);
  assert.ok(haversineMeters(path.at(-1), end) <= 10);
  assert.ok(path.every(point => point.lng >= -111.095));
  assert.doesNotMatch(ride.title, /FR\s*39|Arivaca/i);
  assert.doesNotMatch(ride.details.highway, /FR\s*39/i);
  assert.match(ride.description, /unpaved continuation toward Arivaca is outside this ride/i);
  assert.match(ride.details.roadNotes, /paved lake approach/i);
  const hpmsGeometryUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/17';
  const expectedSections = [
    {
      id: 'ruby-road-switchback',
      label: 'Sharp bends and switchback',
      description: 'SR 289 includes sharp bends and a pronounced switchback between I-19 and Peña Blanca Lake. The reference number follows the highway inventory.',
      milepost: 'ADOT ref. measure 8.4 (approx.)',
    },
  ];
  assert.equal(ride.details.technicalSourceUrl, hpmsGeometryUrl);
  assert.ok(ride.details.sources.includes(hpmsGeometryUrl));
  assert.deepEqual(ride.details.technicalSections, expectedSections);
  assert.deepEqual(
    extractRouteProvenance(ride.details).technicalSections,
    expectedSections.map(section => ({ ...section, difficulty: undefined, coords: undefined })),
  );
});

test('SR 90 preserves two photos, 100% paved ADOT HPMS source, either direction, and endpoints', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr90.json'), owner).sql);
  const start = { lat: 31.945864, lng: -110.341266 };
  const end = { lat: 31.594348, lng: -110.32459 };
  const hpmsUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/54';
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'SR 90');
  assert.equal(ride.photos.length, 2);
  assert.equal(ride.details.surface, 'paved');
  assert.deepEqual(ride.details.surfaceBreakdown, { paved: 100 });
  assert.equal(ride.details.direction, 'either');
  assert.equal(ride.details.surfaceSourceUrl, hpmsUrl);
  assert.ok(ride.details.sources.includes(hpmsUrl));
  assert.deepEqual(ride.start, start);
  assert.deepEqual(ride.end, end);
  assert.equal(ride.details.waypoints.length, 5);
  assert.deepEqual(ride.details.waypoints[0], start);
  assert.deepEqual(ride.details.waypoints.at(-1), end);
  assert.ok(path.length >= 2);
  assert.ok(haversineMeters(path[0], start) <= 10);
  assert.ok(haversineMeters(path.at(-1), end) <= 10);
});

test('SR 92 starts southbound clear of the East Busby Drive spur and ends before the Lowell junction', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-sr92.json'), owner).sql);
  assert.equal(ride.details.highway, 'AZ-92');
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.deepEqual(path[0], { lat: 31.54857, lng: -110.25742 });
  assert.ok(path[1].lat < path[0].lat);
  assert.deepEqual(path.at(-1), { lat: 31.42705, lng: -109.89351 });
});

test('US 70 preserves one route, two photos and 1197 forward track points', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-us70.json'), owner).sql);
  assert.equal(ride.title, 'Globe to Thatcher on US 70');
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.photos.length, 2);
  assert.equal(decodePolyline5(ride.roadCache.polyline).length, 1197);
});

test('US 89 stays northbound and ends before the Desert View approach', () => {
  const [ride] = extractPayload(buildCatalogImport(readBatch('arizona-us89.json'), owner).sql);
  const path = decodePolyline5(ride.roadCache.polyline);
  assert.equal(ride.details.highway, 'US-89');
  assert.deepEqual(path[0], { lat: 35.24977, lng: -111.55998 });
  assert.deepEqual(path.at(-1), { lat: 35.84311, lng: -111.43426 });
  assert.ok(path.every((p, i) => i === 0 || p.lat >= path[i - 1].lat));
});

test('Rim highway rides stop before the shared SR 87 segment and resume beyond Lake Mary Road', () => {
  const [verde, winslow] = extractPayload(buildCatalogImport(readBatch('arizona-rim-highways.json'), owner).sql);
  const west = decodePolyline5(verde.roadCache.polyline);
  const east = decodePolyline5(winslow.roadCache.polyline);
  assert.equal(verde.details.highway, 'AZ-260');
  assert.deepEqual(west[0], { lat: 34.5478, lng: -111.83307 });
  assert.deepEqual(west.at(-1), { lat: 34.45875, lng: -111.43843 });
  assert.equal(winslow.details.highway, 'AZ-87');
  assert.deepEqual(east[0], { lat: 34.55243, lng: -111.30392 });
  assert.deepEqual(east.at(-1), { lat: 35.01987, lng: -110.6992 });
  assert.ok(east.every(p => p.lng > -111.31));
});

test('US 89 continues toward Page while US 89A crosses Navajo Bridge and resumes beyond Jacob Lake', () => {
  const rides = extractPayload(buildCatalogImport(readBatch('arizona-echo-cliffs.json'), owner).sql);
  const [page, bridge, fredonia] = rides.map(ride => decodePolyline5(ride.roadCache.polyline));
  assert.deepEqual(page[0], { lat: 35.88228, lng: -111.40988 });
  assert.deepEqual(page.at(-1), { lat: 36.88813, lng: -111.49406 });
  assert.deepEqual(bridge[0], { lat: 36.63624, lng: -111.65253 });
  assert.ok(bridge.some((point, i) => point.lat === 36.81666 && point.lng === -111.63039 &&
    bridge[i + 1]?.lat === 36.81758 && bridge[i + 1]?.lng === -111.63236));
  assert.deepEqual(bridge.at(-1), { lat: 36.8178, lng: -111.63487 });
  assert.deepEqual(fredonia[0], { lat: 36.71576, lng: -112.21564 });
  assert.deepEqual(fredonia.at(-1), { lat: 36.94065, lng: -112.5238 });
});

test('Coronado Trail excludes the unresolved Clifton bend and preserves the detailed mountain track', () => {
  const [trail, rim] = extractPayload(buildCatalogImport(readBatch('arizona-white-mountains.json'), owner).sql);
  const north = decodePolyline5(trail.roadCache.polyline);
  assert.equal(trail.details.difficulty, 'Technical');
  assert.deepEqual(trail.details.surfaceBreakdown, { paved: 100 });
  assert.ok(trail.details.sources.includes("https://www.arcgis.com/home/item.html?id=d903901ec1604ab5a37932b6dbbc2f3a"));
  assert.equal(north.length, 4714);
  assert.deepEqual(north[0], { lat: 33.06891, lng: -109.34485 });
  assert.ok(north.every(point => point.lat > 33.06));
  assert.deepEqual(north.at(-1), { lat: 33.8594, lng: -109.16172 });
  const hpmsGeometryUrl = 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/ArcGIS/rest/services/ADOT_2025_Highway_Performance_Monitoring_System_%28HPMS%29_Roadway_Data/FeatureServer/17';
  const expectedSections = [
    {
      id: 'us191-morenci-sharp-bends',
      label: 'Sharp bends near Morenci',
      description: 'Two sharp bends on US 191 near Morenci. Reference numbers follow the highway inventory.',
      milepost: 'ADOT ref. measures 170.7–171.1 (approx.)',
    },
    {
      id: 'us191-morenci-switchbacks',
      label: 'Switchbacks north of the mine',
      description: 'Repeated switchbacks along US 191 north of the Morenci mine. Reference numbers follow the highway inventory.',
      milepost: 'ADOT ref. measures 180.7–188.6 (approx.)',
    },
  ];
  assert.equal(trail.details.technicalSourceUrl, hpmsGeometryUrl);
  assert.ok(trail.details.sources.includes(hpmsGeometryUrl));
  assert.deepEqual(trail.details.technicalSections, expectedSections);
  assert.deepEqual(
    extractRouteProvenance(trail.details).technicalSections,
    expectedSections.map(section => ({ ...section, difficulty: undefined, coords: undefined })),
  );
  assert.equal(rim.details.technicalSections, undefined);
  assert.equal(rim.details.technicalSourceUrl, undefined);
  const east = decodePolyline5(rim.roadCache.polyline);
  assert.deepEqual(east[0], { lat: 34.14766, lng: -109.9628 });
  assert.deepEqual(east.at(-1), { lat: 34.11095, lng: -109.28353 });
});

test('Cactus Forest Loop forms an eight-waypoint closed loop with distinct stops, four sources and closure warning', () => {
  const [route] = readBatch('arizona-cactus-forest.json');
  const [ride] = extractPayload(buildCatalogImport([route], owner).sql);
  assert.equal(ride.details.state, 'AZ');
  assert.equal(ride.details.highway, 'Cactus Forest Drive');
  assert.equal(ride.details.direction, 'one_way');
  const stops = ride.details.waypoints;
  assert.equal(stops.length, 8);
  assert.deepEqual(stops[0], stops.at(-1));
  const intermediate = stops.slice(1, -1);
  const keys = new Set(intermediate.map((point: { lat: number; lng: number }) => `${point.lat},${point.lng}`));
  assert.equal(keys.size, 6);
  assert.ok(!keys.has(`${stops[0].lat},${stops[0].lng}`));
  assert.deepEqual(ride.details.sources, [
    'https://lawtigers.com/a-motorcycle-tour-of-tucsons-saguaro-national-park/',
    'https://www.nps.gov/sagu/planyourvisit/gettingaround.htm',
    'https://www.nps.gov/sagu/planyourvisit/conditions.htm',
    'https://github.com/tilezen/joerd/blob/master/docs/attribution.md',
  ]);
  assert.match(ride.details.roadNotes, /closes December 27, 2026 from 4:30 to 10 pm/i);
  assert.match(ride.details.roadNotes, /Holiday Caravan/i);
  for (const direction of ['reverse', 'one-way', 'one_way ', 'ONE_WAY', '', null, 1]) {
    assert.throws(
      () => buildCatalogImport([{ ...route, details: { ...route.details, direction } }], owner),
      /Invalid details\.direction/,
    );
  }
});

test('publicationHold blocks SQL generation independently of a matching ready report', () => {
  const [row] = fixture();
  for (const publicationHold of ['Pending review', '', false, 0, {}]) {
    const rows = [{ ...row, publicationHold }];
    verifyCatalogReport(rows, liveReport(rows));
    assert.throws(() => buildCatalogImport(rows, owner), /Row 1: .*publicationHold/);
  }
  assert.equal(buildCatalogImport([{ ...row, publicationHold: null }], owner).sql, buildCatalogImport([row], owner).sql);
});

test('Mapzen terrain estimates retain source and sampling limits in the import payload', () => {
  const rows = Object.keys(expectedBatches).flatMap(readBatch)
    .filter(row => row.details.elevationSource?.startsWith('Mapzen Terrain Tiles'));
  assert.ok(rows.length >= 39);
  const payload = extractPayload(buildCatalogImport(rows, owner).sql);
  for (const [i, ride] of payload.entries()) {
    const { elevationProfile, elevationSource, elevationSourceUrl, elevationGainFt, peakElevationFt } = ride.details;
    const expectedStats = buildElevationStats(elevationProfile);
    assert.ok(expectedStats && Number.isFinite(expectedStats.gainFt), ride.title);
    assert.equal(elevationGainFt, expectedStats.gainFt > 0 ? expectedStats.gainFt : undefined, ride.title);
    assert.equal(peakElevationFt, Number.isFinite(expectedStats.maxFt) && expectedStats.maxFt > 0 ? expectedStats.maxFt : undefined, ride.title);
    assert.match(elevationSource, /estimate/);
    if (elevationSource.includes('ArcticDEM')) {
      assert.match(elevationSource, /ArcticDEM · Polar Geospatial Center .*NSF-OPP awards 1043681, 1559691, 1542736, 1810976, 2129685/);
    } else {
      assert.match(elevationSource, /USGS|Copernicus/);
    }
    assert.ok(elevationSource.length <= 160);
    assert.equal(elevationSourceUrl, 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md');
    assert.deepEqual(elevationProfile, rows[i].details.elevationProfile);
    assert.equal(elevationProfile.length, Math.ceil(ride.distanceKm / 0.25) + 1);
    for (let j = 1; j < elevationProfile.length; j++) {
      const a = elevationProfile[j - 1], b = elevationProfile[j];
      const meters = (b.distanceKm - a.distanceKm) * 1000;
      assert.ok(meters > 0 && meters <= 250.01, ride.title);
      assert.ok(Math.abs(b.elevationFt - a.elevationFt) * 0.3048 <= meters * 0.15, ride.title);
    }
  }
});

test('Mapzen terrain imports reject implausible jumps and missing interior samples', () => {
  const [row] = readBatch('arizona-cactus-forest.json');
  const samples = row.details.elevationProfile;
  samples[1].elevationFt += 1000;
  assert.throws(() => buildCatalogImport([row], owner), /Invalid terrain profile/);
  samples.splice(1, 1);
  assert.throws(() => buildCatalogImport([row], owner), /Invalid terrain profile/);
});

test('RM-107 isTerrainEstimate detects Mapzen Terrain Tiles and USGS 3DEP prefixes only', () => {
  for (const source of [
    'Mapzen Terrain Tiles',
    'Mapzen Terrain Tiles (USGS estimate)',
    'USGS 3DEP',
    'USGS 3DEP 1/3 arc-second DEM (estimate)',
  ]) {
    assert.equal(isTerrainEstimate(source), true, source);
  }
  for (const source of [
    undefined,
    null,
    '',
    'Sample terrain dataset',
    'USGS',
    ' Mapzen Terrain Tiles',
    ' USGS 3DEP',
    'usgs 3dep',
  ]) {
    assert.equal(isTerrainEstimate(source), false, String(source));
  }
});

test('RM-107 direct USGS 3DEP terrain imports accept valid profiles and reject implausible ones', () => {
  const usgsSource = 'USGS 3DEP 1/3 arc-second DEM (estimate)';
  const usgsSourceUrl = 'https://www.usgs.gov/3d-elevation-program';

  const [validRow] = readBatch('arizona-cactus-forest.json');
  validRow.details.elevationSource = usgsSource;
  validRow.details.elevationSourceUrl = usgsSourceUrl;
  validRow.details.sources = [...validRow.details.sources, usgsSourceUrl];

  const [ride] = extractPayload(buildCatalogImport([validRow], owner).sql);
  const expectedStats = buildElevationStats(validRow.details.elevationProfile);
  assert.ok(expectedStats && Number.isFinite(expectedStats.gainFt));
  assert.equal(ride.details.elevationSource, usgsSource);
  assert.equal(ride.details.elevationSourceUrl, usgsSourceUrl);
  assert.deepEqual(ride.details.elevationProfile, validRow.details.elevationProfile);
  assert.equal(ride.details.elevationGainFt, expectedStats.gainFt > 0 ? expectedStats.gainFt : undefined);
  assert.equal(
    ride.details.peakElevationFt,
    Number.isFinite(expectedStats.maxFt) && expectedStats.maxFt > 0 ? expectedStats.maxFt : undefined,
  );

  const [jumpRow] = readBatch('arizona-cactus-forest.json');
  jumpRow.details.elevationSource = usgsSource;
  jumpRow.details.elevationSourceUrl = usgsSourceUrl;
  jumpRow.details.sources = [...jumpRow.details.sources, usgsSourceUrl];
  jumpRow.details.elevationProfile[1].elevationFt += 1000;
  assert.throws(() => buildCatalogImport([jumpRow], owner), /Invalid terrain profile/);

  const [gapRow] = readBatch('arizona-cactus-forest.json');
  gapRow.details.elevationSource = usgsSource;
  gapRow.details.elevationSourceUrl = usgsSourceUrl;
  gapRow.details.sources = [...gapRow.details.sources, usgsSourceUrl];
  gapRow.details.elevationProfile.splice(1, 1);
  assert.throws(() => buildCatalogImport([gapRow], owner), /Invalid terrain profile/);

  const [longSourceRow] = readBatch('arizona-cactus-forest.json');
  longSourceRow.details.elevationSource = 'USGS 3DEP ' + 'x'.repeat(151);
  longSourceRow.details.elevationSourceUrl = usgsSourceUrl;
  longSourceRow.details.sources = [...longSourceRow.details.sources, usgsSourceUrl];
  assert.throws(() => buildCatalogImport([longSourceRow], owner), /Invalid terrain attribution length/);
});

test('RM-107 import preserves sourced surfaceBreakdown and surfaceSourceUrl without inferring from labels', () => {
  const [omitted] = fixture();
  delete omitted.details.surfaceBreakdown;
  delete omitted.details.surfaceSourceUrl;
  const [{ details: omittedDetails }] = extractPayload(buildCatalogImport([omitted], owner).sql);
  assert.equal(omittedDetails.surface, 'paved');
  assert.equal(omittedDetails.surfaceBreakdown, undefined);
  assert.equal(omittedDetails.surfaceSourceUrl, undefined);

  const [paved] = fixture();
  const surfaceSourceUrl = 'https://example.org/surface-report';
  Object.assign(paved.details, {
    sources: [...paved.details.sources, surfaceSourceUrl],
    surface: 'paved',
    surfaceBreakdown: { paved: 100, gravel: -0 },
    surfaceSourceUrl: `  ${surfaceSourceUrl}  `,
  });
  const [{ details: pavedDetails }] = extractPayload(buildCatalogImport([paved], owner).sql);
  assert.deepEqual(pavedDetails.surfaceBreakdown, { paved: 100, gravel: 0 });
  assert.equal(pavedDetails.surfaceSourceUrl, surfaceSourceUrl);

  const [mixed] = fixture();
  Object.assign(mixed.details, {
    sources: [...mixed.details.sources, surfaceSourceUrl],
    surface: 'mixed',
    surfaceBreakdown: { paved: 40, gravel: 30, dirt: 15, mixed: 10, unknown: 5 },
    surfaceSourceUrl,
  });
  const [{ details: mixedDetails }] = extractPayload(buildCatalogImport([mixed], owner).sql);
  assert.deepEqual(mixedDetails.surfaceBreakdown, { paved: 40, gravel: 30, dirt: 15, mixed: 10, unknown: 5 });
  assert.equal(mixedDetails.surfaceSourceUrl, surfaceSourceUrl);

  const [tolerance] = fixture();
  Object.assign(tolerance.details, {
    sources: [...tolerance.details.sources, surfaceSourceUrl],
    surface: 'mixed',
    surfaceBreakdown: { paved: 33.333333, gravel: 33.333333, dirt: 33.333334 },
    surfaceSourceUrl,
  });
  const [{ details: toleranceDetails }] = extractPayload(buildCatalogImport([tolerance], owner).sql);
  assert.deepEqual(toleranceDetails.surfaceBreakdown, { paved: 33.333333, gravel: 33.333333, dirt: 33.333334 });
});

test('RM-107 import rejects invalid surfaceBreakdown, missing or insecure source URLs, and paved mismatches', () => {
  const [baseRow] = fixture();
  const surfaceSourceUrl = baseRow.details.sources[0];
  const mixedBase = {
    ...baseRow.details,
    surface: 'mixed',
    surfaceBreakdown: { paved: 60, gravel: 40 },
    surfaceSourceUrl,
  };

  const invalidCases: Array<{ details: Record<string, unknown>; match: RegExp }> = [
    // Paired requirement
    { details: { ...mixedBase, surfaceSourceUrl: undefined }, match: /Invalid source/ },
    { details: { ...mixedBase, surfaceBreakdown: undefined }, match: /Invalid surface breakdown/ },
    // Source URL requirements
    { details: { ...mixedBase, surfaceSourceUrl: ' ' }, match: /Invalid source/ },
    { details: { ...mixedBase, surfaceSourceUrl: 'https://example.org/unlisted' }, match: /Invalid surface source membership/ },
    {
      details: { ...mixedBase, surfaceSourceUrl: 'http://example.org/surface', sources: ['http://example.org/surface'] },
      match: /Invalid source URL/,
    },
    {
      details: { ...mixedBase, surfaceSourceUrl: 'https://u:p@example.org/surface', sources: ['https://u:p@example.org/surface'] },
      match: /Invalid source URL/,
    },
    // Non-object / array / null / empty
    { details: { ...mixedBase, surfaceBreakdown: null }, match: /Invalid surface breakdown/ },
    { details: { ...mixedBase, surfaceBreakdown: [] }, match: /Invalid surface breakdown/ },
    { details: { ...mixedBase, surfaceBreakdown: [{ paved: 100 }] }, match: /Invalid surface breakdown/ },
    { details: { ...mixedBase, surfaceBreakdown: 'paved' }, match: /Invalid surface breakdown/ },
    { details: { ...mixedBase, surfaceBreakdown: {} }, match: /Invalid surface breakdown total/ },
    // Unrecognized keys (including JSON __proto__)
    { details: { ...mixedBase, surfaceBreakdown: { paved: 50, sand: 50 } }, match: /Invalid surface breakdown key/ },
    { details: { ...mixedBase, surfaceBreakdown: { Paved: 100 } }, match: /Invalid surface breakdown key/ },
    { details: { ...mixedBase, surfaceBreakdown: JSON.parse('{"__proto__":{"x":1},"paved":100}') }, match: /Invalid surface breakdown key/ },
    // Non-finite, wrong type, out-of-range
    ...[NaN, Infinity, -Infinity, null, '100', undefined, -0.01, 100.01].map(value => ({
      details: { ...mixedBase, surfaceBreakdown: { paved: value } },
      match: /Invalid surface breakdown percentage/,
    })),
    // Total not 100 within 1e-6
    { details: { ...mixedBase, surfaceBreakdown: { paved: 60, gravel: 39.99 } }, match: /Invalid surface breakdown total/ },
    { details: { ...mixedBase, surfaceBreakdown: { paved: 60, gravel: 40.00001 } }, match: /Invalid surface breakdown total/ },
    { details: { ...mixedBase, surfaceBreakdown: { paved: 100 - 2e-6 } }, match: /Invalid surface breakdown total/ },
    { details: { ...mixedBase, surfaceBreakdown: { paved: 90, gravel: 20 } }, match: /Invalid surface breakdown total/ },
    // Paved surface label requires 100% paved
    { details: { ...mixedBase, surface: 'paved', surfaceBreakdown: { paved: 99, gravel: 1 } }, match: /Invalid surface breakdown paved mismatch/ },
    { details: { ...mixedBase, surface: 'paved', surfaceBreakdown: { gravel: 100 } }, match: /Invalid surface breakdown paved mismatch/ },
    { details: { ...mixedBase, surface: 'Paved', surfaceBreakdown: { paved: 99.9999995 } }, match: /Invalid surface breakdown paved mismatch/ },
    { details: { ...mixedBase, surface: 'paved', surfaceBreakdown: { paved: 100, gravel: 1e-7 } }, match: /Invalid surface breakdown paved mismatch/ },
  ];

  for (const { details, match } of invalidCases) {
    assert.throws(() => buildCatalogImport([{ ...baseRow, details }], owner), match);
  }
});

test('RM-107 import preserves sourced technicalSections and roundtrips through extractRouteProvenance', () => {
  const [omitted] = fixture();
  delete omitted.details.technicalSections;
  delete omitted.details.technicalSourceUrl;
  const [{ details: omittedDetails }] = extractPayload(buildCatalogImport([omitted], owner).sql);
  assert.equal(omittedDetails.technicalSections, undefined);
  assert.equal(omittedDetails.technicalSourceUrl, undefined);
  assert.equal(extractRouteProvenance(omittedDetails).technicalSections, null);

  const [row] = fixture();
  const technicalSourceUrl = 'https://example.org/technical-report';
  Object.assign(row.details, {
    sources: [...row.details.sources, technicalSourceUrl],
    technicalSourceUrl: `  ${technicalSourceUrl}  `,
    technicalSections: [
      {
        id: '  switchbacks-1  ',
        label: '  Upper Switchbacks  ',
        description: '  Tight hairpin climbs with loose gravel on the outside edge.  ',
        milepost: '  MP 12.4–14.1  ',
        difficulty: 'Technical',
      },
      {
        id: 'canyon-floor',
        label: 'Canyon Floor',
        description: 'Narrow single-lane pavement with rockfall risk.',
      },
      {
        id: 'ridge-climb',
        label: 'Ridge Climb',
        description: 'Steep grade with exposed drop-offs.',
        difficulty: 'Moderate',
      },
      {
        id: 'summit-spur',
        label: 'Summit Spur',
        description: 'Rutted track above treeline.',
        difficulty: 'Backcountry',
      },
    ],
  });
  const [{ details }] = extractPayload(buildCatalogImport([row], owner).sql);
  assert.equal(details.technicalSourceUrl, technicalSourceUrl);
  assert.deepEqual(details.technicalSections, [
    {
      id: 'switchbacks-1',
      label: 'Upper Switchbacks',
      description: 'Tight hairpin climbs with loose gravel on the outside edge.',
      milepost: 'MP 12.4–14.1',
      difficulty: 'Technical',
    },
    {
      id: 'canyon-floor',
      label: 'Canyon Floor',
      description: 'Narrow single-lane pavement with rockfall risk.',
    },
    {
      id: 'ridge-climb',
      label: 'Ridge Climb',
      description: 'Steep grade with exposed drop-offs.',
      difficulty: 'Moderate',
    },
    {
      id: 'summit-spur',
      label: 'Summit Spur',
      description: 'Rutted track above treeline.',
      difficulty: 'Backcountry',
    },
  ]);

  const provenance = extractRouteProvenance(details);
  assert.deepEqual(provenance.technicalSections, [
    {
      id: 'switchbacks-1',
      label: 'Upper Switchbacks',
      description: 'Tight hairpin climbs with loose gravel on the outside edge.',
      milepost: 'MP 12.4–14.1',
      difficulty: 'Technical',
      coords: undefined,
    },
    {
      id: 'canyon-floor',
      label: 'Canyon Floor',
      description: 'Narrow single-lane pavement with rockfall risk.',
      milepost: undefined,
      difficulty: undefined,
      coords: undefined,
    },
    {
      id: 'ridge-climb',
      label: 'Ridge Climb',
      description: 'Steep grade with exposed drop-offs.',
      milepost: undefined,
      difficulty: 'Moderate',
      coords: undefined,
    },
    {
      id: 'summit-spur',
      label: 'Summit Spur',
      description: 'Rutted track above treeline.',
      milepost: undefined,
      difficulty: 'Backcountry',
      coords: undefined,
    },
  ]);

  // Exactly 12 sections allowed.
  const [maxRow] = fixture();
  Object.assign(maxRow.details, {
    technicalSourceUrl: maxRow.details.sources[0],
    technicalSections: Array.from({ length: 12 }, (_, i) => ({
      id: `sec-${i + 1}`,
      label: `Section ${i + 1}`,
      description: `Description ${i + 1}`,
    })),
  });
  const [{ details: maxDetails }] = extractPayload(buildCatalogImport([maxRow], owner).sql);
  assert.equal(maxDetails.technicalSections.length, 12);
});

test('RM-107 import rejects malformed technicalSections, unsupported coords, unknown fields and invalid source URLs', () => {
  const [baseRow] = fixture();
  const technicalSourceUrl = baseRow.details.sources[0];
  const validSection = {
    id: 'sec-1',
    label: 'Upper Switchbacks',
    description: 'Tight hairpins with loose shoulder.',
  };
  const validBase = {
    ...baseRow.details,
    technicalSourceUrl,
    technicalSections: [validSection],
  };
  const sparse: unknown[] = [];
  sparse.length = 1;

  const invalidCases: Array<{ details: Record<string, unknown>; match: RegExp }> = [
    // Paired requirement
    { details: { ...validBase, technicalSourceUrl: undefined }, match: /Invalid source/ },
    { details: { ...validBase, technicalSections: undefined }, match: /Invalid technical sections/ },
    // Source URL requirements
    { details: { ...validBase, technicalSourceUrl: ' ' }, match: /Invalid source/ },
    { details: { ...validBase, technicalSourceUrl: 'https://example.org/unlisted' }, match: /Invalid technical source membership/ },
    {
      details: { ...validBase, technicalSourceUrl: 'http://example.org/tech', sources: ['http://example.org/tech'] },
      match: /Invalid source URL/,
    },
    {
      details: { ...validBase, technicalSourceUrl: 'https://u:p@example.org/tech', sources: ['https://u:p@example.org/tech'] },
      match: /Invalid source URL/,
    },
    // Array shape and bounds (1-12)
    { details: { ...validBase, technicalSections: null }, match: /Invalid technical sections/ },
    { details: { ...validBase, technicalSections: {} }, match: /Invalid technical sections/ },
    { details: { ...validBase, technicalSections: 'sec-1' }, match: /Invalid technical sections/ },
    { details: { ...validBase, technicalSections: [] }, match: /Invalid technical sections/ },
    {
      details: {
        ...validBase,
        technicalSections: Array.from({ length: 13 }, (_, i) => ({
          id: `sec-${i + 1}`,
          label: `Section ${i + 1}`,
          description: `Description ${i + 1}`,
        })),
      },
      match: /Invalid technical sections/,
    },
    // Entry shape / sparse array
    { details: { ...validBase, technicalSections: sparse }, match: /Invalid technical section/ },
    { details: { ...validBase, technicalSections: [null] }, match: /Invalid technical section/ },
    { details: { ...validBase, technicalSections: [[]] }, match: /Invalid technical section/ },
    { details: { ...validBase, technicalSections: ['bad'] }, match: /Invalid technical section/ },
    // Unknown fields and unsupported coords
    {
      details: { ...validBase, technicalSections: [{ ...validSection, coords: { lat: 34.5, lng: -112.5 } }] },
      match: /Invalid technical section key/,
    },
    {
      details: { ...validBase, technicalSections: [{ ...validSection, extra: 'nope' }] },
      match: /Invalid technical section key/,
    },
    {
      details: { ...validBase, technicalSections: [JSON.parse('{"id":"sec-1","label":"L","description":"D","__proto__":{"x":1}}')] },
      match: /Invalid technical section key/,
    },
    // Missing / invalid / oversized / duplicate id
    { details: { ...validBase, technicalSections: [{ ...validSection, id: undefined }] }, match: /Invalid technical section id/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, id: '   ' }] }, match: /Invalid technical section id/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, id: 'a'.repeat(65) }] }, match: /Invalid technical section id length/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, id: 'bad\u0000id' }] }, match: /Invalid technical section id/ },
    {
      details: { ...validBase, technicalSections: [validSection, { ...validSection, id: '  SEC-1  ' }] },
      match: /Invalid technical section id duplicate/,
    },
    // Missing / invalid / oversized label
    { details: { ...validBase, technicalSections: [{ ...validSection, label: undefined }] }, match: /Invalid technical section label/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, label: ' ' }] }, match: /Invalid technical section label/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, label: 'a'.repeat(121) }] }, match: /Invalid technical section label length/ },
    // Missing / invalid / oversized description
    { details: { ...validBase, technicalSections: [{ ...validSection, description: undefined }] }, match: /Invalid technical section description/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, description: ' ' }] }, match: /Invalid technical section description/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, description: 'a'.repeat(501) }] }, match: /Invalid technical section description length/ },
    // Optional milepost
    { details: { ...validBase, technicalSections: [{ ...validSection, milepost: ' ' }] }, match: /Invalid technical section milepost/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, milepost: 12 }] }, match: /Invalid technical section milepost/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, milepost: 'a'.repeat(61) }] }, match: /Invalid technical section milepost length/ },
    // Optional difficulty
    { details: { ...validBase, technicalSections: [{ ...validSection, difficulty: 'Easy' }] }, match: /Invalid technical section difficulty/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, difficulty: 'technical' }] }, match: /Invalid technical section difficulty/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, difficulty: null }] }, match: /Invalid technical section difficulty/ },
    { details: { ...validBase, technicalSections: [{ ...validSection, difficulty: '' }] }, match: /Invalid technical section difficulty/ },
  ];

  for (const { details, match } of invalidCases) {
    assert.throws(() => buildCatalogImport([{ ...baseRow, details }], owner), match);
  }
});

test('independent timing preserves the original OSRM check and requires matching live evidence', () => {
  const rows = readBatch('colorado-co141.json');
  const [row] = rows;
  const report = liveReport(rows);
  const [result] = report.results;
  result.osrmCheck.durationMinutes = row.timing.osrmMinutes;
  const timingCheck = {
    pointCount: decodePolyline5(row.roadCache.polyline).length,
    durationMinutes: row.durationMinutes,
    maxOffsetMeters: 4.3,
    distanceKm: 150.403,
  };
  const verified = { ...report, liveFlags: { ...report.liveFlags, liveValhalla: true },
    results: [{ ...result, timingCheck }] };
  verifyCatalogReport(rows, verified);
  assert.throws(() => verifyCatalogReport(rows, report), /independent timing/);
  for (const change of [{ pointCount: 1 }, { durationMinutes: 600 }, { distanceKm: 170 }, { maxOffsetMeters: 11 }]) {
    assert.throws(() => verifyCatalogReport(rows, { ...verified,
      results: [{ ...result, timingCheck: { ...timingCheck, ...change } }] }), /independent timing/);
  }
  result.osrmCheck.durationMinutes = row.durationMinutes;
  assert.throws(() => verifyCatalogReport(rows, verified), /OSRM/);
});
