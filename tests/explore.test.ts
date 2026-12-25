import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createExploreRequestGuard,
  dedupeExploreEntries,
  EXPLORE_PAGE_SIZE,
  fetchExplorePage,
  isSearchRoute,
  paginateExploreMemory,
  toKmLimit,
  type ExploreFilters,
  type ExploreRouteEntry,
} from '../src/lib/explore.ts';
import { loadMinimalState } from '../src/lib/repository.ts';

function makeEntry(
  id: string,
  overrides: Partial<{
    title: string;
    subtitle: string;
    region: string;
    description: string;
    surface: 'paved' | 'mixed' | 'gravel' | 'unknown';
    tags: string[];
    distanceKm: number;
    createdAt: string;
    score: number;
    distanceFromUserKm: number | null;
    isCompleted: boolean;
    isBookmarked: boolean;
  }> = {},
): ExploreRouteEntry {
  const score = overrides.score ?? 10;
  return {
    route: {
      id,
      stageNumber: '01',
      title: overrides.title ?? `Route ${id}`,
      shortTitle: overrides.title ?? `Route ${id}`,
      subtitle: overrides.subtitle ?? 'Desert canyon loop',
      region: overrides.region ?? 'Yavapai County',
      description: overrides.description ?? 'Scenic motorcycle ride',
      roadNotes: '',
      surface: overrides.surface ?? 'paved',
      difficulty: 'Moderate',
      elevationGainFt: 1000,
      peakElevationFt: 4500,
      distanceKm: overrides.distanceKm ?? 40,
      durationMinutes: 45,
      waypoints: [
        { lat: 34.0, lng: -112.0 },
        { lat: 34.2, lng: -112.2 },
      ],
      startPoint: { lat: 34.0, lng: -112.0 },
      endPoint: { lat: 34.2, lng: -112.2 },
      heroImage: '/yarnell.webp',
      heroObjectPosition: '75% 60%',
      tags: (overrides.tags ?? ['curves', 'scenic']) as ExploreRouteEntry['route']['tags'],
      createdBy: 'rider-1',
      createdAt: overrides.createdAt ?? '2025-01-01T00:00:00Z',
      baseUpvotes: Math.max(score, 0),
      baseDownvotes: Math.max(-score, 0),
    },
    stats: {
      upvotes: Math.max(score, 0),
      downvotes: Math.max(-score, 0),
      score,
      userVote: 0,
      bookmarkCount: overrides.isBookmarked ? 1 : 0,
      isBookmarked: Boolean(overrides.isBookmarked),
      completionCount: overrides.isCompleted ? 1 : 0,
      isCompleted: Boolean(overrides.isCompleted),
      distanceFromUserKm: overrides.distanceFromUserKm === undefined ? 20 : overrides.distanceFromUserKm,
    },
  };
}

const baseFilters: ExploreFilters = {
  query: '',
  tags: [],
  surface: 'all',
  maxFromUser: '',
  maxRouteLength: '',
  sortBy: 'distance',
  hideCompleted: false,
  distanceUnit: 'mi',
  signedIn: true,
};

