// RM-201. Chrome + Playwright on NODE_PATH, prebuilt /tmp/rm39-local,
// local GoTrue/PostgREST with auto-confirm and the 10k synthetic Tucson fixture.
// LOCAL_ANON_KEY=... node scripts/test-garage-local.cjs
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { existsSync } = require('node:fs');
const { chromium } = require('playwright');

const LOCAL_SUPABASE_URL = 'http://127.0.0.1:54321';
const PREVIEW_OUT_DIR = '/tmp/rm39-local';
const TUCSON_COORDS = { lat: 32.2226, lng: -110.9747 };
const HOME_RADIUS_KM = 100;
const RESUME_SECTION = 'section[aria-label="Pick up where I left off"]';
const REC_SECTION = 'section[aria-label="Route recommendations and personalization controls"]';

function assertNoExtraArgs(argv) {
  if (argv.length > 0) {
    throw new Error('This script accepts no CLI arguments; endpoints are fixed to loopback.');
  }
}

function readLocalAnonKey() {
  const key = process.env.LOCAL_ANON_KEY?.trim() ?? '';
  if (!key) throw new Error('Missing LOCAL_ANON_KEY environment variable.');
  if (key.startsWith('sb_secret_')) {
    throw new Error('Refusing to run with an sb_secret_ key. Provide LOCAL_ANON_KEY only.');
  }
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      if (payload && payload.role === 'service_role') {
        throw new Error('Refusing to run with a service_role JWT. Provide LOCAL_ANON_KEY only.');
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Refusing to run')) throw err;
    }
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

async function createSyntheticRider(createClient, anonKey, label, nonce) {
  const client = createClient(LOCAL_SUPABASE_URL, anonKey, {
    global: {
      fetch: (input, init) => {
        assert.equal(new URL(input.url || input).origin, LOCAL_SUPABASE_URL);
        return fetch(input, { ...init, redirect: 'error' });
      },
    },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    db: { schema: 'public' },
  });
  const email = `${label}-${nonce}@example.test`;
  const password = randomPassword();
  const username = `synth_${label.replaceAll('-', '_')}_${nonce}`;
  const { data, error } = await client.auth.signUp({ email, password });
  assert.ifError(error);
  assert.ok(data.user?.id, `${label}: auth.signUp did not return a user id`);
  assert.ok(data.session, `${label}: auth.signUp did not return a session (auto-confirm required)`);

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

async function selectTucsonRoute(client) {
  const bounds = tucsonBounds(TUCSON_COORDS, HOME_RADIUS_KM);
  const { data, error } = await client.rpc('explore_routes_in_bounds', {
    p_query: null,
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
  assert.ok(
    items.length >= 8,
    `Expected at least 8 nearby Tucson routes in local fixture, got ${items.length}`,
  );
  const total = typeof data?.total === 'number' ? data.total : 0;
  assert.ok(
    total >= 10000,
    `Expected local Tucson fixture total >= 10000, got ${total}`,
  );

  // Pin a single queued route so recommendation order cannot mask a compatibility regression.
  const eligible = items.filter(row => row.id && Number(row.distance) === 15);
  const route = eligible.find(row => row.details?.surface === 'paved') ?? eligible[0];
  assert.ok(route, 'Need a Tucson route near the smaller motorcycle’s range');
  return route.id;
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
    if (reqUrl.origin === origin || reqUrl.origin === LOCAL_SUPABASE_URL) {
      return route.continue();
    }
    blocked.push(reqUrl.origin);
    return route.abort();
  });
  if (context.routeWebSocket) await context.routeWebSocket('**/*', socket => socket.close());
  return { context, blocked };
}

async function signInViaProfile(page, origin, rider) {
  if (page.url() === 'about:blank') await page.goto(origin + '/profile');
  else if (new URL(page.url()).pathname !== '/profile') await visitProfile(page);
  await page.getByLabel('Email').fill(rider.email);
  await page.getByLabel('Password').fill(rider.password);
  await page.locator('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: 'Account', exact: true })
    .filter({ hasText: rider.username }).waitFor();
}

async function signOutViaAccountMenu(page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Sign out', exact: true }).click();
  await page.getByRole('button', { name: 'Account', exact: true })
    .filter({ hasText: 'Sign in' }).waitFor();
}

async function waitForHomeSettled(page) {
  await page.locator(RESUME_SECTION).waitFor({ state: 'visible' });
  await page.locator(REC_SECTION).waitFor({ state: 'visible' });
  await page.waitForLoadState('networkidle');
}

const garage = page => page.locator('#garage');
const bikeCard = (page, bike) => garage(page).locator('.garage-bike-card').filter({ hasText: bike.name });
let phase = 'configuration';

async function visitProfile(page) {
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByRole('menuitem', { name: /Profile & preferences|Sign in or register/ }).click();
}

async function home(page) {
  await page.getByRole('link', { name: 'RocketMoto home', exact: true }).click();
  await waitForHomeSettled(page);
}

async function checkGarage(page, bikes, active) {
  const panel = garage(page);
  await panel.locator('button:enabled').filter({ hasText: 'Add bike' }).waitFor();
  await panel.getByRole('heading', { name: `Motorcycle garage (${bikes.length})`, exact: true }).waitFor();
  assert.equal(await panel.locator('[role="alert"]').count(), 0);
  assert.equal(await panel.locator('.garage-bike-card').count(), bikes.length);
  if (!bikes.length) await panel.getByText(/No bikes saved yet/).waitFor();
  for (const bike of bikes) {
    const card = bikeCard(page, bike);
    const meta = await card.locator('.garage-bike-meta').innerText();
    assert.ok(meta.includes(`${bike.range} mi`) && meta.includes(bike.skill), 'Wrong garage range or skill');
    assert.deepEqual((await card.locator('.tag-chip').allTextContents()).sort(), [...bike.terrain].sort());
  }
  assert.equal(await panel.locator('.garage-bike-card.active').count(), active ? 1 : 0);
  if (active) await bikeCard(page, active).getByText('Active', { exact: true }).waitFor();
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Garage overflows its panel');
}

async function checkSaved(rider, bikes, active) {
  const { data, error } = await rider.client.auth.getUser();
  assert.ifError(error);
  assert.equal(data.user?.id, rider.id);
  const stored = data.user.user_metadata.rmPrivatePrefs?.garage;
  assert.equal(stored?.bikes?.length ?? 0, bikes.length);
  for (const bike of bikes) {
    const record = stored.bikes.find(item => item.name === bike.name);
    assert.ok(record, 'Bike was not persisted to the signed-in account');
    assert.equal(record.skill, bike.skill);
    assert.deepEqual([...record.terrain].sort(), [...bike.terrain].sort());
    assert.ok(Math.abs(record.rangeKm - bike.range * 1.609344) < 0.06);
    assert.equal(record.id === stored.activeBikeId, bike === active);
  }
  if (!active) assert.equal(stored?.activeBikeId ?? null, null);
}

async function addBike(page, bike) {
  const panel = garage(page);
  await panel.getByRole('button', { name: 'Add bike', exact: true }).click();
  await panel.getByLabel('Motorcycle name').fill(bike.name);
  await panel.getByLabel('Fuel / battery range (mi)').fill(String(bike.range));
  await panel.getByLabel('Riding skill preference').selectOption(bike.skill);
  const terrain = panel.getByRole('group', { name: 'Preferred terrain' });
  for (const button of await terrain.getByRole('button').all()) {
    const token = (await button.textContent()).trim();
    if ((await button.getAttribute('aria-pressed') === 'true') !== bike.terrain.includes(token)) await button.click();
  }
  await panel.getByLabel('Set as active bike').check();
  await panel.getByRole('button', { name: 'Add to garage', exact: true }).click();
  await panel.locator('form').waitFor({ state: 'detached' });
}

async function checkFitAndRange(page, routeId, bike, token) {
  await home(page);
  const resume = page.locator(RESUME_SECTION);
  await resume.locator('.rider-bike-chip').filter({ hasText: bike.name }).waitFor();
  const queued = resume.locator('.resume-card').first();
  const link = queued.locator('.resume-card-title a');
  await link.waitFor();
  assert.equal(await link.getAttribute('href'), '/routes/' + routeId);
  const fit = queued.locator('.fit-pill');
  await fit.filter({ hasText: bike.name }).waitFor();
  const status = (await fit.getAttribute('class')).match(/fit-pill-(\w+)/)?.[1];
  if (bike.range === 10) assert.equal(status, 'caution');
  else assert.ok(['great', 'good'].includes(status), 'Long-range bike should fit the same ride');
  await page.locator(REC_SECTION).locator('.rec-card .fit-pill').filter({ hasText: bike.name }).first().waitFor();

  await link.click();
  const pill = page.locator('.re-bike-pill');
  await pill.filter({ hasText: bike.name }).waitFor();
  const text = await pill.innerText();
  assert.ok(text.includes(`${bike.range} mi range`) && text.includes(bike.skill));
  await page.getByRole('tab', { name: 'Fuel, stops & weather' }).click();
  const range = page.locator('#re-manual-range');
  assert.equal(await range.inputValue(), '', 'Manual override must remain empty');
  assert.equal(Number(await range.getAttribute('placeholder')), bike.range);
  assert.equal(await page.evaluate(() => window.__rmGarageDocument), token, 'Unexpected full page reload');
  console.log(`  Same queued route: ${status}, ${bike.range} mi, ${bike.skill}, SPA navigation`);
  await visitProfile(page);
  await garage(page).waitFor();
  assert.equal(await page.evaluate(() => window.__rmGarageDocument), token, 'Profile navigation reloaded the app');
  return status;
}

async function checkSignedOut(page, rider, bikes) {
  await signOutViaAccountMenu(page);
  await page.waitForLoadState('networkidle');
  await garage(page).waitFor({ state: 'detached' });
  const body = await page.locator('body').innerText();
  for (const value of [rider.username, ...bikes.map(b => b.name)]) {
    assert.ok(!body.includes(value), 'Signed-out page retained rider data');
  }
}

async function runViewportCheck(browser, width, origin, rider, other, nonce) {
  phase = width + 'px fixture';
  const routeId = await selectTucsonRoute(rider.client);
  const trail = { name: 'Mesa ' + width, range: 10, skill: 'Beginner', terrain: ['gravel', 'dirt'] };
  const tourer = { name: 'Vista ' + width, range: 300, skill: 'Expert', terrain: ['paved', 'mixed', 'gravel'] };
  const bikes = [trail, tourer];
  const { context, blocked } = await createIsolatedContext(browser, width, origin);
  const page = await context.newPage();
  let pageErrors = 0;
  page.on('pageerror', () => { pageErrors++; });
  try {
    phase = width + 'px blank garage';
    await signInViaProfile(page, origin, rider);
    await checkGarage(page, []);
    await checkSaved(rider, []);
    await home(page);
    await page.locator(RESUME_SECTION).getByRole('link', { name: 'Add a bike' }).waitFor();
    assert.equal(await page.locator(REC_SECTION).locator('.fit-pill').count(), 0);
    await page.goto(origin + '/routes/' + routeId);
    await page.locator('.re-bike-pill').getByText(/No active bike/).waitFor();
    const actions = page.locator('.rm-actions-sticky');
    await actions.getByRole('button', { name: 'Add to My list', exact: true }).click();
    await actions.getByRole('button', { name: 'In My list', exact: true }).waitFor();
    await page.waitForLoadState('networkidle');
    await visitProfile(page);

    phase = width + 'px create and persist';
    await addBike(page, trail);
    await checkGarage(page, [trail], trail);
    await addBike(page, tourer);
    await checkGarage(page, bikes, tourer);
    await checkSaved(rider, bikes, tourer);
    await page.reload();
    await checkGarage(page, bikes, tourer);
    const token = nonce + width;
    await page.evaluate(value => { window.__rmGarageDocument = value; }, token);
    phase = width + 'px tourer compatibility';
    const before = await checkFitAndRange(page, routeId, tourer, token);
    phase = width + 'px change active motorcycle';
    await bikeCard(page, trail).getByRole('button', { name: 'Set active' }).click();
    await checkGarage(page, bikes, trail);
    await checkSaved(rider, bikes, trail);
    const after = await checkFitAndRange(page, routeId, trail, token);
    assert.notEqual(before, after);
    await page.reload();
    await checkGarage(page, bikes, trail);

    phase = width + 'px remove active bike';
    await bikeCard(page, trail).getByRole('button', { name: 'Remove ' + trail.name }).click();
    await checkGarage(page, [tourer], tourer);
    await checkSaved(rider, [tourer], tourer);
    // Check the retained motorcycle after a cold load before switching accounts.
    await page.reload();
    await checkGarage(page, [tourer], tourer);
    phase = width + 'px account isolation';
    await checkSignedOut(page, rider, bikes);
    await signInViaProfile(page, origin, other);
    await checkGarage(page, []);
    await checkSaved(other, []);
    await home(page);
    await page.locator(RESUME_SECTION).getByRole('link', { name: 'Add a bike' }).waitFor();
    assert.equal(await page.locator(REC_SECTION).locator('.fit-pill').count(), 0);
    const body = await page.locator('body').innerText();
    for (const value of [rider.username, trail.name, tourer.name]) {
      assert.ok(!body.includes(value), 'Second account retained prior rider data');
    }
    await checkSignedOut(page, other, bikes);
    await signInViaProfile(page, origin, rider);
    await checkGarage(page, [tourer], tourer);
    await bikeCard(page, tourer).getByRole('button', { name: 'Remove ' + tourer.name }).click();
    await checkGarage(page, []);
    await page.reload();
    await checkGarage(page, []);
    await checkSignedOut(page, rider, bikes);
    assert.equal(pageErrors, 0, 'Unexpected browser exceptions');
    console.log(`PASS Garage ${width}px: blank, save, active switch, reload, remove, sign-out, second rider. External requests blocked: ${blocked.length}`);
  } finally {
    await context.close();
  }
}

(async () => {
  assertNoExtraArgs(process.argv.slice(2));
  const anonKey = readLocalAnonKey();
  assert.ok(existsSync(PREVIEW_OUT_DIR), `Prebuilt preview directory missing: ${PREVIEW_OUT_DIR}`);

  const { preview } = await import('vite');
  const { createClient } = await import('@supabase/supabase-js');
  const nonce = randomBytes(6).toString('hex');

  let server;
  let browser;
  try {
    server = await preview({
      configFile: false,
      build: { outDir: PREVIEW_OUT_DIR },
      preview: { host: '127.0.0.1', port: 0 },
    });
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    browser = await chromium.launch({
      channel: 'chrome',
      args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
    });
    console.log(`Target: ${LOCAL_SUPABASE_URL} + ${origin} (${PREVIEW_OUT_DIR})`);
    phase = 'synthetic rider registration';
    const a = await createSyntheticRider(createClient, anonKey, 'garage-a', nonce);
    const b = await createSyntheticRider(createClient, anonKey, 'garage-b', nonce);
    await runViewportCheck(browser, 390, origin, a, b, nonce);
    // Browser sign-out revokes other GoTrue sessions. Refresh the fixture clients
    // before checking the same two owners with their roles reversed.
    phase = 'refresh local fixture sessions';
    for (const { client, email, password } of [a, b]) {
      const { error } = await client.auth.signInWithPassword({ email, password });
      assert.ifError(error);
    }
    await runViewportCheck(browser, 1366, origin, b, a, nonce);
    console.log('PASS RM-201 local garage checks at both widths.');
  } finally {
    await browser?.close();
    server?.httpServer.close();
  }
})().catch((err) => {
  // Avoid logging credentials or auth responses from Playwright calls.
  console.error(`FAIL ${phase}: ${String(err.message || err).split('\n')[0]}`);
  process.exitCode = 1;
});
