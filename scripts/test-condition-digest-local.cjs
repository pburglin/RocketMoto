// RM-108/204. Isolated Chrome acceptance for current conditions moderation lifecycle
// and opt-in Saved ride updates digest (dedupe, mark read, mute/reload/unmute, #conditions,
// and no stale entries after resolution/expiry).
// Run with Chrome installed, Playwright on NODE_PATH, local GoTrue/PostgREST on
// 127.0.0.1:54321, and prebuilt /tmp/rm39-local (10,002 synthetic Tucson routes).
// Usage: LOCAL_ANON_KEY=... LOCAL_SERVICE_ROLE_KEY=... node scripts/test-condition-digest-local.cjs
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { existsSync } = require('node:fs');
const { chromium } = require('playwright');

const LOCAL_SUPABASE_URL = 'http://127.0.0.1:54321';
const PREVIEW_OUT_DIR = '/tmp/rm39-local';
const TUCSON_COORDS = { lat: 32.2226, lng: -110.9747 };
const HOME_RADIUS_KM = 100;
const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII=';
let phase = 'local configuration';

function assertLoopbackLocalUrl() {
  const parsed = new URL(LOCAL_SUPABASE_URL);
  if (parsed.hostname !== '127.0.0.1' || parsed.protocol !== 'http:') {
    throw new Error('Refusing non-loopback Supabase URL.');
  }
}

function assertNoExtraArgs(argv) {
  if (argv.length > 0) {
    throw new Error('This script accepts no CLI arguments; endpoints are fixed to loopback.');
  }
}

function decodeJwtRole(token) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload && typeof payload.role === 'string' ? payload.role : null;
  } catch {
    return null;
  }
}

function readLocalAnonKey() {
  const key = process.env.LOCAL_ANON_KEY?.trim() ?? '';
  if (!key) throw new Error('Missing LOCAL_ANON_KEY environment variable.');
  if (key.startsWith('sb_secret_') || decodeJwtRole(key) === 'service_role') {
    throw new Error('Refusing to use a service_role/secret key as LOCAL_ANON_KEY.');
  }
  return key;
}

function readLocalServiceRoleKey() {
  const key = process.env.LOCAL_SERVICE_ROLE_KEY?.trim() ?? '';
  if (!key) throw new Error('Missing LOCAL_SERVICE_ROLE_KEY environment variable.');
  const role = decodeJwtRole(key);
  if (role === 'anon' || key.startsWith('sb_publishable_')) {
    throw new Error('LOCAL_SERVICE_ROLE_KEY must not be an anon/publishable key.');
  }
  return key;
}

function randomPassword() {
  return `Rm!${randomBytes(24).toString('base64url')}`;
}

function tucsonBounds(center, radiusKm) {
  const latDelta = radiusKm / 111.0;
  const lngDelta = radiusKm / (111.0 * Math.cos((center.lat * Math.PI) / 180));
  return {
    south: Number((center.lat - latDelta).toFixed(4)),
    north: Number((center.lat + latDelta).toFixed(4)),
    west: Number((center.lng - lngDelta).toFixed(4)),
    east: Number((center.lng + lngDelta).toFixed(4)),
  };
}

function makeClient(createClient, key) {
  return createClient(LOCAL_SUPABASE_URL, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { fetch: (url, options) => {
      assert.equal(new URL(url).origin, LOCAL_SUPABASE_URL);
      return fetch(url, { ...options, redirect: 'error' });
    } },
  });
}

async function createSyntheticRider(createClient, anonKey, label, nonce) {
  const client = makeClient(createClient, anonKey);
  const email = `${label}-${nonce}@example.test`;
  const password = randomPassword();
  const username = `synth_${label.replaceAll('-', '_')}_${nonce}`;
  const { data, error } = await client.auth.signUp({ email, password });
  assert.ifError(error);
  assert.ok(data.user?.id, `${label}: auth.signUp did not return a user id`);
  assert.ok(data.session, `${label}: auth.signUp did not return a session`);

  assert.equal(data.session.user.id, data.user.id);
  assert.equal(data.user.email, email);
  const { error: insertError } = await client.from('users').insert({
    id: data.user.id,
    username,
    location: `${TUCSON_COORDS.lat.toFixed(6)}, ${TUCSON_COORDS.lng.toFixed(6)}`,
    theme: 'dark',
    distance_unit: 'mi',
  });
  if (insertError) {
    if (insertError.code !== '23505') throw insertError;
    const { data: updated, error: updateError } = await client
      .from('users')
      .update({
        username,
        location: `${TUCSON_COORDS.lat.toFixed(6)}, ${TUCSON_COORDS.lng.toFixed(6)}`,
        distance_unit: 'mi',
      })
      .eq('id', data.user.id)
      .select('id');
    assert.ifError(updateError);
    assert.equal(updated?.length, 1, `${label}: failed to update own synthetic profile`);
  }
  return { id: data.user.id, email, password, username, client };
}

