import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createMissingRouteLookupManager,
  isValidRouteId,
  makeRouteRefreshKey,
  type MissingRouteLookupStatus,
} from '../src/lib/routeRefresh.ts';

const ROUTE_A = '11111111-1111-4111-8111-111111111111';
const ROUTE_B = '22222222-2222-4222-8222-222222222222';

function readEditorSource(): string {
  return readFileSync(new URL('../src/pages/RouteEditor.tsx', import.meta.url), 'utf8');
}

function tick(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

test('RouteEditor guards form mount behind auth, one full ensureRouteLoaded detail, and bounded stageSupport probe', () => {
  const src = readEditorSource();

  // Bounded 1-row route_stages probe distinguishes missing schema from transient errors.
  assert.match(src, /const MISSING_STAGE_TABLE_CODES = new Set\(\['42P01', 'PGRST205'\]\);/);
  assert.match(src, /db\.from\('route_stages'\)\.select\('route_id'\)\.limit\(1\)/);
  assert.match(src, /MISSING_STAGE_TABLE_CODES\.has\(error\.code \?\? ''\)/);

  // Outer gate requires auth before running detail fetch or stage probe.
  assert.match(src, /const shouldLoadDetail =\s*live && Boolean\(activeUserId\) && mode === 'edit' && knownStageSupport !== false;/);
  assert.match(src, /const needsStageProbe =\s*live &&\s*Boolean\(activeUserId\) &&\s*typeof knownStageSupport !== 'boolean'/);
  assert.match(src, /if \(!activeUser\)/);

  // Edit mode skips ensureRouteLoaded on invalid IDs and uses StrictMode-safe lookup manager.
  assert.match(src, /if \(!isValidRouteId\(editRouteId\)\)/);
  assert.match(src, /lookupManagerRef\.current\.run\(/);
  assert.match(src, /ensureRouteLoaded\(editRouteId\)/);

  // Keys include navigation key and activeUserId for stale route and session safety.
  assert.match(src, /const detailScopeKey = `\$\{navKey\}:\$\{activeUserId \?\? 'guest'\}`;/);
  assert.match(src, /const currentDetailKey =\s*mode === 'edit' && editRouteId \? makeRouteRefreshKey\(detailScopeKey, editRouteId\) : '';/);
  assert.match(src, /const formKey = `\$\{mode\}:\$\{activeUser\.id\}:\$\{existing\?\.id \?\? 'new'\}:\$\{navKey\}`;/);
  assert.match(src, /<RouteEditorForm key=\{formKey\} mode=\{mode\} existing=\{existing\} \/>/);

  // Gate renders explicit loading, error/retry, missing/ownership, and unsupported states before form mount.
  assert.match(src, /if \(live && knownStageSupport === false\)/);
  assert.match(src, /if \(mode === 'edit' && activeDetailStatus === 'loading'\)/);
  assert.match(src, /if \(mode === 'edit' && activeDetailStatus === 'error'\)/);
  assert.match(src, /lookupManagerRef\.current\.clear\(detailScopeKey, editRouteId\);/);
  assert.match(src, /if \(mode === 'edit' && \(activeDetailStatus === 'not_found' \|\| !existing \|\| existing\.createdBy !== activeUser\.id\)\)/);
  assert.match(src, /if \(live && stageStatus === 'loading'\)/);
  assert.match(src, /if \(live && stageStatus === 'error'\)/);
  assert.match(src, /if \(live && stageStatus === 'unsupported'\)/);

  // Probe effect checks cancellation/abort so late responses after unmount or user switch are ignored.
  assert.match(src, /if \(cancelled \|\| controller\.signal\.aborted\) return;/);

  // Inner form must check strict === false so minimal state with resolved probe is never blocked.
  assert.match(src, /function RouteEditorForm\(\{ mode, existing \}: \{ mode: 'create' \| 'edit'; existing\?: RouteItem \}\)/);
  assert.match(src, /if \(live && state\.stageSupport === false\)/);
  assert.doesNotMatch(src, /if \(live && !state\.stageSupport\)/);

  // Preserves RM-101/RM-107 provenance loading and retry inside the inner form.
  assert.match(src, /loadRouteProvenanceMeta\(routeId,/);
});

test('editor detail lookup runs ensureRouteLoaded once across StrictMode replay', async () => {
  const manager = createMissingRouteLookupManager();
  let calls = 0;
  let resolveLoad!: (value: 'found') => void;
  const statusesFirst: MissingRouteLookupStatus[] = [];
  const statusesSecond: MissingRouteLookupStatus[] = [];

  const runner = () => {
    calls += 1;
    return new Promise<'found'>((resolve) => {
      resolveLoad = resolve;
    });
  };

  // First mount -> cleanup -> StrictMode remount shares the single in-flight promise.
  const unsub1 = manager.run('nav-1:user-a', ROUTE_A, runner, (s) => statusesFirst.push(s));
  unsub1();
  const unsub2 = manager.run('nav-1:user-a', ROUTE_A, runner, (s) => statusesSecond.push(s));

  await tick();
  assert.equal(calls, 1);
  resolveLoad('found');
  await tick();

  assert.deepEqual(statusesFirst, ['loading']);
  assert.deepEqual(statusesSecond, ['loading', 'found']);
  unsub2();
});

test('editor detail lookup maps stale and rejected fetches to error and supports explicit retry', async () => {
  const manager = createMissingRouteLookupManager();
  const scopeKey = 'nav-1:user-a';
  const statuses: MissingRouteLookupStatus[] = [];

  // Stale result becomes retryable error.
  const unsub1 = manager.run(scopeKey, ROUTE_A, async () => 'stale', (s) => statuses.push(s));
  await tick();
  assert.equal(manager.getStatus(scopeKey, ROUTE_A), 'error');
  unsub1();

  // Retry after clearing key succeeds.
  manager.clear(scopeKey, ROUTE_A);
  const unsub2 = manager.run(scopeKey, ROUTE_A, async () => 'found', (s) => statuses.push(s));
  await tick();
  assert.equal(manager.getStatus(scopeKey, ROUTE_A), 'found');
  unsub2();

  // Rejected fetch also becomes retryable error and recovers on retry.
  manager.clear(scopeKey, ROUTE_B);
  const unsub3 = manager.run(
    scopeKey,
    ROUTE_B,
    async () => {
      throw new Error('network down');
    },
    (s) => statuses.push(s),
  );
  await tick();
  assert.equal(manager.getStatus(scopeKey, ROUTE_B), 'error');
  unsub3();

  manager.clear(scopeKey, ROUTE_B);
  const unsub4 = manager.run(scopeKey, ROUTE_B, async () => 'not_found', (s) => statuses.push(s));
  await tick();
  assert.equal(manager.getStatus(scopeKey, ROUTE_B), 'not_found');
  unsub4();
});

test('editor lookup keys isolate route switches and session switches and reject invalid route IDs', async () => {
  assert.equal(isValidRouteId(ROUTE_A), true);
  assert.equal(isValidRouteId('not-a-uuid'), false);
  assert.equal(isValidRouteId(''), false);

  const keyUserARouteA = makeRouteRefreshKey('nav-1:user-a', ROUTE_A);
  const keyUserBRouteA = makeRouteRefreshKey('nav-1:user-b', ROUTE_A);
  const keyUserARouteB = makeRouteRefreshKey('nav-1:user-a', ROUTE_B);
  assert.notEqual(keyUserARouteA, keyUserBRouteA);
  assert.notEqual(keyUserARouteA, keyUserARouteB);

  const manager = createMissingRouteLookupManager();
  let calls = 0;
  manager.run('nav-1:user-a', ROUTE_A, async () => {
    calls += 1;
    return 'found';
  }, () => {});
  await tick();

  // Different session on the same route ID must perform its own fresh lookup.
  manager.run('nav-1:user-b', ROUTE_A, async () => {
    calls += 1;
    return 'not_found';
  }, () => {});
  await tick();

  assert.equal(calls, 2);
  assert.equal(manager.getStatus('nav-1:user-a', ROUTE_A), 'found');
  assert.equal(manager.getStatus('nav-1:user-b', ROUTE_A), 'not_found');
});
