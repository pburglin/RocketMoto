import test from 'node:test';
import assert from 'node:assert/strict';

test('production preflight checks public schema only and rejects missing migration', async t => {
  const url = 'https://fixture.invalid';
  const env = process.env;
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; process.env = env; });
  process.env = { ...env, VITE_SUPABASE_URL: url, VITE_SUPABASE_ANON_KEY: 'sb_publishable_test' };
  const paths: string[] = [];
  globalThis.fetch = async (input, options) => {
    const u = new URL(String(input));
    assert.equal(u.origin, url);
    assert.equal(u.searchParams.get('limit'), '0');
    assert.equal(options?.method, 'HEAD');
    paths.push(u.pathname);
    return new Response(null);
  };
  await import('../scripts/check-production.mjs?ok');
  assert.deepEqual(paths, ['/rest/v1/route_stages','/rest/v1/routes']);
  globalThis.fetch = async () => new Response(null, {status:404});
  await assert.rejects(import('../scripts/check-production.mjs?missing'), /migration/);
  delete process.env.VITE_SUPABASE_ANON_KEY;
  await assert.rejects(import('../scripts/check-production.mjs?unset'), /ANON_KEY/);
});
