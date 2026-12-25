import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  attachHomeRefreshListeners,
  createHomeRefreshCoalescer,
  HOME_REFRESH_COOLDOWN_MS,
  shouldAcceptQueueSnapshot,
  type HomeRefreshDocumentTarget,
  type HomeRefreshEventTarget,
  type HomeRefreshTimerHandle,
} from '../src/lib/homeRefresh.ts';
import { mergeHomeOwnCollections } from '../src/lib/homeScope.ts';
import type { AppState } from '../src/types.ts';
import type { RiderRideQueue } from '../src/lib/rideQueue.ts';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFakeClock(initialMs = 10_000) {
  let now = initialMs;
  let nextId = 1;
  const timers = new Map<number, { fireAt: number; cb: () => void }>();

  return {
    now: () => now,
    setTimeout: (cb: () => void, ms: number): HomeRefreshTimerHandle => {
      const id = nextId++;
      timers.set(id, { fireAt: now + Math.max(0, ms), cb });
      return id;
    },
    clearTimeout: (handle: HomeRefreshTimerHandle) => {
      timers.delete(Number(handle));
    },
    pendingCount: () => timers.size,
    async advanceBy(ms: number) {
      await Promise.resolve();
      await Promise.resolve();
      const target = now + ms;
      while (true) {
        let nextEntry: [number, { fireAt: number; cb: () => void }] | null = null;
        for (const entry of timers.entries()) {
          if (entry[1].fireAt <= target) {
            if (!nextEntry || entry[1].fireAt < nextEntry[1].fireAt) {
              nextEntry = entry;
            }
          }
        }
        if (!nextEntry) break;
        const [id, entry] = nextEntry;
        timers.delete(id);
        now = entry.fireAt;
        entry.cb();
        await Promise.resolve();
        await Promise.resolve();
      }
      now = target;
      await Promise.resolve();
      await Promise.resolve();
    },
  };
}

function makeMockEventTarget(): HomeRefreshEventTarget & {
  emit: (type: string, event?: Record<string, unknown>) => void;
  listenerCount: (type: string) => number;
} {
  const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();
  return {
    addEventListener(type, listener) {
      let set = listeners.get(type);
      if (!set) {
        set = new Set();
        listeners.set(type, set);
      }
      set.add(listener);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener);
    },
    emit(type, event = {}) {
      for (const listener of listeners.get(type) ?? []) {
        if (typeof listener === 'function') {
          listener(event as Event);
        } else {
          listener.handleEvent(event as Event);
        }
      }
    },
    listenerCount(type) {
      return listeners.get(type)?.size ?? 0;
    },
  };
}

function makeState(activeUserId: string | null): AppState {
  return {
    version: 2,
    activeUserId,
    manualLocation: null,
    routes: [],
    users: [],
    photos: [],
    comments: [],
    reports: [],
    ratings: [],
    bookmarks: {},
    completions: [],
  };
}

