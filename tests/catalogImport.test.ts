import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildCatalogImport } from '../scripts/build-catalog-import.mjs';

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

test('CLI requires explicit owner and writes only a fresh SQL file', t => {
  const dir = mkdtempSync(join(tmpdir(), 'catalog-import-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const out = join(dir, 'review.sql');
  const run = (...args: string[]) => spawnSync(process.execPath, [
    'scripts/build-catalog-import.mjs', '--input', input, '--out', out, ...args,
  ], { encoding: 'utf8' });
  assert.equal(run().status, 1);
  const success = run('--owner', owner);
  assert.equal(success.status, 0, success.stderr);
  assert.doesNotMatch(success.stdout, new RegExp(owner));
  assert.equal(run('--owner', owner).status, 1);
  assert.equal(readFileSync(out, 'utf8'), buildCatalogImport(fixture(), owner).sql);
});
