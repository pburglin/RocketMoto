import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { RouteItem } from '../src/types.ts';
import { HOME_ACTIVITY_CHUNK_SIZE } from '../src/lib/homeScope.ts';
import { buildRouteActivityMap, selectHomeRoutes } from '../src/lib/nearby.ts';
import { loadScopedRouteActivity } from '../src/lib/repository.ts';

function makeRoute(id: string, createdAt: string): RouteItem {
  return {
    id,
    stageNumber: '01',
    title: `Route ${id}`,
    shortTitle: id,
    subtitle: '',
    region: 'AZ',
    description: '',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 0,
    peakElevationFt: 0,
    distanceKm: 20,
    durationMinutes: 30,
    waypoints: [],
    startPoint: { lat: 33.5, lng: -112.1 },
    endPoint: { lat: 33.6, lng: -112.2 },
    heroImage: '/paved.webp',
    heroObjectPosition: 'center',
    tags: [],
    createdBy: 'u1',
    createdAt,
    baseUpvotes: 0,
    baseDownvotes: 0,
  };
}

test('loadScopedRouteActivity uses filtered route_activity_timestamps RPC, preserves hasPhotos and all activity kinds, enforces allowlist, and strips extra fields', async () => {
  const rpcCalls: Array<{ name: string; args: unknown[] }> = [];
  const inCalls: Array<{ column: string; values: readonly string[] }> = [];
  const limitCalls: number[] = [];
  let fromCalled = false;

  const mockClient = {
    rpc(name: string, ...args: unknown[]) {
      rpcCalls.push({ name, args });
      return {
        in(column: string, values: readonly string[]) {
          inCalls.push({ column, values });
          return {
            async limit(count: number) {
              limitCalls.push(count);
              return {
                data: [
                  {
                    route_id: 'r-save',
                    last_activity_at: '2026-12-20T12:00:00Z',
                    last_activity_kind: 'save',
                    has_photos: true,
                    user_id: 'secret-user',
                    voter_ids: ['v1', 'v2'],
                  },
                  {
                    route_id: 'r-vote',
                    last_activity_at: '2026-12-19T12:00:00Z',
                    last_activity_kind: 'vote',
                    has_photos: false,
                    voter_id: 'secret-voter',
                  },
                  {
                    route_id: 'r-photo',
                    last_activity_at: '2026-12-18T12:00:00Z',
                    last_activity_kind: 'photo',
                    has_photos: true,
                  },
                  {
                    route_id: 'r-ride',
                    last_activity_at: '2026-12-17T12:00:00Z',
                    last_activity_kind: 'completed',
                    has_photos: false,
                  },
                  {
                    route_id: 'r-comment',
                    last_activity_at: '2026-12-16T12:00:00Z',
                    last_activity_kind: 'comment',
                    content: 'should-not-leak',
                  },
                  {
                    route_id: 'r-outside-allowlist',
                    last_activity_at: '2026-12-24T12:00:00Z',
                    last_activity_kind: 'save',
                    has_photos: true,
                  },
                ],
                error: null,
              };
            },
          };
        },
      };
    },
    from() {
      fromCalled = true;
      throw new Error('should not query fallback tables when RPC succeeds');
    },
  } as unknown as SupabaseClient;

  const result = await loadScopedRouteActivity(mockClient, [
    'r-save',
    'r-vote',
    'r-photo',
    'r-ride',
    'r-comment',
    'r-save',
    '',
    '   ',
  ]);

  assert.equal(fromCalled, false);
  assert.deepEqual(rpcCalls, [{ name: 'route_activity_timestamps', args: [] }]);
  assert.deepEqual(inCalls, [
    {
      column: 'route_id',
      values: ['r-save', 'r-vote', 'r-photo', 'r-ride', 'r-comment'],
    },
  ]);
  assert.deepEqual(limitCalls, [5]);

  assert.equal('r-outside-allowlist' in result, false);
  assert.deepEqual(result, {
    'r-save': {
      lastActivityAt: '2026-12-20T12:00:00Z',
      kind: 'save',
      hasPhotos: true,
    },
    'r-vote': {
      lastActivityAt: '2026-12-19T12:00:00Z',
      kind: 'vote',
      hasPhotos: false,
    },
    'r-photo': {
      lastActivityAt: '2026-12-18T12:00:00Z',
      kind: 'photo',
      hasPhotos: true,
    },
    'r-ride': {
      lastActivityAt: '2026-12-17T12:00:00Z',
      kind: 'completed',
      hasPhotos: false,
    },
    'r-comment': {
      lastActivityAt: '2026-12-16T12:00:00Z',
      kind: 'comment',
      hasPhotos: undefined,
    },
  });

  // Verify recency and hasPhotos survive buildRouteActivityMap and selectHomeRoutes.
  const routes = [
    makeRoute('r-comment', '2026-01-01T00:00:00Z'),
    makeRoute('r-ride', '2026-01-01T00:00:00Z'),
    makeRoute('r-photo', '2026-01-01T00:00:00Z'),
    makeRoute('r-vote', '2026-01-01T00:00:00Z'),
    makeRoute('r-save', '2026-01-01T00:00:00Z'),
  ];
  const activityMap = buildRouteActivityMap({
    routes,
    comments: [],
    completions: [],
    photos: [],
    ratings: [],
    serverActivity: result,
  });
  assert.equal(activityMap['r-save']?.hasPhotos, true);
  assert.equal(activityMap['r-vote']?.hasPhotos, false);
  const selected = selectHomeRoutes(routes, { lat: 33.5, lng: -112.1 }, activityMap);
  assert.deepEqual(
    selected.board.map((r) => r.id),
    ['r-save', 'r-vote', 'r-photo', 'r-ride', 'r-comment'],
  );
});

