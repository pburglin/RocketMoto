import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createMissingRouteLookupManager,
  isValidRouteId,
  makeRouteRefreshKey,
  type EnsureRouteResult,
  type MissingRouteLookupStatus,
} from '../src/lib/routeRefresh.ts';
import { routeExistsById } from '../src/lib/repository.ts';

test('isValidRouteId validates UUID route IDs strictly', () => {
  assert.equal(isValidRouteId('383e8112-80d7-414b-bd85-e99dcec09cb9'), true);
  assert.equal(isValidRouteId('383E8112-80D7-414B-BD85-E99DCEC09CB9'), true);
  assert.equal(isValidRouteId('  383e8112-80d7-414b-bd85-e99dcec09cb9  '), true);
  assert.equal(isValidRouteId(''), false);
  assert.equal(isValidRouteId(undefined), false);
  assert.equal(isValidRouteId('not-a-uuid'), false);
  assert.equal(isValidRouteId('yarnell-hill'), false);
});

test('routeExistsById uses indexed routes lookup and throws on DB error', async () => {
  const calls: Array<{ table: string; select: string; col: string; val: string }> = [];
  let mode: 'found' | 'missing' | 'error' = 'found';

  const fakeClient = {
    from(table: string) {
      const rec = { table, select: '', col: '', val: '' };
      calls.push(rec);
      return {
        select(cols: string) { rec.select = cols; return this; },
        eq(col: string, val: string) { rec.col = col; rec.val = val; return this; },
        maybeSingle() {
          if (mode === 'error') return Promise.resolve({ data: null, error: { message: 'boom', code: '500' } });
          if (mode === 'missing') return Promise.resolve({ data: null, error: null });
          return Promise.resolve({ data: { id: rec.val }, error: null });
        },
      };
    },
  };

  const id = '383e8112-80d7-414b-bd85-e99dcec09cb9';
  assert.equal(await routeExistsById(fakeClient as never, id), true);
  assert.deepEqual(calls[0], { table: 'routes', select: 'id', col: 'id', val: id });

  mode = 'missing';
  assert.equal(await routeExistsById(fakeClient as never, id), false);

  mode = 'error';
  await assert.rejects(() => routeExistsById(fakeClient as never, id), /boom/);
});

test('StrictMode replay reattaches to shared promise for found, error+retry, and genuine missing routes', async () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));

  // 1) Fresh route found under StrictMode mount -> cleanup -> remount
  {
    const mgr = createMissingRouteLookupManager();
    const id = '383e8112-80d7-414b-bd85-e99dcec09cb9';
    let calls = 0;
    let resolveRun!: (v: EnsureRouteResult) => void;
    const runner = () => {
      calls += 1;
      return new Promise<EnsureRouteResult>((r) => { resolveRun = r; });
    };

    const s1: MissingRouteLookupStatus[] = [];
    const s2: MissingRouteLookupStatus[] = [];
    const unsub1 = mgr.run('nav1', id, runner, (st) => s1.push(st));
    unsub1(); // StrictMode simulated unmount
    const unsub2 = mgr.run('nav1', id, runner, (st) => s2.push(st));

    await flush();
    assert.equal(calls, 1, 'StrictMode replay must share the same in-flight promise');
    resolveRun('found');
    await flush();
    assert.deepEqual(s1, ['loading'], 'unsubscribed first mount must not receive late updates');
    assert.equal(s2[s2.length - 1], 'found', 'remounted second mount must receive settled found');
    unsub2();
  }

  // 2) DB error under StrictMode replay -> remount gets error, Retry clears and succeeds
  {
    const mgr = createMissingRouteLookupManager();
    const id = '22222222-3333-4444-5555-666666666666';
    let calls = 0;
    let shouldFail = true;
    let rejectRun!: (e: Error) => void;
    const runner = () => {
      calls += 1;
      if (shouldFail) {
        return new Promise<EnsureRouteResult>((_, rej) => { rejectRun = rej; });
      }
      return Promise.resolve<EnsureRouteResult>('found');
    };

    const s1: MissingRouteLookupStatus[] = [];
    const s2: MissingRouteLookupStatus[] = [];
    const unsub1 = mgr.run('navErr', id, runner, (st) => s1.push(st));
    unsub1();
    const unsub2 = mgr.run('navErr', id, runner, (st) => s2.push(st));

    await flush();
    assert.equal(calls, 1);
    rejectRun(new Error('network error'));
    await flush();
    assert.equal(s2[s2.length - 1], 'error', 'remount must observe error and not hang');
    assert.equal(mgr.getStatus('navErr', id), 'error');
    unsub2();

    // Explicit retry
    shouldFail = false;
    mgr.clear('navErr', id);
    const s3: MissingRouteLookupStatus[] = [];
    const unsub3 = mgr.run('navErr', id, runner, (st) => s3.push(st));
    await flush();
    assert.equal(calls, 2);
    assert.equal(s3[s3.length - 1], 'found');
    unsub3();
  }

  // 3) Genuine missing route under StrictMode replay -> settles not_found once
  {
    const mgr = createMissingRouteLookupManager();
    const id = '99999999-8888-7777-6666-555555555555';
    let calls = 0;
    const runner = async (): Promise<EnsureRouteResult> => {
      calls += 1;
      return 'not_found';
    };

    const s1: MissingRouteLookupStatus[] = [];
    const s2: MissingRouteLookupStatus[] = [];
    const unsub1 = mgr.run('nav404', id, runner, (st) => s1.push(st));
    unsub1();
    const unsub2 = mgr.run('nav404', id, runner, (st) => s2.push(st));
    await flush();
    assert.equal(calls, 1);
    assert.equal(s2[s2.length - 1], 'not_found');
    assert.equal(mgr.getStatus('nav404', id), 'not_found');
    unsub2();
  }
});

