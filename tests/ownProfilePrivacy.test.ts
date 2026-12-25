import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { loadOwnProfile, loadState } from '../src/lib/repository.ts';

const OWNER_USER = {
  id: '00000000-0000-4000-8000-000000000101',
  created_at: '2025-01-01T00:00:00Z',
  user_metadata: {
    displayName: 'Owner Rider',
    homeBase: 'Phoenix, AZ',
    bike: 'Tenere 700',
  },
} as unknown as User;

test('loadOwnProfile uses current_rider_profile RPC without querying private users columns', async () => {
  let rpcCalled = '';
  let usersSelectCalled = false;

  const client = {
    rpc(name: string) {
      rpcCalled = name;
      return Promise.resolve({
        data: [
          {
            id: OWNER_USER.id,
            username: 'owner_rider',
            created_at: '2025-01-01T00:00:00Z',
            avatar_url: 'https://example.invalid/avatar.png',
            location: '33.448400, -112.074000',
            theme: 'light',
            distance_unit: 'km',
          },
        ],
        error: null,
      });
    },
    from(table: string) {
      if (table === 'users') {
        usersSelectCalled = true;
      }
      throw new Error(`Unexpected direct query on ${table}`);
    },
  } as unknown as SupabaseClient;

  const profile = await loadOwnProfile(client, OWNER_USER);
  assert.equal(rpcCalled, 'current_rider_profile');
  assert.equal(usersSelectCalled, false);
  assert.equal(profile.id, OWNER_USER.id);
  assert.equal(profile.username, 'owner_rider');
  assert.equal(profile.theme, 'light');
  assert.equal(profile.distanceUnit, 'km');
  assert.deepEqual(profile.homeCoords, { lat: 33.4484, lng: -112.074 });
});

