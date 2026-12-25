import test from 'node:test';
import assert from 'node:assert/strict';
import { checkProduction } from '../scripts/check-production.mjs';

const env = { VITE_SUPABASE_URL: 'https://fixture.invalid', VITE_SUPABASE_ANON_KEY: 'sb_publishable_test' };
const privateFields = ['location', 'theme', 'distance_unit'];

const privateColumns = {
  rider_trips: 'private_note',
  trip_shares: 'snapshot',
  passport_checkins: 'photo_url',
};
const privateTables = Object.keys(privateColumns);

function isPrivateProbe(url: URL) {
  return privateTables.some(table => url.pathname === '/rest/v1/' + table) ||
    (url.pathname === '/rest/v1/users' && privateFields.includes(url.searchParams.get('select') ?? ''));
}

function fixture(statusFor?: (url: URL) => number | undefined) {
  const calls: { url: URL; options: RequestInit }[] = [];
  const fetchImpl = async (url: URL, options: RequestInit) => {
    calls.push({ url, options });
    const denied = isPrivateProbe(url);
    return new Response(null, { status: statusFor?.(url) ?? (denied ? 401 : 200) });
  };
  return { calls, fetchImpl };
}

test('preflight checks guest capabilities with bounded HEAD requests and no rider rows', async () => {
  const { calls, fetchImpl } = fixture();
  await checkProduction(env, fetchImpl);
  assert.deepEqual(calls.map(({ url }) => url.pathname.slice('/rest/v1/'.length)), [
    'route_stages', 'routes', 'rpc/explore_routes_in_bounds', 'route_conditions',
    'rpc/get_shared_trip', 'rpc/leaderboard_routes_page', 'rpc/leaderboard_contributors_page',
    'users', 'users', 'users', 'users', ...privateTables,
  ]);
  for (const { url, options } of calls) {
    assert.equal(url.origin, env.VITE_SUPABASE_URL);
    assert.equal(options.method, 'HEAD');
    assert.equal(options.redirect, 'error');
    assert.equal(options.body, undefined);
    assert.deepEqual(options.headers, { apikey: env.VITE_SUPABASE_ANON_KEY });
    const query = url.searchParams;
    if (!url.pathname.includes('/rpc/')) {
      assert.equal(query.get('limit'), '0');
    } else if (url.pathname.endsWith('get_shared_trip')) {
      assert.match(query.get('p_token')!, /^[a-f0-9-]{36}$/);
    } else {
      assert.equal(query.get('p_limit'), '1');
      assert.equal(query.get('p_offset'), '0');
      assert.equal(query.has('limit'), false);
    }
  }
  const bounds = calls[2].url.searchParams;
  assert.equal(bounds.get('p_include_map_pins'), 'false');
  assert.ok(Number(bounds.get('p_south')) < Number(bounds.get('p_north')));
  assert.ok(Number(bounds.get('p_west')) < Number(bounds.get('p_east')));
  assert.deepEqual(calls.filter(({ url }) => url.pathname === '/rest/v1/users').map(({ url }) => url.searchParams.get('select')), [
    'id,username,created_at,avatar_url', ...privateFields,
  ]);
});

test('v7 and partially upgraded backends fail when any required public capability is missing', async () => {
  const baseline = fixture();
  await checkProduction(env, baseline.fetchImpl);
  for (const { url } of baseline.calls.filter(({ url }) => !isPrivateProbe(url))) {
    for (const status of [404, 500]) {
      const { fetchImpl } = fixture(request => request.pathname === url.pathname ? status : undefined);
      await assert.rejects(checkProduction(env, fetchImpl), new RegExp('migrations.*HTTP ' + status));
    }
  }
});

test('each private column must independently return a permissions error', async () => {
  for (const field of privateFields) {
    for (const status of [200, 400, 404, 500]) {
      const { fetchImpl } = fixture(url => url.searchParams.get('select') === field ? status : undefined);
      await assert.rejects(checkProduction(env, fetchImpl), new RegExp(field + ' privacy'));
    }
  }
  const { fetchImpl } = fixture(url => privateFields.includes(url.searchParams.get('select')!) ? 403 : undefined);
  await checkProduction(env, fetchImpl);
});

test('rejects invalid config before network access and redacts credential and network errors', async () => {
  const { calls, fetchImpl } = fixture();
  const jwt = (role: string) => 'header.' + Buffer.from(JSON.stringify({ role })).toString('base64url') + '.signature';
  for (const key of ['', 'sb_secret_fixture', 'header.bad.signature', jwt('service_role')]) {
    await assert.rejects(checkProduction({ ...env, VITE_SUPABASE_ANON_KEY: key }, fetchImpl), /ANON_KEY|public anon/);
  }
  for (const url of ['invalid', 'http://fixture.invalid', 'https://name:pass@fixture.invalid']) {
    await assert.rejects(checkProduction({ ...env, VITE_SUPABASE_URL: url }, fetchImpl), /HTTPS/);
  }
  assert.equal(calls.length, 0);
  const anon = jwt('anon');
  await checkProduction({ ...env, VITE_SUPABASE_ANON_KEY: anon }, fetchImpl);
  assert.deepEqual(calls[0].options.headers, { apikey: anon, Authorization: 'Bearer ' + anon });
  await assert.rejects(checkProduction(env, async () => {
    throw new Error(env.VITE_SUPABASE_ANON_KEY + ' sensitive details');
  }), { message: 'Production check failed for route_stages. Check connectivity and configuration.' });
});

for (const [table, column] of Object.entries(privateColumns)) {
  test(`guest HEAD on ${table}.${column} must deny access independently without requesting private contents`, async () => {
    const path = '/rest/v1/' + table;
    for (const status of [401, 403, 200, 204, 400, 404, 500]) {
      const { calls, fetchImpl } = fixture(url => url.pathname === path && url.searchParams.get('select') === column ? status : undefined);
      if (status === 401 || status === 403) {
        await checkProduction(env, fetchImpl);
      } else {
        await assert.rejects(checkProduction(env, fetchImpl), {
          message: `Check migrations and guest grants for ${table}.${column} privacy. HTTP ${status}`,
        });
      }
      const probes = calls.filter(({ url }) => url.pathname === path);
      assert.equal(probes.length, 1);
      assert.equal(probes[0].options.method, 'HEAD');
      assert.equal(probes[0].url.search, `?select=${column}&limit=0`);
    }
  });
}