async function selectFavoriteTucsonRoute(client) {
  const bounds = tucsonBounds(TUCSON_COORDS, HOME_RADIUS_KM);
  const { data, error } = await client.rpc('explore_routes_in_bounds', {
    p_query: 'Tucson',
    p_tags: null,
    p_surface: null,
    p_max_from_km: HOME_RADIUS_KM,
    p_max_length_km: null,
    p_sort: 'distance',
    p_hide_completed: false,
    p_origin_lat: TUCSON_COORDS.lat,
    p_origin_lng: TUCSON_COORDS.lng,
    p_south: bounds.south,
    p_west: bounds.west,
    p_north: bounds.north,
    p_east: bounds.east,
    p_limit: 50,
    p_offset: 0,
    p_include_map_pins: false,
    p_max_pins: 1,
  });
  assert.ifError(error);
  const items = Array.isArray(data?.items) ? data.items : [];
  assert.ok((data?.total ?? 0) >= 10000, 'Expected synthetic Tucson fixture total >= 10000');
  // Reviewer RLS includes pending and rejected records. Skip every previously used route.
  for (const row of items) {
    const [lng, lat] = row.start_point?.coordinates ?? [];
    if (!row.id || !Number.isFinite(lat) || !Number.isFinite(lng)) continue;
    const prior = await result(client.from('route_conditions').select('id').eq('route_id', row.id).limit(1));
    if (!prior.length) return { id: row.id, lat, lng };
  }
  throw new Error('No unused Tucson fixture');
}

async function createIsolatedContext(browser, width, origin) {
  const context = await browser.newContext({
    viewport: { width, height: 844 },
    serviceWorkers: 'block',
  });
  context.setDefaultTimeout(12000);
  const blocked = [];
  await context.route('**/*', (route) => {
    const reqUrl = new URL(route.request().url());
    if (
      reqUrl.origin === origin ||
      reqUrl.origin === LOCAL_SUPABASE_URL ||
      reqUrl.protocol === 'data:'
    ) {
      return route.continue();
    }
    blocked.push(reqUrl.origin);
    return route.abort();
  });
  return { context, blocked };
}