test('explore_routes_page migration enforces security invoker, single filtered CTE, global rank, stripped road cache, and deterministic id tie-break', () => {
  const sql = readFileSync('supabase/migrations/20261223000400_explore_page.sql', 'utf8');
  assert.match(sql, /create or replace function public\.explore_routes_page/i);
  assert.match(sql, /security invoker/i);
  assert.doesNotMatch(sql, /security definer/i);
  assert.match(sql, /set search_path = public, extensions, pg_temp/i);
  assert.match(sql, /least\(greatest\(coalesce\(p_limit, 20\), 1\), 50\)/i);
  assert.match(sql, /v_rider uuid := auth\.uid\(\)/i);
  assert.match(sql, /row_number\(\) over \(order by r\.created_at desc nulls last, r\.id asc\) as global_rank/i);
  assert.match(sql, /'stage_number', e\.global_rank/i);
  assert.match(sql, /- array\['roadCache', 'roadGeometry'\]/i);
  // Single filtered CTE shared by count and page (no duplicate filter CTE)
  assert.equal((sql.match(/\bfiltered as \(/gi) ?? []).length, 1);
  assert.match(sql, /total_count as \(/i);
  assert.match(sql, /enriched as \(/i);
  assert.match(sql, /from paged p/i);
  assert.match(sql, /p_hide_completed/i);
  assert.match(sql, /st_distance\(r\.start_point::geography, v_origin::geography\) \/ 1000\.0/i);
  assert.match(sql, /when v_sort = 'popularity' then \(f\.upvotes - f\.downvotes\) end desc nulls last/i);
  assert.match(sql, /f\.id asc/i);
  assert.match(sql, /e\.id asc/i);
  assert.match(sql, /'hasMore'/);
  assert.match(sql, /'total'/);
  assert.match(sql, /revoke execute on function public\.explore_routes_page/i);
  assert.match(sql, /grant execute on function public\.explore_routes_page[\s\S]*to anon, authenticated/i);
});

test('paginateExploreMemory pages 20 at a time across 45 routes with no overlap', () => {
  const catalog = Array.from({ length: 45 }, (_, i) =>
    makeEntry(`route-${String(i + 1).padStart(3, '0')}`, {
      distanceFromUserKm: i + 1,
    }),
  );

  const p1 = paginateExploreMemory(catalog, baseFilters, 0, EXPLORE_PAGE_SIZE);
  assert.equal(p1.items.length, 20);
  assert.equal(p1.total, 45);
  assert.equal(p1.hasMore, true);
  assert.equal(p1.items[0].route.id, 'route-001');
  assert.equal(p1.items[19].route.id, 'route-020');

  const p2 = paginateExploreMemory(catalog, baseFilters, 20, EXPLORE_PAGE_SIZE);
  assert.equal(p2.items.length, 20);
  assert.equal(p2.total, 45);
  assert.equal(p2.hasMore, true);

  const p3 = paginateExploreMemory(catalog, baseFilters, 40, EXPLORE_PAGE_SIZE);
  assert.equal(p3.items.length, 5);
  assert.equal(p3.total, 45);
  assert.equal(p3.hasMore, false);

  const combined = dedupeExploreEntries(dedupeExploreEntries(p1.items, p2.items), p3.items);
  assert.equal(combined.length, 45);
  assert.equal(new Set(combined.map((x) => x.route.id)).size, 45);
});

test('filters, match-all tags, units, hideCompleted, and deterministic sort ties apply before pagination', () => {
  const catalog = [
    makeEntry('z-tie', { score: 50, tags: ['curves', 'mountain'], surface: 'paved', distanceKm: 50, distanceFromUserKm: 30, isCompleted: true }),
    makeEntry('a-tie', { score: 50, tags: ['curves', 'mountain', 'scenic'], surface: 'paved', distanceKm: 50, distanceFromUserKm: 30 }),
    makeEntry('b-partial', { score: 100, tags: ['curves'], surface: 'paved', distanceKm: 20, distanceFromUserKm: 10 }),
    makeEntry('c-gravel', { score: 80, tags: ['curves', 'mountain'], surface: 'gravel', distanceKm: 20, distanceFromUserKm: 10, subtitle: 'Red rock wash' }),
    makeEntry('d-far', { score: 90, tags: ['curves', 'mountain'], surface: 'paved', distanceKm: 120, distanceFromUserKm: 200 }),
  ];

  // Match-all tags + surface + popularity + id tie-breaker
  const tagFiltered = paginateExploreMemory(
    catalog,
    { ...baseFilters, tags: ['curves', 'mountain'], surface: 'paved', sortBy: 'popularity' },
    0,
    20,
  );
  assert.deepEqual(tagFiltered.items.map((x) => x.route.id), ['d-far', 'a-tie', 'z-tie']);

  // Hide completed (only when signed in)
  const hidden = paginateExploreMemory(
    catalog,
    { ...baseFilters, tags: ['curves', 'mountain'], surface: 'paved', sortBy: 'popularity', hideCompleted: true, signedIn: true },
    0,
    20,
  );
  assert.deepEqual(hidden.items.map((x) => x.route.id), ['d-far', 'a-tie']);

  const guestNotHidden = paginateExploreMemory(
    catalog,
    { ...baseFilters, tags: ['curves', 'mountain'], surface: 'paved', sortBy: 'popularity', hideCompleted: true, signedIn: false },
    0,
    20,
  );
  assert.deepEqual(guestNotHidden.items.map((x) => x.route.id), ['d-far', 'a-tie', 'z-tie']);

  // Units: 50 mi ≈ 80.467 km excludes 120 km route and 200 km origin distance
  const unitFiltered = paginateExploreMemory(
    catalog,
    { ...baseFilters, maxFromUser: '50', maxRouteLength: '50', distanceUnit: 'mi' },
    0,
    20,
  );
  assert.equal(unitFiltered.items.some((x) => x.route.id === 'd-far'), false);
  assert.equal(toKmLimit('50', 'km'), 50);
  assert.ok(Math.abs((toKmLimit('10', 'mi') ?? 0) - 16.0934) < 0.01);

  // Keyword matches subtitle
  const kw = paginateExploreMemory(catalog, { ...baseFilters, query: 'red rock' }, 0, 20);
  assert.deepEqual(kw.items.map((x) => x.route.id), ['c-gravel']);
});

test('dedupeExploreEntries and createExploreRequestGuard keep pagination resilient', () => {
  const merged = dedupeExploreEntries(
    [makeEntry('r1'), makeEntry('r2')],
    [makeEntry('r2'), makeEntry('r3')],
  );
  assert.deepEqual(merged.map((x) => x.route.id), ['r1', 'r2', 'r3']);

  const guard = createExploreRequestGuard();
  const t1 = guard.next();
  const t2 = guard.next();
  assert.equal(guard.isCurrent(t1), false);
  assert.equal(guard.isCurrent(t2), true);
  guard.invalidate();
  assert.equal(guard.isCurrent(t2), false);
});

test('fetchExplorePage forwards RPC parameters and maps server rows', async () => {
  let capturedName = '';
  let capturedArgs: Record<string, unknown> = {};
  const fakeClient = {
    rpc(name: string, args: Record<string, unknown>) {
      capturedName = name;
      capturedArgs = args;
      return Promise.resolve({
        data: {
          items: [
            {
              id: 'uuid-1',
              stage_number: 7,
              title: 'Yarnell Hill',
              description: 'Climb',
              start_point: { type: 'Point', coordinates: [-112.73, 33.97] },
              end_point: { type: 'Point', coordinates: [-112.71, 34.27] },
              distance: 44.2,
              duration: '00:46:00',
              created_by: 'u1',
              created_at: '2025-01-12T08:00:00Z',
              upvotes: 12,
              downvotes: 2,
              route_tags: [{ tag: 'curves' }],
              details: { surface: 'paved', region: 'Yavapai', roadCache: { polyline: 'should-be-stripped' } },
              distance_from_user_km: 18.5,
              is_completed: true,
              is_bookmarked: true,
              user_vote: 1,
            },
          ],
          total: 42,
          limit: 20,
          offset: 20,
          hasMore: true,
        },
        error: null,
      });
    },
  };

  const page = await fetchExplorePage(fakeClient as never, {
    filters: {
      query: 'yarnell',
      tags: ['curves', 'mountain'],
      surface: 'paved',
      maxFromUser: '100',
      maxRouteLength: '80',
      sortBy: 'popularity',
      hideCompleted: true,
      distanceUnit: 'km',
      signedIn: true,
    },
    origin: { lat: 33.83, lng: -111.95 },
    offset: 20,
    limit: 20,
  });

  assert.equal(capturedName, 'explore_routes_page');
  assert.equal(capturedArgs.p_query, 'yarnell');
  assert.deepEqual(capturedArgs.p_tags, ['curves', 'mountain']);
  assert.equal(capturedArgs.p_surface, 'paved');
  assert.equal(capturedArgs.p_max_from_km, 100);
  assert.equal(capturedArgs.p_max_length_km, 80);
  assert.equal(capturedArgs.p_sort, 'popularity');
  assert.equal(capturedArgs.p_hide_completed, true);
  assert.equal(capturedArgs.p_origin_lat, 33.83);
  assert.equal(capturedArgs.p_origin_lng, -111.95);
  assert.equal(capturedArgs.p_limit, 20);
  assert.equal(capturedArgs.p_offset, 20);

  assert.equal(page.total, 42);
  assert.equal(page.hasMore, true);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].route.stageNumber, '07');
  assert.equal(page.items[0].route.roadCache, undefined);
  assert.equal(page.items[0].stats.score, 10);
  assert.equal(page.items[0].stats.isCompleted, true);
  assert.equal(page.items[0].stats.isBookmarked, true);
  assert.equal(page.items[0].stats.userVote, 1);
  assert.equal(page.items[0].stats.distanceFromUserKm, 18.5);
});

test('loadMinimalState avoids global routes, route_stages, activity, and all-users fetches', async () => {
  const touched: string[] = [];
  const fakeClient = {
    from(table: string) {
      touched.push(table);
      return {
        select() { return this; },
        eq() { return this; },
        maybeSingle() {
          return Promise.resolve({
            data: { id: 'u-1', username: 'maya', created_at: '2025-01-01T00:00:00Z', location: null, theme: 'dark', distance_unit: 'mi' },
            error: null,
          });
        },
      };
    },
    rpc(name: string) {
      touched.push(`rpc:${name}`);
      if (name === 'current_rider_profile') {
        return Promise.resolve({
          data: [{ id: 'u-1', username: 'maya', created_at: '2025-01-01T00:00:00Z', avatar_url: null, location: null, theme: 'dark', distance_unit: 'mi' }],
          error: null,
        });
      }
      return Promise.resolve({ data: [], error: null });
    },
  };

  const guest = await loadMinimalState(fakeClient as never, null);
  assert.equal(touched.length, 0);
  assert.equal(guest.activeUserId, null);
  assert.equal(guest.routes.length, 0);

  const authed = await loadMinimalState(fakeClient as never, { id: 'u-1', created_at: '2025-01-01T00:00:00Z', user_metadata: {} } as never);
  assert.deepEqual(touched, ['rpc:current_rider_profile']);
  assert.equal(authed.activeUserId, 'u-1');
  assert.equal(authed.users.length, 1);
  assert.equal(authed.routes.length, 0);

  // Missing current_rider_profile RPC falls back to owner row on public.users.
  const fallbackTouched: string[] = [];
  const legacyClient = {
    ...fakeClient,
    from(table: string) {
      fallbackTouched.push(table);
      return fakeClient.from(table);
    },
    rpc(name: string) {
      fallbackTouched.push(`rpc:${name}`);
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'Missing function' } });
    },
  };
  const fallback = await loadMinimalState(legacyClient as never, { id: 'u-1', created_at: '2025-01-01T00:00:00Z', user_metadata: {} } as never);
  assert.deepEqual(fallbackTouched, ['rpc:current_rider_profile', 'users']);
  assert.equal(fallback.activeUserId, 'u-1');
  assert.equal(fallback.users.length, 1);
  assert.equal(fallback.routes.length, 0);
});