test('loadScopedRouteActivity matches loadServerActivity row mapping and caps IDs at HOME_ACTIVITY_CHUNK_SIZE', async () => {
  const inputIds = Array.from({ length: HOME_ACTIVITY_CHUNK_SIZE + 10 }, (_, i) => `r-${i}`);
  let receivedValues: readonly string[] = [];
  let receivedLimit = -1;

  const mockClient = {
    rpc() {
      return {
        in(_column: string, values: readonly string[]) {
          receivedValues = values;
          return {
            async limit(count: number) {
              receivedLimit = count;
              return {
                data: [
                  {
                    route_id: 'r-0',
                    last_activity_at: '2026-12-21T00:00:00Z',
                    last_activity_kind: 'not-a-kind',
                    has_photos: 'yes',
                  },
                  {
                    route_id: 'r-1',
                    last_activity_at: 12345,
                    last_activity_kind: 'updated',
                    has_photos: true,
                  },
                  {
                    route_id: 99,
                    last_activity_at: '2026-12-21T00:00:00Z',
                    last_activity_kind: 'save',
                  },
                  {
                    route_id: `r-${HOME_ACTIVITY_CHUNK_SIZE}`,
                    last_activity_at: '2026-12-22T00:00:00Z',
                    last_activity_kind: 'save',
                    has_photos: true,
                  },
                ],
                error: null,
              };
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  const result = await loadScopedRouteActivity(mockClient, inputIds);
  assert.equal(receivedValues.length, HOME_ACTIVITY_CHUNK_SIZE);
  assert.equal(receivedLimit, HOME_ACTIVITY_CHUNK_SIZE);
  assert.deepEqual(result, {
    'r-0': {
      lastActivityAt: '2026-12-21T00:00:00Z',
      kind: undefined,
      hasPhotos: undefined,
    },
    'r-1': {
      lastActivityAt: null,
      kind: 'updated',
      hasPhotos: true,
    },
  });
});

test('loadScopedRouteActivity skips network calls for empty input or aborted signal', async () => {
  let called = false;
  const mockClient = {
    rpc() {
      called = true;
      return {};
    },
    from() {
      called = true;
      return {};
    },
  } as unknown as SupabaseClient;

  assert.deepEqual(await loadScopedRouteActivity(mockClient, ['', '  ']), {});
  assert.equal(called, false);

  const preAborted = new AbortController();
  preAborted.abort();
  assert.deepEqual(await loadScopedRouteActivity(mockClient, ['r-1'], { signal: preAborted.signal }), {});
  assert.equal(called, false);

  const midAbort = new AbortController();
  const midAbortClient = {
    rpc() {
      return {
        in() {
          return {
            async limit() {
              midAbort.abort();
              return {
                data: [{ route_id: 'r-1', last_activity_at: '2026-12-20T00:00:00Z', last_activity_kind: 'save', has_photos: true }],
                error: null,
              };
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(midAbortClient, ['r-1'], { signal: midAbort.signal }), {});
});

test('loadScopedRouteActivity falls back to scoped table selects only when RPC is missing', async () => {
  const missingErrors = [
    { message: 'Missing RPC', code: 'PGRST202' },
    { message: 'function does not exist', code: '42883' },
    { message: 'relation missing', code: '42P01' },
    { message: 'schema cache missing', code: 'PGRST205' },
    { message: 'Could not find the function public.route_activity_timestamps in the schema cache' },
  ];

  for (const rpcError of missingErrors) {
    const queries: Array<{ table: string; fields: string; column: string; ids: readonly string[]; orderCol: string; ascending: boolean; limit: number }> = [];

    const mockClient = {
      rpc() {
        return {
          in() {
            return {
              async limit() {
                return { data: null, error: rpcError };
              },
            };
          },
        };
      },
      from(table: string) {
        let fields = '';
        let column = '';
        let ids: readonly string[] = [];
        let orderCol = '';
        let ascending = true;
        return {
          select(sel: string) {
            fields = sel;
            return this;
          },
          in(col: string, vals: readonly string[]) {
            column = col;
            ids = vals;
            return this;
          },
          order(col: string, opts: { ascending: boolean }) {
            orderCol = col;
            ascending = opts.ascending;
            return this;
          },
          async limit(count: number) {
            queries.push({ table, fields, column, ids, orderCol, ascending, limit: count });
            if (table === 'route_comments') {
              return {
                data: [{ route_id: 'r-1', created_at: '2026-12-10T00:00:00Z' }],
                error: null,
              };
            }
            return {
              data: [
                { route_id: 'r-1', completed_at: '2026-12-12T00:00:00Z' },
                { route_id: 'r-2', completed_at: '2026-12-11T00:00:00Z' },
              ],
              error: null,
            };
          },
        };
      },
    } as unknown as SupabaseClient;

    const result = await loadScopedRouteActivity(mockClient, ['r-1', 'r-2'], { maxRows: 25 });
    assert.deepEqual(result, {
      'r-1': { lastActivityAt: '2026-12-12T00:00:00Z', kind: 'completed' },
      'r-2': { lastActivityAt: '2026-12-11T00:00:00Z', kind: 'completed' },
    });
    assert.deepEqual(queries, [
      { table: 'route_comments', fields: 'route_id,created_at', column: 'route_id', ids: ['r-1', 'r-2'], orderCol: 'created_at', ascending: false, limit: 25 },
      { table: 'completed_routes', fields: 'route_id,completed_at', column: 'route_id', ids: ['r-1', 'r-2'], orderCol: 'completed_at', ascending: false, limit: 25 },
    ]);
  }
});

test('loadScopedRouteActivity returns empty object without fallback on non-missing RPC errors or empty/non-array data', async () => {
  let fromCalled = false;
  const from = () => {
    fromCalled = true;
    throw new Error('must not fall back');
  };

  const errorClient = {
    rpc() {
      return {
        in() {
          return {
            async limit() {
              return { data: null, error: { message: 'statement timeout', code: '57014' } };
            },
          };
        },
      };
    },
    from,
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(errorClient, ['r-1']), {});
  assert.equal(fromCalled, false);

  const emptyClient = {
    rpc() {
      return {
        in() {
          return {
            async limit() {
              return { data: [], error: null };
            },
          };
        },
      };
    },
    from,
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(emptyClient, ['r-1']), {});
  assert.equal(fromCalled, false);

  const nonArrayClient = {
    rpc() {
      return {
        in() {
          return {
            async limit() {
              return { data: { unexpected: true }, error: null };
            },
          };
        },
      };
    },
    from,
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(nonArrayClient, ['r-1']), {});
  assert.equal(fromCalled, false);

  const throwClient = {
    rpc() {
      return {
        in() {
          return {
            async limit() {
              throw new Error('network down');
            },
          };
        },
      };
    },
    from,
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(throwClient, ['r-1']), {});
  assert.equal(fromCalled, false);
});

test('loadScopedRouteActivity never awaits an unfilterable RPC builder and falls back to scoped selects', async () => {
  const makeFallbackFrom = (tables: string[]) => (table: string) => {
    tables.push(table);
    return {
      select() { return this; },
      in() { return this; },
      order() { return this; },
      async limit() {
        return {
          data: table === 'route_comments' ? [{ route_id: 'r-1', created_at: '2026-12-15T00:00:00Z' }] : [],
          error: null,
        };
      },
    };
  };

  const tablesNoIn: string[] = [];
  const noInClient = {
    rpc() {
      return {
        then() {
          assert.fail('must not await unfiltered RPC without .in()');
        },
      };
    },
    from: makeFallbackFrom(tablesNoIn),
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(noInClient, ['r-1']), {
    'r-1': { lastActivityAt: '2026-12-15T00:00:00Z', kind: 'comment' },
  });
  assert.deepEqual(tablesNoIn, ['route_comments', 'completed_routes']);

  const tablesNoLimit: string[] = [];
  const noLimitClient = {
    rpc() {
      return {
        in() {
          return {
            then() {
              assert.fail('must not await RPC without .limit()');
            },
          };
        },
      };
    },
    from: makeFallbackFrom(tablesNoLimit),
  } as unknown as SupabaseClient;
  assert.deepEqual(await loadScopedRouteActivity(noLimitClient, ['r-1']), {
    'r-1': { lastActivityAt: '2026-12-15T00:00:00Z', kind: 'comment' },
  });
  assert.deepEqual(tablesNoLimit, ['route_comments', 'completed_routes']);
});
