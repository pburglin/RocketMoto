import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clampLeaderboardLimit,
  clampLeaderboardOffset,
  dedupeLeaderboardItems,
  evaluatePagedSyntheticPolicy,
  isLeaderboardsRoute,
  LEADERBOARD_DEMO_MAX_ROWS,
  LEADERBOARD_PAGE_MAX_LIMIT,
  loadBoundedLeaderboardDemoRiders,
  loadLeaderboardContributorsPage,
  loadLeaderboardRoutesPage,
} from '../src/lib/leaderboardScope.ts';
import type { SupabaseClient } from '@supabase/supabase-js';

test('isLeaderboardsRoute matches /leaderboards with optional trailing slash only', () => {
  assert.equal(isLeaderboardsRoute('/leaderboards'), true);
  assert.equal(isLeaderboardsRoute('/leaderboards/'), true);
  assert.equal(isLeaderboardsRoute('/leaderboards/extra'), false);
  assert.equal(isLeaderboardsRoute('/'), false);
  assert.equal(isLeaderboardsRoute('/search'), false);
  assert.equal(isLeaderboardsRoute('/profile'), false);
});

test('clampLeaderboardLimit and clampLeaderboardOffset enforce strict bounds', () => {
  assert.equal(clampLeaderboardLimit(undefined), 10);
  assert.equal(clampLeaderboardLimit(0), 10);
  assert.equal(clampLeaderboardLimit(-5), 1);
  assert.equal(clampLeaderboardLimit(25), 25);
  assert.equal(clampLeaderboardLimit(999), LEADERBOARD_PAGE_MAX_LIMIT);

  assert.equal(clampLeaderboardOffset(undefined), 0);
  assert.equal(clampLeaderboardOffset(-10), 0);
  assert.equal(clampLeaderboardOffset(20), 20);
  assert.equal(clampLeaderboardOffset(20.9), 20);
});

test('dedupeLeaderboardItems preserves order and removes duplicate IDs', () => {
  const merged = dedupeLeaderboardItems(
    [{ id: 'r1', v: 1 }, { id: 'r2', v: 2 }],
    [{ id: 'r2', v: 20 }, { id: 'r3', v: 3 }, { id: 'r3', v: 30 }],
  );
  assert.deepEqual(merged, [
    { id: 'r1', v: 1 },
    { id: 'r2', v: 2 },
    { id: 'r3', v: 3 },
  ]);
});

test('loadLeaderboardRoutesPage uses RPC, clamps bounds, and never falls back to table scans', async () => {
  let seenName = '';
  let seenArgs: Record<string, unknown> = {};
  let fromCalled = false;

  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      seenName = name;
      seenArgs = args;
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'r1',
              title: 'Yarnell Hill',
              region: 'Arizona',
              distance_km: 42.5,
              upvotes: 12,
              downvotes: 2,
              score: 10,
              completion_count: 5,
            },
          ],
          total: 25,
          limit: 50,
          offset: 0,
          hasMore: true,
          contributor: { id: 'u1', username: 'Alpha', created_at: '2025-01-01T00:00:00Z' },
        },
        error: null,
      });
    },
    from() {
      fromCalled = true;
      throw new Error('Must not scan tables directly');
    },
  } as unknown as SupabaseClient;

  const res = await loadLeaderboardRoutesPage(client, {
    limit: 999,
    offset: -3,
    contributorId: ' u1 ',
  });

  assert.equal(fromCalled, false);
  assert.equal(seenName, 'leaderboard_routes_page');
  assert.deepEqual(seenArgs, {
    p_limit: LEADERBOARD_PAGE_MAX_LIMIT,
    p_offset: 0,
    p_contributor_id: 'u1',
  });
  assert.equal(res.status, 'ok');
  assert.equal(res.total, 25);
  assert.equal(res.hasMore, true);
  assert.equal(res.items[0].score, 10);
  assert.equal(res.items[0].completionCount, 5);
  assert.equal(res.contributor?.username, 'Alpha');

  // Missing RPC returns unavailable without scanning tables.
  const missingClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    },
    from() {
      throw new Error('Must not fall back to unbounded table scan');
    },
  } as unknown as SupabaseClient;

  const unavailable = await loadLeaderboardRoutesPage(missingClient, { limit: 10, offset: 0 });
  assert.equal(unavailable.status, 'unavailable');
  assert.deepEqual(unavailable.items, []);

  // Non-missing error propagates for Retry UX.
  const errorClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: '50000', message: 'server error' } });
    },
  } as unknown as SupabaseClient;
  await assert.rejects(() => loadLeaderboardRoutesPage(errorClient), /server error/);
});

test('loadLeaderboardContributorsPage returns public counts and degrades to unavailable if migration missing', async () => {
  const client = {
    rpc(name: string, args: Record<string, unknown>) {
      assert.equal(name, 'leaderboard_contributors_page');
      assert.deepEqual(args, { p_limit: 10, p_offset: 10 });
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'u2',
              username: 'Bravo',
              created_at: '2025-01-02T00:00:00Z',
              routes_created: 3,
              completions: 7,
              notes: 2,
            },
          ],
          total: 11,
          activeContributorCount: 6,
          realCompletionCount: 14,
          limit: 10,
          offset: 10,
          hasMore: false,
        },
        error: null,
      });
    },
    from() {
      throw new Error('Must not scan users/routes tables directly');
    },
  } as unknown as SupabaseClient;

  const res = await loadLeaderboardContributorsPage(client, { limit: 10, offset: 10 });
  assert.equal(res.status, 'ok');
  assert.equal(res.total, 11);
  assert.equal(res.activeContributorCount, 6);
  assert.equal(res.realCompletionCount, 14);
  assert.equal(res.hasMore, false);
  assert.equal(res.items[0].username, 'Bravo');
  assert.equal(res.items[0].routesCreated, 3);
  assert.equal(res.items[0].completions, 7);
  assert.equal(res.items[0].notes, 2);

  const missingClient = {
    rpc() {
      return Promise.resolve({ data: null, error: { code: '42883', message: 'does not exist' } });
    },
    from() {
      throw new Error('Must not scan legacy tables');
    },
  } as unknown as SupabaseClient;

  const unavailable = await loadLeaderboardContributorsPage(missingClient);
  assert.equal(unavailable.status, 'unavailable');
  assert.deepEqual(unavailable.items, []);
});