test('mid-flight filter reset discards stale append, clears loadingMore, and allows retry after error', async () => {
  const guard = createExploreRequestGuard();
  let filterGen = 0;
  let state = {
    items: [makeEntry('r1')],
    nextOffset: 1,
    hasMore: true,
    loading: false,
    loadingMore: false,
    error: null as string | null,
    loadMoreError: null as string | null,
  };

  let resolveStaleAppend!: (val: ExploreRouteEntry[]) => void;
  const staleAppendPromise = new Promise<ExploreRouteEntry[]>((resolve) => {
    resolveStaleAppend = resolve;
  });

  async function runLoad(offset: number, append: boolean, gen: number, fetcher: () => Promise<ExploreRouteEntry[]>) {
    if (gen !== filterGen) return;
    const token = guard.next();
    if (append) {
      state = { ...state, loadingMore: true, loadMoreError: null };
    } else {
      state = { ...state, loading: true, loadingMore: false, error: null, loadMoreError: null };
    }
    try {
      const rows = await fetcher();
      if (!guard.isCurrent(token) || gen !== filterGen) return;
      state = {
        ...state,
        items: append ? dedupeExploreEntries(state.items, rows) : rows,
        nextOffset: offset + rows.length,
        hasMore: true,
      };
    } catch (e) {
      if (!guard.isCurrent(token) || gen !== filterGen) return;
      const msg = e instanceof Error ? e.message : 'Network error';
      state = append ? { ...state, loadMoreError: msg } : { ...state, error: msg, items: [] };
    } finally {
      if (guard.isCurrent(token) && gen === filterGen) {
        state = append ? { ...state, loadingMore: false } : { ...state, loading: false };
      }
    }
  }

  // 1) Start an append under filter generation 0
  const appendTask = runLoad(1, true, filterGen, () => staleAppendPromise);
  assert.equal(state.loadingMore, true);

  // 2) Filter changes mid-flight -> invalidate guard, bump generation, run initial non-append load
  guard.invalidate();
  filterGen += 1;
  const resetLoad = runLoad(0, false, filterGen, async () => [makeEntry('fresh-1')]);
  assert.equal(state.loadingMore, false, 'non-append reset must clear loadingMore immediately');
  await resetLoad;
  assert.equal(state.loading, false);
  assert.equal(state.loadingMore, false);
  assert.deepEqual(state.items.map((x) => x.route.id), ['fresh-1']);

  // 3) Stale append finally resolves -> must be completely ignored
  resolveStaleAppend([makeEntry('stale-2')]);
  await appendTask;
  assert.deepEqual(state.items.map((x) => x.route.id), ['fresh-1']);
  assert.equal(state.loadingMore, false);

  // 4) Next append fails with network error -> error captured, loadingMore cleared, retry succeeds
  await runLoad(1, true, filterGen, async () => { throw new Error('offline'); });
  assert.equal(state.loadMoreError, 'offline');
  assert.equal(state.loadingMore, false);
  assert.deepEqual(state.items.map((x) => x.route.id), ['fresh-1']);

  await runLoad(1, true, filterGen, async () => [makeEntry('fresh-2')]);
  assert.equal(state.loadMoreError, null);
  assert.equal(state.loadingMore, false);
  assert.deepEqual(state.items.map((x) => x.route.id), ['fresh-1', 'fresh-2']);
});