test('back navigation, ID changes, and stale result under StrictMode replay settle to error with retry', async () => {
  const flush = () => new Promise((r) => setTimeout(r, 0));
  const mgr = createMissingRouteLookupManager();
  const idA = '383e8112-80d7-414b-bd85-e99dcec09cb9';
  const idB = '11111111-2222-3333-4444-555555555555';
  assert.equal(makeRouteRefreshKey('nav1', idA.toUpperCase()), `nav1:${idA}`);

  // Route A returns stale under StrictMode replay -> entry stays settled as error (no spinner hang, no false 404)
  let callsA = 0;
  let resultA: EnsureRouteResult = 'stale';
  let resolveStale!: (v: EnsureRouteResult) => void;
  const runnerA = () => {
    callsA += 1;
    if (resultA === 'stale') {
      return new Promise<EnsureRouteResult>((r) => { resolveStale = r; });
    }
    return Promise.resolve(resultA);
  };

  const sA1: MissingRouteLookupStatus[] = [];
  const sA2: MissingRouteLookupStatus[] = [];
  const unsubA1 = mgr.run('navA', idA, runnerA, (st) => sA1.push(st));
  unsubA1(); // StrictMode unmount
  const unsubA2 = mgr.run('navA', idA, runnerA, (st) => sA2.push(st));
  await flush();
  assert.equal(callsA, 1);
  resolveStale('stale');
  await flush();
  assert.deepEqual(sA1, ['loading']);
  assert.equal(sA2[sA2.length - 1], 'error', 'StrictMode reattached listener must receive error on stale');
  assert.equal(mgr.getStatus('navA', idA), 'error', 'stale entry must remain as error for Retry, not be deleted');
  unsubA2();

  // Retry clears the key and succeeds
  resultA = 'found';
  mgr.clear('navA', idA);
  const sA3: MissingRouteLookupStatus[] = [];
  const unsubA3 = mgr.run('navA', idA, runnerA, (st) => sA3.push(st));
  await flush();
  assert.equal(callsA, 2);
  assert.equal(sA3[sA3.length - 1], 'found');
  unsubA3();

  // Navigating to ID B with a fresh navKey works cleanly
  const sB: MissingRouteLookupStatus[] = [];
  const unsubB = mgr.run('navB', idB, async () => 'found', (st) => sB.push(st));
  await flush();
  assert.equal(sB[sB.length - 1], 'found');
  unsubB();
});

test('AppStore, RouteDetails, and sw.js preserve hook order, race safety, safe error UI, and non-cached API fetches', () => {
  const store = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(store, /ensureRouteLoaded: \(routeId: string\) => Promise<EnsureRouteResult>/);
  assert.match(store, /routeExistsById\(client, routeId\)/);
  assert.match(store, /if \(!exists\) return 'not_found'/);
  assert.match(store, /postSession\?\.user\.id \?\? null\) !== expectedUserId/);
  assert.match(store, /return 'stale'/);
  assert.match(store, /manualLocation: s\.manualLocation/);

  const details = readFileSync('src/pages/RouteDetails.tsx', 'utf8');
  const earlyReturnIdx = details.indexOf('if (!route) {');
  assert.ok(earlyReturnIdx > 0, 'RouteDetails should guard missing route');
  const afterEarlyReturn = details.slice(earlyReturnIdx);
  assert.doesNotMatch(afterEarlyReturn, /\buse(State|Effect|Memo|Callback|Ref|Params|Location|Navigate)\s*\(/);
  assert.match(details, /createMissingRouteLookupManager/);
  assert.match(details, /isValidRouteId/);
  assert.match(details, /Loading route…/);
  assert.match(details, /Could not load route/);
  assert.match(details, /lookupManagerRef\.current\.clear\(navKey, id\)/);
  // Ensure no raw backend error state string is rendered
  assert.doesNotMatch(details, /lookupError/);

  const sw = readFileSync('public/sw.js', 'utf8');
  const swCode = sw.replace(/\/\/.*$/gm, '');
  assert.match(swCode, /request\.mode !== 'navigate'/);
  assert.match(swCode, /fetch\(request\)/);
  assert.doesNotMatch(swCode, /supabase/i);
});