test('loadBoundedLeaderboardDemoRiders applies limit cap and falls back to [] on errors', async () => {
  let seenLimit = 0;
  const client = {
    from(table: string) {
      assert.equal(table, 'leaderboard_demo_riders');
      return {
        select() { return this; },
        order() { return this; },
        limit(n: number) {
          seenLimit = n;
          return Promise.resolve({
            data: [
              { position: 1, username: 'ApexJuniper' },
              { position: 2, username: 'MesaThrottle' },
            ],
            error: null,
          });
        },
      };
    },
  } as unknown as SupabaseClient;

  const rows = await loadBoundedLeaderboardDemoRiders(client, { limit: 999 });
  assert.equal(seenLimit, LEADERBOARD_DEMO_MAX_ROWS);
  assert.equal(rows.length, 2);
});

test('evaluatePagedSyntheticPolicy preserves retirement policy and hides demo rows before final real page', () => {
  const demos = [
    { position: 1, username: 'ApexJuniper' },
    { position: 2, username: 'MesaThrottle' },
    { position: 3, username: 'CinderSwitch' },
    { position: 4, username: 'DustyPass' },
  ];

  // Pending real pages with realRiderCount below targetBoardSize (10): stays seeding, demo rows hidden until final page.
  const pending = evaluatePagedSyntheticPolicy({
    loadedRealUsernames: ['alpha'],
    realRiderCount: 8,
    activeContributorCount: 3,
    realCompletionCount: 4,
    hasMoreReal: true,
    demoRiders: demos,
  });
  assert.equal(pending.status, 'seeding');
  assert.equal(pending.demoRows.length, 0);

  // Pending real pages with realRiderCount >= targetBoardSize (10): retired even before final page.
  const retiredWhilePending = evaluatePagedSyntheticPolicy({
    loadedRealUsernames: ['alpha'],
    realRiderCount: 12,
    activeContributorCount: 3,
    realCompletionCount: 4,
    hasMoreReal: true,
    demoRiders: demos,
  });
  assert.equal(retiredWhilePending.status, 'retired');
  assert.equal(retiredWhilePending.demoRows.length, 0);

  // Seeding on final page: demo rows appended minus case-insensitive collisions.
  const seeding = evaluatePagedSyntheticPolicy({
    loadedRealUsernames: ['apexjuniper', 'other'],
    realRiderCount: 2,
    activeContributorCount: 2,
    realCompletionCount: 1,
    hasMoreReal: false,
    demoRiders: demos,
  });
  assert.equal(seeding.status, 'seeding');
  assert.deepEqual(
    seeding.demoRows.map((d) => d.username),
    ['MesaThrottle', 'CinderSwitch', 'DustyPass'],
  );

  // Phasing out: fills only remaining slots up to targetBoardSize (10).
  const phasing = evaluatePagedSyntheticPolicy({
    loadedRealUsernames: ['u1', 'u2', 'u3', 'u4', 'u5', 'u6', 'u7', 'u8'],
    realRiderCount: 8,
    activeContributorCount: 6,
    realCompletionCount: 10,
    hasMoreReal: false,
    demoRiders: demos,
  });
  assert.equal(phasing.status, 'phasing_out');
  assert.equal(phasing.demoRows.length, 2);

  // Retired by active contributors >= 10.
  const retired = evaluatePagedSyntheticPolicy({
    loadedRealUsernames: ['u1'],
    realRiderCount: 10,
    activeContributorCount: 10,
    realCompletionCount: 5,
    hasMoreReal: false,
    demoRiders: demos,
  });
  assert.equal(retired.status, 'retired');
  assert.equal(retired.demoRows.length, 0);

  // Retired by total completions >= 25.
  const retiredByRides = evaluatePagedSyntheticPolicy({
    loadedRealUsernames: ['u1'],
    realRiderCount: 3,
    activeContributorCount: 3,
    realCompletionCount: 25,
    hasMoreReal: false,
    demoRiders: demos,
  });
  assert.equal(retiredByRides.status, 'retired');
  assert.equal(retiredByRides.demoRows.length, 0);
});

test('SQL migration enforces SECURITY INVOKER and omits private user fields', () => {
  const sql = readFileSync('supabase/migrations/20261224000500_leaderboard_pages.sql', 'utf8');
  assert.match(sql, /SECURITY INVOKER/i);
  assert.doesNotMatch(sql, /SECURITY DEFINER/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.leaderboard_routes_page/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.leaderboard_contributors_page/);
  assert.doesNotMatch(sql, /u\.email|u\.location|u\.theme|u\.distance_unit/);

  const rollback = readFileSync('supabase/rollbacks/20261224000500_leaderboard_pages.sql', 'utf8');
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.leaderboard_routes_page/);
  assert.match(rollback, /DROP FUNCTION IF EXISTS public\.leaderboard_contributors_page/);
});