test('isSearchRoute, Account, AppStore, and SearchResults wire scoped loading and infinite scroll', () => {
  assert.equal(isSearchRoute('/search'), true);
  assert.equal(isSearchRoute('/search/'), true);
  assert.equal(isSearchRoute('/'), false);
  assert.equal(isSearchRoute('/routes/123'), false);

  const account = readFileSync('src/components/Account.tsx', 'utf8');
  assert.match(account, /loadMinimalState\(db,\s*user\)/);
  assert.match(account, /scope:\s*'minimal'/);
  assert.doesNotMatch(account, /\bloadState\b/);
  assert.doesNotMatch(account, /\bisSearchRoute\b/);

  const store = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(store, /loadOwnProfile/);
  assert.match(store, /isSearchRoute\(pathnameRef\.current\)/);
  assert.match(store, /manualLocation: s\.manualLocation/);
  assert.doesNotMatch(store, /\bonScopedRoute\b|\bneedsBlockingHydrate\b|\binFlightFullLoadRef\b/);

  const search = readFileSync('src/pages/SearchResults.tsx', 'utf8');
  assert.match(search, /IntersectionObserver/);
  assert.match(search, /Load more routes/);
  assert.match(search, /EXPLORE_DEBOUNCE_MS/);
  assert.match(search, /statsOverride=\{stats\}/);
  assert.match(search, /Retry loading more/);
  assert.match(search, /filterGenerationRef/);
  assert.match(search, /key=\{filterKey\}/);
  assert.match(search, /activeUserId/);
});