async function signInViaProfile(page, origin, rider) {
  await page.goto(`${origin}/profile`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Email').fill(rider.email);
  await page.getByLabel('Password').fill(rider.password);
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Account', exact: true })
    .filter({ hasText: rider.username }).waitFor();
}

async function result(query) {
  const { data, error } = await query;
  if (error) throw new Error('Local database operation failed');
  return data;
}

async function runViewport(browser, origin, width, reviewer, guest, rider) {
  phase = width + ' fixture';
  const route = await selectFavoriteTucsonRoute(reviewer.client);
  const { context, blocked } = await createIsolatedContext(browser, width, origin);
  const ids = [];
  const summary = 'Cleared branch ' + randomBytes(6).toString('hex');
  const moderate = (id, decision) => result(reviewer.client.rpc('moderate_route_condition', {
    p_id: id, p_decision: decision, p_note: 'Synthetic moderator note',
  }));
  const publicReport = id => result(guest.from('route_conditions')
    .select('id,status,photo_urls,supersedes_id').eq('id', id).maybeSingle());

  async function report(author, previous) {
    phase = width + (previous ? ' correction' : ' obstacle');
    const row = await result(author.client.from('route_conditions').insert({
      route_id: route.id, lat: route.lat, lng: route.lng, created_by: author.id,
      category: previous ? 'clear' : 'obstacle', severity: previous ? 'clear' : 'hazard',
      summary: previous ? summary : 'Downed branch', details: 'Synthetic observation details',
      source_type: 'community_observation', status: 'active', photo_urls: previous ? [] : [PHOTO],
      reported_at: new Date(Date.now() - (previous ? 5000 : 60000)).toISOString(),
      expires_at: new Date(Date.now() + 86400000).toISOString(), supersedes_id: previous,
    }).select('id,status').single());
    ids.push(row.id);
    assert.equal(row.status, 'pending_review');
    assert.equal(await publicReport(row.id), null);
    const privateRead = await guest.from('route_conditions').select('moderation_note').eq('id', row.id);
    assert.equal(privateRead.error?.code, '42501');
    await moderate(row.id, 'approve');
    const visible = await publicReport(row.id);
    assert.equal(visible.status, 'active');
    assert.equal(visible.supersedes_id, previous);
    if (!previous) assert.equal(visible.photo_urls[0], PHOTO);
    return row.id;
  }

  try {
    const author = await rider('author' + width);
    const subscriber = await rider('rider' + width);
    const original = await report(author, null);
    const correction = await report(author, original);
    phase = width + ' sign in and favorite';
    const page = await context.newPage();
    let errors = 0;
    page.on('pageerror', () => errors++);
    await signInViaProfile(page, origin, subscriber);
    const path = '/routes/' + route.id;
    await page.goto(origin + path, { waitUntil: 'domcontentloaded' });
    const actions = page.locator('.rm-actions-sticky');
    await actions.getByRole('button', { name: 'Save', exact: true }).click();
    await actions.getByRole('button', { name: 'Saved', exact: true }).waitFor();
    await page.waitForLoadState('networkidle');
    const favorites = await result(subscriber.client.from('route_bookmarks').select('route_id').eq('user_id', subscriber.id));
    assert.deepEqual(favorites, [{ route_id: route.id }]);

    phase = width + ' opt-in and deduplication';
    await page.goto(origin + '/profile', { waitUntil: 'networkidle' });
    const digest = page.locator('#ride-updates');
    const optIn = digest.getByRole('checkbox');
    assert.equal(await optIn.isChecked(), false);
    await optIn.click();
    await digest.locator('input:checked').waitFor();
    const events = digest.locator('.digest-item').filter({ has: page.locator('a[href="' + path + '#conditions"]') });
    await events.first().waitFor();
    assert.equal(await events.count(), 1);
    assert.match(await events.innerText(), /Clear \/ open report/);
    assert.doesNotMatch(await digest.innerText(), /Synthetic moderator note|Synthetic observation details|Downed branch/);
    phase = width + ' mark read and mute';
    await events.getByRole('button', { name: 'Mark read', exact: true }).click();
    await events.getByText(/· Read$/).waitFor();
    await events.getByRole('button', { name: /Mute updates for/ }).click();
    const unmute = digest.getByRole('button', { name: /^Unmute / });
    await unmute.waitFor();
    await page.waitForLoadState('networkidle');
    await events.waitFor({ state: 'hidden' });
    await page.reload({ waitUntil: 'networkidle' });
    await unmute.waitFor();
    assert.equal(await events.count(), 0);
    await unmute.click();
    await events.getByText(/· Read$/).waitFor();
    assert.equal(await events.count(), 1);

    phase = width + ' conditions link';
    await events.getByRole('link', { name: 'Open section' }).click();
    await page.waitForURL(origin + path + '#conditions');
    await page.locator('#conditions').getByText(summary, { exact: true }).waitFor();
    phase = width + ' stale event check';
    if (width === 390) await result(author.client.rpc('resolve_route_condition', { p_id: correction }));
    else await moderate(correction, 'expire');
    assert.equal((await publicReport(correction)).status, width === 390 ? 'resolved' : 'expired');
    assert.equal((await publicReport(original)).status, 'active');
    const response = page.waitForResponse(res => res.url().startsWith(LOCAL_SUPABASE_URL + '/rest/v1/route_conditions?') &&
      res.request().method() === 'GET' && res.ok() && new URL(res.url()).searchParams.get('supersedes_id')?.includes(original));
    await Promise.all([response, page.goto(origin + '/profile', { waitUntil: 'networkidle' })]);
    await digest.getByText(/No new approved condition reports/).waitFor();
    assert.equal(await optIn.isChecked(), true);
    assert.equal(await unmute.count(), 0);
    assert.equal(await events.count(), 0);
    assert.equal(await digest.getByRole('alert').count(), 0);
    assert.equal(errors, 0);
    console.log('PASS', width, 'px', width === 390 ? 'resolved' : 'expired', 'external requests blocked', blocked.length);
  } finally {
    const cleaned = await Promise.allSettled(ids.map(id => moderate(id, 'expire')));
    await context.close();
    assert.ok(cleaned.every(res => res.status === 'fulfilled'), 'Test row expiry failed');
  }
}

(async () => {
  assertNoExtraArgs(process.argv.slice(2));
  assertLoopbackLocalUrl();
  const anonKey = readLocalAnonKey();
  const serviceKey = readLocalServiceRoleKey();
  delete process.env.LOCAL_SERVICE_ROLE_KEY;
  assert.ok(existsSync(PREVIEW_OUT_DIR));
  const { preview } = await import('vite');
  const { createClient } = await import('@supabase/supabase-js');
  const admin = makeClient(createClient, serviceKey);
  const guest = makeClient(createClient, anonKey);
  const rider = label => createSyntheticRider(createClient, anonKey, label, randomBytes(6).toString('hex'));
  phase = 'reviewer registration';
  const reviewer = await rider('review');
  let server, browser;
  try {
    phase = 'local reviewer grant';
    await result(admin.from('moderation_admins').insert({ user_id: reviewer.id }));
    assert.equal(await result(reviewer.client.rpc('is_moderation_admin')), true);
    phase = 'preview and Chrome';
    server = await preview({ configFile: false, build: { outDir: PREVIEW_OUT_DIR }, preview: { host: '127.0.0.1', port: 0 } });
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    browser = await chromium.launch({ channel: 'chrome' });
    for (const width of [390, 1366]) await runViewport(browser, origin, width, reviewer, guest, rider);
  } finally {
    try {
      await result(admin.from('moderation_admins').delete().eq('user_id', reviewer.id));
      assert.equal(await result(reviewer.client.rpc('is_moderation_admin')), false);
      console.log('PASS disposable reviewer revoked');
    } catch (error) {
      phase = 'reviewer cleanup';
      throw error;
    } finally {
      server?.httpServer.close();
      await browser?.close();
    }
  }
})().catch(error => {
  // Never print credentials, Supabase payloads, or browser form input.
  const line = error.stack?.match(/test-condition-digest-local\.cjs:(\d+)/)?.[1];
  console.error('FAIL', phase, 'line', line ?? 'unknown');
  process.exitCode = 1;
});