test('AppStore uses shared trailing coalescer utility for silent Home collection refreshes with save guards', () => {
  const src = readFileSync('src/context/AppStore.tsx', 'utf8');

  assert.match(src, /from '\.\.\/lib\/homeRefresh';/);
  assert.match(src, /HOME_REFRESH_COOLDOWN_MS/);
  assert.match(src, /createHomeRefreshCoalescer\(/);
  assert.match(src, /attachHomeRefreshListeners\(/);
  assert.match(src, /homeCollectionsCoalescerRef/);
  assert.match(src, /coalescer\.dispose\(\)/);
  assert.match(src, /homeCollectionsMutationSeqRef/);

  // Listener effect is scoped to signed-in live Home and disposes on unmount/route/user change.
  assert.match(src, /if \(!db \|\| !onHome \|\| fullLoadedRef\.current \|\| !activeUser\?\.id\) return;/);
  assert.match(src, /document\.visibilityState === 'visible'/);
  assert.match(src, /!busy\.current/);
  assert.match(src, /isHomeRoute\(pathnameRef\.current\)/);
  assert.match(src, /refreshHomeCollections\(expectedUserId,\s*undefined,\s*\{\s*silent:\s*true\s*\}\)/);
  assert.match(src, /detach\(\);\s*coalescer\.dispose\(\);/);

  // Silent path skips loading flash, swallows transient errors, guards writes, and avoids global loadState.
  assert.match(src, /if \(!silent\) \{\s*setHomeScopeStatus\(\(prev\) => \(\{/);
  assert.match(src, /if \(\s*silent \|\|\s*signal\?\.aborted/);
  assert.match(src, /if \(!options\?\.profileOnly\) \{\s*homeCollectionsMutationSeqRef\.current \+= 1;/);
  assert.match(src, /mutationSeqAtStart !== homeCollectionsMutationSeqRef\.current/);
  assert.match(src, /if \(seq === homeCollectionsGuardRef\.current\) \{\s*homeCollectionsInFlightRef\.current = false;/);

  // Ensure the Home silent refresh path does not call loadState.
  const refreshFnStart = src.indexOf('const refreshHomeCollections = useCallback(');
  const refreshFnEnd = src.indexOf('const moderationTokenRef = useRef(0);');
  assert.ok(refreshFnStart > 0 && refreshFnEnd > refreshFnStart);
  const refreshFnBody = src.slice(refreshFnStart, refreshFnEnd);
  assert.match(refreshFnBody, /loadOwnHomeCollections/);
  assert.doesNotMatch(refreshFnBody, /\bloadState\b/);
});

test('RideQueueContext uses shared trailing coalescer utility and snapshot freshness guard', () => {
  const src = readFileSync('src/context/RideQueueContext.tsx', 'utf8');

  assert.match(src, /import \{ useLocation \} from 'react-router-dom';/);
  assert.match(src, /import \{ isHomeRoute \} from '\.\.\/lib\/homeScope';/);
  assert.match(src, /from '\.\.\/lib\/homeRefresh';/);
  assert.match(src, /HOME_REFRESH_COOLDOWN_MS/);
  assert.match(src, /createHomeRefreshCoalescer\(/);
  assert.match(src, /attachHomeRefreshListeners\(/);
  assert.match(src, /shouldAcceptQueueSnapshot\(/);
  assert.match(src, /coalescerRef\.current\?\.cancelPending\(\)/);
  assert.match(src, /mutationSeqRef/);
  assert.match(src, /silentInFlightRef/);
  assert.match(src, /lastRefreshAtRef/);

  // Only signed-in live Home attaches listeners; demo mode and guests remain no-ops.
  assert.match(src, /if \(!live \|\| !supabaseClient \|\| !userId \|\| !onHome\) return;/);
  assert.match(src, /document\.visibilityState === 'visible'/);
  assert.match(src, /!busyRef\.current/);
  assert.match(src, /isHomeRoute\(pathnameRef\.current\)/);
  assert.match(src, /detach\(\);\s*coalescer\.dispose\(\);/);

  // Silent refresh never flashes loading/error and discards stale or superseded responses.
  const silentStart = src.indexOf('const refreshSilently = useCallback(');
  const silentEnd = src.indexOf('// Clear stale state and reload');
  assert.ok(silentStart > 0 && silentEnd > silentStart);
  const silentBody = src.slice(silentStart, silentEnd);
  assert.doesNotMatch(silentBody, /setLoading\(/);
  assert.doesNotMatch(silentBody, /setLoaded\(/);
  assert.doesNotMatch(silentBody, /setError\(/);
  assert.match(silentBody, /shouldAcceptQueueSnapshot\(current, incoming\)/);
  assert.match(silentBody, /mutationSeqAtStart !== mutationSeqRef\.current/);
  assert.match(silentBody, /activeUserRef\.current !== userId/);
  assert.match(silentBody, /!isHomeRoute\(pathnameRef\.current\)/);
  assert.match(src, /mutationSeqRef\.current \+= 1;/);
});

test('createHomeRefreshCoalescer does not drop rapid second focus during cooldown', async () => {
  const clock = makeFakeClock(10_000);
  let serverOrder = ['r1', 'r2'];
  let committedOrder: string[] = [];
  let fetchCount = 0;

  const coalescer = createHomeRefreshCoalescer({
    cooldownMs: HOME_REFRESH_COOLDOWN_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    run: async () => {
      fetchCount += 1;
      const snapshot = [...serverOrder];
      await Promise.resolve();
      committedOrder = snapshot;
    },
  });

  // First focus runs immediately.
  coalescer.trigger();
  assert.equal(fetchCount, 1);
  await clock.advanceBy(50);
  assert.deepEqual(committedOrder, ['r1', 'r2']);

  // Second tab reorders, then first tab gets a rapid burst of focus events inside the 1s cooldown.
  serverOrder = ['r2', 'r1'];
  await clock.advanceBy(150); // t = 10_200, only 200ms since first fetch started
  coalescer.trigger();
  coalescer.trigger();
  coalescer.trigger();
  assert.equal(fetchCount, 1);
  assert.equal(coalescer.hasPending, true);
  assert.equal(clock.pendingCount(), 1);

  // Before cooldown expires, no extra fetch runs.
  await clock.advanceBy(799);
  assert.equal(fetchCount, 1);
  assert.deepEqual(committedOrder, ['r1', 'r2']);

  // At cooldown expiry, the trailing refresh runs once and updates Home.
  await clock.advanceBy(1);
  assert.equal(fetchCount, 2);
  assert.equal(coalescer.hasPending, false);
  assert.deepEqual(committedOrder, ['r2', 'r1']);

  coalescer.dispose();
});

test('createHomeRefreshCoalescer queues one trailing refresh for events arriving during in-flight request', async () => {
  const clock = makeFakeClock(20_000);
  let fetchCount = 0;
  let pendingFetch = deferred<string[]>();
  let committed: string[] = ['initial'];

  const coalescer = createHomeRefreshCoalescer({
    cooldownMs: HOME_REFRESH_COOLDOWN_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    run: async () => {
      fetchCount += 1;
      const next = await pendingFetch.promise;
      committed = next;
    },
  });

  // First refresh starts and stays in flight.
  coalescer.trigger();
  assert.equal(fetchCount, 1);
  assert.equal(coalescer.isInFlight, true);

  // Multiple focus/visibility events arrive while the first fetch is in flight.
  await clock.advanceBy(100);
  coalescer.trigger();
  coalescer.trigger();
  assert.equal(fetchCount, 1);
  assert.equal(coalescer.hasPending, true);

  // First fetch resolves with stale pre-reorder snapshot.
  pendingFetch.resolve(['before-reorder']);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(committed, ['before-reorder']);
  assert.equal(coalescer.isInFlight, false);
  assert.equal(coalescer.hasPending, true);
  assert.equal(clock.pendingCount(), 1);

  // After remaining cooldown elapses (900ms left), the trailing fetch runs once with fresh data.
  pendingFetch = deferred<string[]>();
  await clock.advanceBy(900);
  assert.equal(fetchCount, 2);
  pendingFetch.resolve(['after-reorder']);
  await Promise.resolve();
  await Promise.resolve();
  assert.deepEqual(committed, ['after-reorder']);
  assert.equal(coalescer.hasPending, false);

  coalescer.dispose();
});

test('createHomeRefreshCoalescer cancels pending and in-flight follow-ups on dispose and cancelPending', async () => {
  const clock = makeFakeClock(30_000);
  let fetchCount = 0;
  let pendingFetch = deferred<void>();

  const coalescer = createHomeRefreshCoalescer({
    cooldownMs: HOME_REFRESH_COOLDOWN_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    run: () => {
      fetchCount += 1;
      return pendingFetch.promise;
    },
  });

  // cancelPending clears a queued cooldown timer without permanently disabling future triggers.
  coalescer.markRefreshed(clock.now());
  coalescer.trigger();
  assert.equal(coalescer.hasPending, true);
  assert.equal(clock.pendingCount(), 1);
  coalescer.cancelPending();
  assert.equal(coalescer.hasPending, false);
  assert.equal(clock.pendingCount(), 0);
  await clock.advanceBy(2_000);
  assert.equal(fetchCount, 0);

  // Future triggers still work after cancelPending.
  coalescer.trigger();
  assert.equal(fetchCount, 1);

  // Trigger another refresh while in flight, then dispose (simulating unmount/route/user change).
  coalescer.trigger();
  assert.equal(coalescer.hasPending, true);
  coalescer.dispose();
  assert.equal(coalescer.hasPending, false);
  assert.equal(clock.pendingCount(), 0);

  // Completing the in-flight request must NOT schedule a trailing run after dispose.
  pendingFetch.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await clock.advanceBy(5_000);
  assert.equal(fetchCount, 1);
  assert.equal(clock.pendingCount(), 0);

  // Further triggers after dispose are ignored.
  coalescer.trigger();
  await clock.advanceBy(5_000);
  assert.equal(fetchCount, 1);
});

test('createHomeRefreshCoalescer respects save guard (canRun) and transient failures', async () => {
  const clock = makeFakeClock(40_000);
  let busy = false;
  let fetchCount = 0;
  let committed = ['initial'];
  let shouldFail = false;

  const coalescer = createHomeRefreshCoalescer({
    cooldownMs: HOME_REFRESH_COOLDOWN_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    canRun: () => !busy,
    run: async () => {
      fetchCount += 1;
      if (shouldFail) throw new Error('network down');
      committed = [`run-${fetchCount}`];
    },
  });

  // While saving (busy = true), trigger is ignored.
  busy = true;
  coalescer.trigger();
  assert.equal(fetchCount, 0);
  assert.equal(coalescer.hasPending, false);

  // After save completes, transient error preserves committed state.
  busy = false;
  shouldFail = true;
  coalescer.trigger();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fetchCount, 1);
  assert.deepEqual(committed, ['initial']);

  // Rapid retry queued during cooldown after a failed run still executes once cooldown expires.
  shouldFail = false;
  coalescer.trigger();
  assert.equal(coalescer.hasPending, true);
  await clock.advanceBy(HOME_REFRESH_COOLDOWN_MS);
  assert.equal(fetchCount, 2);
  assert.deepEqual(committed, ['run-2']);

  // If a save starts before a pending trailing timer fires, the stale trailing run is skipped.
  coalescer.trigger();
  assert.equal(coalescer.hasPending, true);
  busy = true;
  await clock.advanceBy(HOME_REFRESH_COOLDOWN_MS);
  assert.equal(fetchCount, 2);
  assert.equal(coalescer.hasPending, false);

  coalescer.dispose();
});

test('attachHomeRefreshListeners ignores hidden/non-persisted events, coalesces bursts, and detaches cleanly', async () => {
  const clock = makeFakeClock(50_000);
  const win = makeMockEventTarget();
  const docTarget = makeMockEventTarget();
  const doc: HomeRefreshDocumentTarget = {
    visibilityState: 'hidden',
    addEventListener: docTarget.addEventListener,
    removeEventListener: docTarget.removeEventListener,
  };

  let fetchCount = 0;
  let serverVersion = 'v1';
  let committed = '';

  const coalescer = createHomeRefreshCoalescer({
    cooldownMs: HOME_REFRESH_COOLDOWN_MS,
    now: clock.now,
    setTimeout: clock.setTimeout,
    clearTimeout: clock.clearTimeout,
    canRun: () => doc.visibilityState === 'visible',
    run: async () => {
      fetchCount += 1;
      committed = serverVersion;
    },
  });

  const detach = attachHomeRefreshListeners(() => coalescer.trigger(), {
    windowTarget: win,
    documentTarget: doc,
  });

  // Hidden tab and non-bfcache pageshow are ignored.
  win.emit('focus');
  docTarget.emit('visibilitychange');
  doc.visibilityState = 'visible';
  win.emit('pageshow', { persisted: false });
  assert.equal(fetchCount, 0);

  // Visible burst of visibilitychange + focus + bfcache pageshow coalesces into a single run.
  docTarget.emit('visibilitychange');
  win.emit('focus');
  win.emit('pageshow', { persisted: true });
  await Promise.resolve();
  assert.equal(fetchCount, 1);
  assert.equal(committed, 'v1');

  // Rapid second focus after reorder inside cooldown schedules a trailing refresh instead of dropping.
  serverVersion = 'v2';
  await clock.advanceBy(250);
  win.emit('focus');
  docTarget.emit('visibilitychange');
  assert.equal(fetchCount, 1);
  assert.equal(coalescer.hasPending, true);

  await clock.advanceBy(750);
  assert.equal(fetchCount, 2);
  assert.equal(committed, 'v2');

  // Detach removes all listeners cleanly and dispose clears any pending work.
  detach();
  coalescer.dispose();
  assert.equal(win.listenerCount('focus'), 0);
  assert.equal(docTarget.listenerCount('visibilitychange'), 0);
  assert.equal(win.listenerCount('pageshow'), 0);
});

test('shouldAcceptQueueSnapshot rejects older revisions and stale timestamps while accepting newer ones', () => {
  const current: RiderRideQueue = {
    items: [{ routeId: 'r1', note: 'local' }],
    revision: 4,
    updatedAt: '2026-12-25T10:00:00.000Z',
  };

  assert.equal(
    shouldAcceptQueueSnapshot(current, { revision: 3, updatedAt: '2026-12-25T11:00:00.000Z' }),
    false,
  );
  assert.equal(
    shouldAcceptQueueSnapshot(current, { revision: 4, updatedAt: current.updatedAt }),
    false,
  );
  assert.equal(
    shouldAcceptQueueSnapshot(current, { revision: 4, updatedAt: '2026-12-25T09:59:59.000Z' }),
    false,
  );
  assert.equal(
    shouldAcceptQueueSnapshot(current, { revision: 4, updatedAt: '2026-12-25T10:00:01.000Z' }),
    true,
  );
  assert.equal(
    shouldAcceptQueueSnapshot(current, { revision: 5, updatedAt: '2026-12-25T10:00:05.000Z' }),
    true,
  );
});

test('mergeHomeOwnCollections preserves auth isolation during silent Home refreshes', () => {
  const initial: AppState = {
    ...makeState('rider-a'),
    bookmarks: { 'rider-a': ['r-old'] },
    completions: [{ id: 'c-old', routeId: 'r-old', userId: 'rider-a', completedAt: '2026-12-24T00:00:00Z' }],
  };

  // Mismatched rider payload is rejected untouched.
  const rejected = mergeHomeOwnCollections(
    initial,
    {
      userId: 'rider-b',
      bookmarkIds: ['secret-b'],
      completions: [{ id: 'c-b', routeId: 'secret-b', userId: 'rider-b', completedAt: '2026-12-25T00:00:00Z' }],
      ratings: [],
      truncated: false,
    },
    'rider-a',
  );
  assert.equal(rejected, initial);
  assert.deepEqual(rejected.bookmarks, { 'rider-a': ['r-old'] });

  // Matching rider payload updates favorites and completions cleanly.
  const updated = mergeHomeOwnCollections(
    initial,
    {
      userId: 'rider-a',
      bookmarkIds: ['r-new', 'r-old'],
      completions: [
        { id: 'c-new', routeId: 'r-new', userId: 'rider-a', completedAt: '2026-12-25T01:00:00Z' },
        { id: 'c-old', routeId: 'r-old', userId: 'rider-a', completedAt: '2026-12-24T00:00:00Z' },
      ],
      ratings: [],
      truncated: false,
    },
    'rider-a',
  );
  assert.deepEqual(updated.bookmarks['rider-a'], ['r-new', 'r-old']);
  assert.deepEqual(updated.completions.map((c) => c.id), ['c-new', 'c-old']);
});
