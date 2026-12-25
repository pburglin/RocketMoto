import test from 'node:test';
import assert from 'node:assert/strict';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { readRoute } from '../src/lib/legacy.ts';
import { loadState, saveProfile } from '../src/lib/repository.ts';

test('readRoute picks best illustration for legacy dirt routes and preserves editable difficulty', () => {
  const dirtRow = {
    id: 'legacy-dirt-1',
    title: 'Bradshaw Dirt Trail',
    description: 'Dual-sport forest road climb.',
    created_by: 'u1',
    created_at: '2025-01-01T00:00:00Z',
    start_point: { type: 'Point', coordinates: [-112.5, 34.1] },
    end_point: { type: 'Point', coordinates: [-112.3, 34.2] },
    distance: 30,
    duration: '01:00:00',
    upvotes: 0,
    downvotes: 0,
    route_tags: [{ tag: 'dirt' }],
  };

  const legacy = readRoute(dirtRow, 0, {});
  assert.equal(legacy.surface, 'unknown');
  assert.equal(legacy.difficulty, 'Unknown');
  assert.equal(legacy.region, '');
  assert.equal(legacy.heroImage, '/gravel.webp');

  const edited = readRoute(dirtRow, 0, {
    difficulty: 'Technical',
    surface: 'gravel',
    waypoints: [
      { lat: 34.1, lng: -112.5 },
      { lat: 34.2, lng: -112.3 },
    ],
  });
  assert.equal(edited.difficulty, 'Technical');
  assert.equal(edited.surface, 'gravel');
});

test('loadState defaults Supabase auth metadata toggles, falls back when activity RPC is missing, and saveProfile writes auth metadata', async () => {
  const user = {
    id: 'u1',
    user_metadata: { displayName: 'Test Rider' },
  } as unknown as User;

  let savedMetadata: Record<string, unknown> | null = null;
  let updatedUsersTable: Record<string, unknown> | null = null;

  const mockClient = {
    from(table: string) {
      const chain = {
        select() { return chain; },
        order() { return chain; },
        eq() { return chain; },
        maybeSingle: async () => ({
          data: table === 'users' ? { location: '33.5806, -112.2374', theme: 'dark', distance_unit: 'mi' } : null,
          error: null,
        }),
        range: async () => ({
          data:
            table === 'users'
              ? [{ id: 'u1', username: 'rider1', created_at: '2025-01-01T00:00:00Z' }]
              : [],
          count: table === 'users' ? 1 : 0,
          error: null,
        }),
        update(fields: Record<string, unknown>) {
          updatedUsersTable = fields;
          return {
            eq() {
              return {
                select() {
                  return {
                    single: async () => ({ data: { id: 'u1' }, error: null }),
                  };
                },
              };
            },
          };
        },
      };
      return chain;
    },
    rpc: async (name: string) => {
      if (name === 'current_rider_profile' || name === 'route_activity_timestamps') {
        return { data: null, error: { message: 'Missing RPC', code: 'PGRST202' } };
      }
      return { data: null, error: null };
    },
    auth: {
      updateUser: async ({ data }: { data: Record<string, unknown> }) => {
        savedMetadata = data;
        return { error: null };
      },
    },
  } as unknown as SupabaseClient;

  const state = await loadState(mockClient, user);
  assert.equal(state.activitySupport, false);
  assert.equal(state.users[0].useCurrentLocation, true);
  assert.equal(state.users[0].autoRoadRouting, false);

  await saveProfile(mockClient, 'u1', {
    useCurrentLocation: false,
    autoRoadRouting: true,
  });
  assert.deepEqual(savedMetadata, { useCurrentLocation: false, autoRoadRouting: true });
  assert.equal(updatedUsersTable, null);
});

test('loadState maps aggregate server activity timestamps without private identities', async () => {
  const user = {
    id: 'u1',
    user_metadata: { useCurrentLocation: false, autoRoadRouting: true },
  } as unknown as User;

  const mockClient = {
    from(table: string) {
      const chain = {
        select() { return chain; },
        order() { return chain; },
        eq() { return chain; },
        maybeSingle: async () => ({
          data: table === 'users' ? { location: null, theme: 'light', distance_unit: 'km' } : null,
          error: null,
        }),
        range: async () => ({
          data:
            table === 'users'
              ? [{ id: 'u1', username: 'rider1', created_at: '2025-01-01T00:00:00Z' }]
              : [],
          count: table === 'users' ? 1 : 0,
          error: null,
        }),
      };
      return chain;
    },
    rpc: async (name: string) => {
      if (name === 'current_rider_profile') {
        return {
          data: [
            {
              id: 'u1',
              username: 'rider1',
              created_at: '2025-01-01T00:00:00Z',
              avatar_url: null,
              location: null,
              theme: 'light',
              distance_unit: 'km',
            },
          ],
          error: null,
        };
      }
      if (name === 'route_activity_timestamps') {
        return {
          data: [
            {
              route_id: 'r1',
              last_activity_at: '2025-05-01T10:00:00Z',
              last_activity_kind: 'save',
              has_photos: true,
              user_id: 'should-be-ignored',
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    },
  } as unknown as SupabaseClient;

  const state = await loadState(mockClient, user);
  assert.equal(state.activitySupport, true);
  assert.equal(state.users[0].theme, 'light');
  assert.equal(state.users[0].distanceUnit, 'km');
  assert.equal(state.users[0].useCurrentLocation, false);
  assert.equal(state.users[0].autoRoadRouting, true);
  assert.deepEqual(state.serverActivity?.r1, {
    lastActivityAt: '2025-05-01T10:00:00Z',
    kind: 'save',
    hasPhotos: true,
  });
  assert.equal('user_id' in (state.serverActivity?.r1 ?? {}), false);
});