test('loadOwnProfile falls back ONLY when current_rider_profile RPC is missing', async () => {
  let fallbackFields = '';
  const missingClient = {
    rpc() {
      return Promise.resolve({
        data: null,
        error: { code: 'PGRST202', message: 'Could not find the function public.current_rider_profile' },
      });
    },
    from(table: string) {
      assert.equal(table, 'users');
      return {
        select(fields: string) {
          fallbackFields = fields;
          return {
            eq() {
              return {
                maybeSingle() {
                  return Promise.resolve({
                    data: {
                      id: OWNER_USER.id,
                      username: 'legacy_owner',
                      created_at: '2025-01-01T00:00:00Z',
                      location: '32.222600, -110.974700',
                      theme: 'dark',
                      distance_unit: 'mi',
                    },
                    error: null,
                  });
                },
              };
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  const profile = await loadOwnProfile(missingClient, OWNER_USER);
  assert.equal(fallbackFields, 'id,username,created_at,location,theme,distance_unit');
  assert.equal(profile.username, 'legacy_owner');
  assert.equal(profile.distanceUnit, 'mi');

  // Permission denied (42501) must NOT fall back to direct table reads.
  let deniedFallback = false;
  const deniedClient = {
    rpc() {
      return Promise.resolve({
        data: null,
        error: { code: '42501', message: 'permission denied for function current_rider_profile' },
      });
    },
    from() {
      deniedFallback = true;
      throw new Error('Must not fall back on permission denied');
    },
  } as unknown as SupabaseClient;

  await assert.rejects(() => loadOwnProfile(deniedClient, OWNER_USER), /permission denied/);
  assert.equal(deniedFallback, false);

  // Mismatched returned identity must throw.
  const mismatchClient = {
    rpc() {
      return Promise.resolve({
        data: [{ id: '00000000-0000-4000-8000-000000000999', username: 'wrong' }],
        error: null,
      });
    },
    from() {
      throw new Error('Unexpected table call');
    },
  } as unknown as SupabaseClient;

  await assert.rejects(() => loadOwnProfile(mismatchClient, OWNER_USER), /identity mismatch/i);
});

test('loadState reads public users columns only and owner private fields via current_rider_profile RPC', async () => {
  const userSelectFields: string[] = [];
  let rpcCount = 0;

  const makeEmptyQuery = () => {
    const chain = {
      eq() { return chain; },
      order() { return chain; },
      range() { return Promise.resolve({ data: [], count: 0, error: null }); },
    };
    return chain;
  };

  const client = {
    rpc(name: string) {
      if (name === 'current_rider_profile') {
        rpcCount += 1;
        return Promise.resolve({
          data: [
            {
              id: OWNER_USER.id,
              username: 'owner_rider',
              created_at: '2025-01-01T00:00:00Z',
              location: '33.448400, -112.074000',
              theme: 'light',
              distance_unit: 'km',
            },
          ],
          error: null,
        });
      }
      if (name === 'route_activity_timestamps') {
        return Promise.resolve({ data: [], error: null });
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    from(table: string) {
      return {
        select(fields: string) {
          if (table === 'users') {
            userSelectFields.push(fields);
            return {
              order() {
                return {
                  range() {
                    return Promise.resolve({
                      data: [
                        { id: OWNER_USER.id, username: 'owner_rider', created_at: '2025-01-01T00:00:00Z' },
                        { id: '00000000-0000-4000-8000-000000000102', username: 'other_rider', created_at: '2025-01-02T00:00:00Z' },
                      ],
                      count: 2,
                      error: null,
                    });
                  },
                };
              },
              eq() {
                throw new Error('Must not query private users row directly when RPC exists');
              },
            };
          }
          return makeEmptyQuery();
        },
      };
    },
  } as unknown as SupabaseClient;

  const state = await loadState(client, OWNER_USER);
  assert.equal(rpcCount, 1);
  assert.deepEqual(userSelectFields, ['id,username,created_at']);

  const owner = state.users.find((u) => u.id === OWNER_USER.id);
  const other = state.users.find((u) => u.id === '00000000-0000-4000-8000-000000000102');
  assert.equal(owner?.theme, 'light');
  assert.equal(owner?.distanceUnit, 'km');
  assert.deepEqual(owner?.homeCoords, { lat: 33.4484, lng: -112.074 });
  assert.equal(other?.homeCoords, null);
  assert.equal(other?.homeBase, '');
  assert.equal(other?.theme, 'dark');
  assert.equal(other?.distanceUnit, 'mi');
});

test('migration, rollback, and disposable SQL uphold RM-106 privacy invariants', () => {
  const migration = readFileSync('supabase/migrations/20261224000600_own_profile.sql', 'utf8');
  const rollback = readFileSync('supabase/rollbacks/20261224000600_own_profile.rollback.sql', 'utf8');
  const testSql = readFileSync('scripts/test-own-profile.sql', 'utf8');

  // SECURITY DEFINER, empty search_path, no args, no dynamic SQL, auth.uid() check.
  assert.match(migration, /function\s+public\.current_rider_profile\s*\(\s*\)/i);
  assert.match(migration, /security\s+definer/i);
  assert.match(migration, /set\s+search_path\s*=\s*''/i);
  assert.match(migration, /auth\.uid\(\)/i);
  assert.doesNotMatch(migration, /\bexecute\s+'/i);

  // Revoke public/anon execute and grant only to authenticated.
  assert.match(migration, /revoke\s+all\s+on\s+function\s+public\.current_rider_profile\(\)\s+from\s+public,\s*anon/i);
  assert.match(migration, /grant\s+execute\s+on\s+function\s+public\.current_rider_profile\(\)\s+to\s+authenticated/i);

  // Column-level SELECT only; service_role untouched.
  assert.match(migration, /revoke\s+select\s+on\s+table\s+public\.users\s+from\s+public,\s*anon,\s*authenticated/i);
  assert.match(migration, /revoke\s+select\s*\(\s*location,\s*theme,\s*distance_unit\s*\)\s+on\s+table\s+public\.users\s+from\s+public,\s*anon,\s*authenticated/i);
  assert.match(migration, /grant\s+select\s*\(\s*id,\s*username,\s*created_at,\s*avatar_url\s*\)\s+on\s+table\s+public\.users\s+to\s+anon,\s*authenticated/i);
  assert.doesNotMatch(migration, /revoke\s+[^;]*\bservice_role\b/i);

  // Legacy get_top_authors(integer) is conditionally replaced without location or network access.
  assert.match(migration, /to_regprocedure\s*\(\s*'public\.get_top_authors\(integer\)'\s*\)\s+is\s+not\s+null/i);
  const topAuthorsMatch = migration.match(/create\s+or\s+replace\s+function\s+public\.get_top_authors\s*\(\s*limit_count\s+integer\s*\)[\s\S]*?\$fn\$([\s\S]*?)\$fn\$/i);
  assert.ok(topAuthorsMatch, 'Expected conditional replacement for public.get_top_authors(limit_count integer)');
  const topAuthorsDef = topAuthorsMatch[0];
  const topAuthorsBody = topAuthorsMatch[1];
  assert.match(topAuthorsDef, /returns\s+table\s*\(\s*id\s+uuid,\s*username\s+text,\s*avatar_url\s+text,\s*location\s+text,\s*routes_count\s+bigint,\s*created_at\s+timestamptz\s*\)/i);
  assert.match(topAuthorsDef, /language\s+sql/i);
  assert.match(topAuthorsDef, /\bstable\b/i);
  assert.match(topAuthorsDef, /security\s+definer/i);
  assert.match(topAuthorsDef, /set\s+search_path\s*=\s*''/i);
  assert.match(topAuthorsBody, /null::text\s+as\s+location/i);
  assert.match(topAuthorsBody, /from\s+public\.users\b/i);
  assert.match(topAuthorsBody, /left\s+join\s+public\.routes\b/i);
  assert.doesNotMatch(topAuthorsBody, /\b[a-z_][a-z0-9_]*\.location\b/i);
  assert.doesNotMatch(topAuthorsBody, /get_city_country_from_location|http_get|nominatim/i);

  // Rollback is guarded and preserves privacy restrictions.
  assert.match(rollback, /rocketmoto\.allow_own_profile_rollback/i);
  assert.match(rollback, /revoke\s+select\s+on\s+table\s+public\.users\s+from\s+public,\s*anon,\s*authenticated/i);
  assert.match(rollback, /grant\s+select\s*\(\s*id,\s*username,\s*created_at,\s*avatar_url\s*\)\s+on\s+table\s+public\.users\s+to\s+anon,\s*authenticated/i);
  assert.doesNotMatch(rollback, /grant\s+select\s+on\s+table\s+public\.users/i);

  // Disposable SQL test covers guest, owner, and unrelated rider and rolls back.
  assert.match(testSql, /set\s+local\s+role\s+anon/i);
  assert.match(testSql, /set\s+local\s+role\s+authenticated/i);
  assert.match(testSql, /rollback;\s*$/i);
});
