// RM-104/105/106. Isolated Chrome acceptance for signed-in Home live sync,
// recommendations, resume desk, personalization controls, and sign-out privacy.
// Run with Chrome installed, Playwright on NODE_PATH, local GoTrue/PostgREST on
// 127.0.0.1:54321, and prebuilt /tmp/rm39-local (10,002 synthetic Tucson routes).
// Usage: LOCAL_ANON_KEY=... node scripts/test-home-live-local.cjs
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

function routePath(routeId) {
  return `/routes/${routeId}`;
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

async function selectDeterministicTucsonRoutes(client) {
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

  // Pick 4 distinct deterministic routes from the front of the Tucson nearby set.
  const seen = new Set();
  const picked = [];
  for (const row of items) {
    if (!row?.id || seen.has(row.id)) continue;
    seen.add(row.id);
    picked.push({ id: row.id, title: String(row.title || row.id) });
    if (picked.length === 4) break;
  }
  assert.equal(picked.length, 4, 'Failed to pick 4 distinct deterministic Tucson routes');
  return {
    total,
    routeFav: picked[0],
    routeQ1: picked[1],
    routeQ2: picked[2],
    routeDone: picked[3],
  };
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

async function collectRecommendedHrefs(page) {
  return page.locator(`${REC_SECTION} .rec-card .rec-card-media`).evaluateAll((links) =>
    links.map((a) => a.getAttribute('href') || '').filter(Boolean),
  );
}

async function readNextQueueState(page) {
  const card = page.locator(`${RESUME_SECTION} .resume-card`).nth(0);
  const text = await card.innerText();
  const titleLink = card.locator('.resume-card-title a');
  const href = (await titleLink.count()) > 0 ? await titleLink.first().getAttribute('href') : null;
  return { text, href };
}

async function readFavoritesState(page) {
  const card = page.locator(`${RESUME_SECTION} .resume-card`).nth(1);
  const text = await card.innerText();
  const hrefs = await card.locator('.resume-preview-link').evaluateAll((links) =>
    links.map((a) => a.getAttribute('href') || '').filter(Boolean),
  );
  return { text, hrefs };
}

async function markNoReloadSentinel(page, token) {
  await page.evaluate((value) => {
    window.__rmHomeNoReloadSentinel = value;
  }, token);
}

async function refocusHomeWithoutReload(page, origin, token) {
  await page.bringToFront();
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForLoadState('networkidle');
  const check = await page.evaluate(() => ({
    sentinel: window.__rmHomeNoReloadSentinel ?? null,
    href: window.location.href,
  }));
  assert.equal(
    check.sentinel,
    token,
    'Home must stay mounted without a full reload during cross-session refocus sync',
  );
  assert.equal(new URL(check.href).origin, origin, 'Home origin changed unexpectedly');
  assert.equal(new URL(check.href).pathname, '/', 'Home must remain on "/" for refocus check');
}

async function toggleRouteAction(page, origin, routeId, idleLabel, activeLabel) {
  await page.goto(`${origin}${routePath(routeId)}`, { waitUntil: 'domcontentloaded' });
  const actions = page.locator('.rm-actions-sticky');
  await actions.waitFor({ state: 'visible' });
  const btn = actions.getByRole('button', { name: idleLabel, exact: true });
  await btn.waitFor({ state: 'visible' });
  await btn.click();
  await actions.getByRole('button', { name: activeLabel, exact: true }).waitFor({ state: 'visible' });
  await page.waitForLoadState('networkidle');
}

async function runViewportCheck(browser, width, origin, createClient, anonKey, nonce) {
  const tag = `[home-live-${width}]`;
  const rider = await createSyntheticRider(
    createClient,
    anonKey,
    `rider-home-${width}`,
    nonce,
  );
  const { total, routeFav, routeQ1, routeQ2, routeDone } =
    await selectDeterministicTucsonRoutes(rider.client);
  const privateNote = `PRIVATE_QUEUE_NOTE_${nonce}_${width}`;
  console.log(
    `${tag} fixture total=${total} fav=${routeFav.id} q1=${routeQ1.id} q2=${routeQ2.id} done=${routeDone.id}`,
  );

  const s1 = await createIsolatedContext(browser, width, origin);
  const s2 = await createIsolatedContext(browser, width, origin);
  const page1 = await s1.context.newPage();
  const page2 = await s2.context.newPage();

  const pageErrors = [];
  const unboundedReads = [];
  const watchHomeReads = (request) => {
    const url = new URL(request.url());
    if (url.origin !== LOCAL_SUPABASE_URL || !url.pathname.startsWith('/rest/v1/')) return;
    const table = url.pathname.split('/').pop();
    if (
      ['routes', 'users', 'route_stages'].includes(table) &&
      !['id', 'route_id', 'limit', 'author_id'].some((k) => url.searchParams.has(k))
    ) {
      unboundedReads.push(table);
    }
  };
  page1.on('pageerror', (err) => pageErrors.push(`s1:${err.message}`));
  page2.on('pageerror', (err) => pageErrors.push(`s2:${err.message}`));
  page1.on('request', watchHomeReads);

  try {
    // 1. Sign in as the same synthetic rider in two independent browser contexts.
    await signInViaProfile(page1, origin, rider);
    await signInViaProfile(page2, origin, rider);

    // 2. Session 1 opens Home while rider has blank collections.
    await page1.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await waitForHomeSettled(page1);
    assert.deepEqual(unboundedReads, [], `${tag}: Home made unbounded reads: ${unboundedReads.join(', ')}`);

    const blankNext = await readNextQueueState(page1);
    assert.match(blankNext.text, /ride queue is empty/i, `${tag}: expected empty queue initially`);
    assert.equal(blankNext.href, null, `${tag}: expected no next route link initially`);

    const blankFav = await readFavoritesState(page1);
    assert.equal(blankFav.hrefs.length, 0, `${tag}: expected 0 favorites initially`);

    await page1.locator(`${REC_SECTION}`).getByRole('heading', { name: 'Local picks to get started' }).waitFor();
    const initialRecHrefs = await collectRecommendedHrefs(page1);
    assert.ok(initialRecHrefs.length >= 1, `${tag}: expected local picks for blank account near Tucson`);

    const sentinelToken = `rm-home-${nonce}-${width}`;
    await markNoReloadSentinel(page1, sentinelToken);

    // 3. Session 2 saves Favorite, queues Q1 & Q2, adds private note to Q1, and completes routeDone.
    await toggleRouteAction(page2, origin, routeFav.id, 'Save', 'Saved');
    await toggleRouteAction(page2, origin, routeQ1.id, 'Add to My list', 'In My list');
    await toggleRouteAction(page2, origin, routeQ2.id, 'Add to My list', 'In My list');
    await toggleRouteAction(page2, origin, routeDone.id, 'Mark completed', 'Completed');

    await page2.goto(`${origin}/my-list`, { waitUntil: 'domcontentloaded' });
    await page2.locator('.queue-list .queue-item').nth(1).waitFor({ state: 'visible' });
    const q1Item = page2.locator('.queue-list .queue-item').nth(0);
    await q1Item.getByRole('button', { name: 'Add note', exact: true }).click();
    await q1Item.locator('textarea').fill(privateNote);
    await q1Item.getByRole('button', { name: 'Save note', exact: true }).click();
    await q1Item.getByText(privateNote, { exact: true }).waitFor({ state: 'visible' });
    await page2.waitForLoadState('networkidle');

    // 4. Refocus Home in Session 1 WITH NO RELOAD and verify Favorites, queue, completed skip, privacy.
    await refocusHomeWithoutReload(page1, origin, sentinelToken);
    await page1.locator(`${REC_SECTION}`).getByRole('heading', { name: 'Recommended for you' }).waitFor();
    await page1.waitForFunction(
      ({ sel, expectedHref }) => {
        const card = document.querySelectorAll(`${sel} .resume-card`)[0];
        const link = card?.querySelector('.resume-card-title a');
        return link?.getAttribute('href') === expectedHref && card.textContent?.includes('#1 of 2');
      },
      { sel: RESUME_SECTION, expectedHref: routePath(routeQ1.id) },
    );

    const afterSaveFav = await readFavoritesState(page1);
    assert.ok(
      afterSaveFav.hrefs.includes(routePath(routeFav.id)),
      `${tag}: Home Favorites card did not update on refocus without reload`,
    );

    const recHrefsAfterSave = await collectRecommendedHrefs(page1);
    assert.ok(recHrefsAfterSave.length >= 1, `${tag}: expected personalized recommendations`);
    assert.equal(
      recHrefsAfterSave.includes(routePath(routeDone.id)),
      false,
      `${tag}: completed route must be skipped in recommendations`,
    );
    assert.equal(
      recHrefsAfterSave.includes(routePath(routeFav.id)),
      false,
      `${tag}: favorited route must be excluded from recommendations`,
    );
    assert.equal(
      recHrefsAfterSave.includes(routePath(routeQ1.id)),
      false,
      `${tag}: queued route Q1 must stay in RM-105 and out of recommendations`,
    );
    assert.equal(
      recHrefsAfterSave.includes(routePath(routeQ2.id)),
      false,
      `${tag}: queued route Q2 must stay in RM-105 and out of recommendations`,
    );

    const homeBodyWithNote = await page1.locator('body').innerText();
    assert.equal(
      homeBodyWithNote.includes(privateNote),
      false,
      `${tag}: private queue note leaked onto Home`,
    );

    // 5. Session 2 reorders Q2 to top; refocus Home in Session 1 with NO RELOAD.
    await page2.locator('.queue-list .queue-item').nth(1)
      .getByRole('button', { name: /Move .* to top/i }).click();
    await page2.waitForFunction(
      (expectedHref) => {
        const first = document.querySelector('.queue-list .queue-item .queue-route-link');
        return first?.getAttribute('href') === expectedHref;
      },
      routePath(routeQ2.id),
    );
    await page2.waitForLoadState('networkidle');

    await refocusHomeWithoutReload(page1, origin, sentinelToken);
    await page1.waitForFunction(
      ({ sel, expectedHref }) => {
        const card = document.querySelectorAll(`${sel} .resume-card`)[0];
        const link = card?.querySelector('.resume-card-title a');
        return link?.getAttribute('href') === expectedHref && card.textContent?.includes('#1 of 2');
      },
      { sel: RESUME_SECTION, expectedHref: routePath(routeQ2.id) },
    );

    // Finish the first queued ride remotely. Keep both entries and skip the completed one.
    await toggleRouteAction(page2, origin, routeQ2.id, 'Mark completed', 'Completed');
    await refocusHomeWithoutReload(page1, origin, sentinelToken);
    const resume = page1.locator(RESUME_SECTION).locator('.resume-card').first();
    await resume.getByText('#2 of 2', { exact: true }).waitFor();
    assert.equal((await readNextQueueState(page1)).href, routePath(routeQ1.id));
    await page2.goto(origin + '/my-list');
    await page2.locator('.queue-list .queue-item').nth(1).waitFor();
    console.log(tag, 'completed queued ride skipped without reload');

    // 6. Session 2 removes Q2 from My list; refocus Home in Session 1 with NO RELOAD.
    const q2FirstItem = page2.locator('.queue-list .queue-item').nth(0);
    await q2FirstItem.getByRole('button', { name: /Remove .* from My list/i }).click();
    const confirmRemove = q2FirstItem.getByRole('button', { name: 'Confirm remove', exact: true });
    if ((await confirmRemove.count()) > 0) {
      await confirmRemove.click();
    }
    await page2.waitForFunction(
      (expectedHref) => {
        const items = document.querySelectorAll('.queue-list .queue-item');
        const first = items[0]?.querySelector('.queue-route-link');
        return items.length === 1 && first?.getAttribute('href') === expectedHref;
      },
      routePath(routeQ1.id),
    );
    await page2.waitForLoadState('networkidle');

    await refocusHomeWithoutReload(page1, origin, sentinelToken);
    await page1.waitForFunction(
      ({ sel, expectedHref }) => {
        const card = document.querySelectorAll(`${sel} .resume-card`)[0];
        const link = card?.querySelector('.resume-card-title a');
        return link?.getAttribute('href') === expectedHref && card.textContent?.includes('#1 of 1');
      },
      { sel: RESUME_SECTION, expectedHref: routePath(routeQ1.id) },
    );

    // 7. Personalization controls: fewer like this, undo, disable, reset preserve collections.
    const recSection = page1.locator(REC_SECTION);
    const filters = recSection.locator('details.rec-filters');
    await filters.locator('summary').click();
    const limit = filters.getByRole('spinbutton');
    await limit.fill('1');
    await filters.getByRole('checkbox').check();
    assert.equal(await filters.locator('.rec-filters-count').innerText(), '2');
    assert.equal((await collectRecommendedHrefs(page1)).length, 0);
    assert.ok(await filters.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    await filters.getByRole('button', { name: 'Clear all filters' }).click();
    assert.equal(await limit.inputValue(), '');
    assert.equal(await filters.getByRole('checkbox').isChecked(), false);
    await filters.locator('summary').click();
    console.log(tag, 'filter limits, reset and layout passed');
    const firstRecCard = recSection.locator('.rec-card').first();
    const firstRecHref = await firstRecCard.locator('.rec-card-media').getAttribute('href');
    assert.ok(firstRecHref, `${tag}: expected first recommended card href`);

    await firstRecCard.getByRole('button', { name: /Fewer routes like/i }).click();
    const undoBanner = recSection.locator('.rider-inline-banner[role="status"]');
    await undoBanner.waitFor({ state: 'visible' });
    assert.match(await undoBanner.innerText(), /Hidden .* from suggestions/i);
    assert.equal(
      (await collectRecommendedHrefs(page1)).includes(firstRecHref),
      false,
      `${tag}: dismissed route must disappear from recommendations`,
    );

    await undoBanner.getByRole('button', { name: 'Undo', exact: true }).click();
    await undoBanner.waitFor({ state: 'detached' });
    assert.equal(
      (await collectRecommendedHrefs(page1)).includes(firstRecHref),
      true,
      `${tag}: Undo must restore dismissed route`,
    );

    const toggleBtn = recSection.getByRole('button', { name: 'Personalization: On', exact: true });
    await toggleBtn.click();
    await recSection.getByRole('button', { name: 'Personalization: Off', exact: true }).waitFor();
    assert.equal(
      await recSection.getByRole('button', { name: 'Personalization: Off', exact: true }).getAttribute('aria-pressed'),
      'false',
    );
    await recSection.getByRole('heading', { name: 'Local picks near you' }).waitFor();

    const resetBtn = recSection.getByRole('button', { name: 'Reset suggestions', exact: true });
    await resetBtn.click();
    await recSection.getByRole('button', { name: 'Personalization: On', exact: true }).waitFor();
    await recSection.getByRole('heading', { name: 'Recommended for you' }).waitFor();

    // Verify collections preserved on Home UI and in real Supabase tables.
    const preservedNext = await readNextQueueState(page1);
    assert.equal(preservedNext.href, routePath(routeQ1.id), `${tag}: Reset must preserve My list`);
    assert.match(preservedNext.text, /#1 of 1/i, `${tag}: Reset must preserve My list count`);
    const preservedFav = await readFavoritesState(page1);
    assert.ok(preservedFav.hrefs.includes(routePath(routeFav.id)), `${tag}: Reset must preserve Favorites`);

    const [bookmarksRes, queueRes, completionsRes] = await Promise.all([
      rider.client.from('route_bookmarks').select('route_id').eq('user_id', rider.id),
      rider.client.from('rider_ride_queue').select('items').eq('user_id', rider.id).maybeSingle(),
      rider.client.from('completed_routes').select('route_id').eq('user_id', rider.id),
    ]);
    assert.ifError(bookmarksRes.error);
    assert.ifError(queueRes.error);
    assert.ifError(completionsRes.error);
    assert.deepEqual(
      (bookmarksRes.data ?? []).map((r) => r.route_id),
      [routeFav.id],
      `${tag}: route_bookmarks must be preserved after reset`,
    );
    assert.equal(queueRes.data?.items?.length, 1, `${tag}: rider_ride_queue must preserve Q1`);
    assert.equal(queueRes.data?.items?.[0]?.routeId, routeQ1.id);
    assert.equal(queueRes.data?.items?.[0]?.note, privateNote, `${tag}: private note must be preserved`);
    assert.deepEqual(
      (completionsRes.data ?? []).map((r) => r.route_id).sort(),
      [routeDone.id, routeQ2.id].sort(),
      `${tag}: completed_routes must be preserved after reset`,
    );

    const privateQuery = 'tucson-' + nonce;
    await page1.goto(origin + '/search');
    const search = page1.getByPlaceholder('Route name, region, keyword...');
    await search.fill(privateQuery);
    await page1.waitForURL(url => url.searchParams.get('q') === privateQuery);
    await page1.waitForLoadState('networkidle');
    await page1.goto(origin);
    await waitForHomeSettled(page1);
    await page1.getByRole('link', { name: 'Return to Explore', exact: true }).click();
    await page1.waitForURL(url => url.searchParams.get('q') === privateQuery);
    assert.equal(await search.inputValue(), privateQuery);
    await page1.goto(origin);
    await waitForHomeSettled(page1);

    // 8. Sign out clears private state from Home.
    await signOutViaAccountMenu(page1);
    await page1.waitForLoadState('networkidle');
    assert.equal(await page1.locator(RESUME_SECTION).count(), 0, `${tag}: resume section leaked after sign-out`);
    assert.equal(await page1.locator(REC_SECTION).count(), 0, `${tag}: recommendation section leaked after sign-out`);
    const signedOutText = await page1.locator('body').innerText();
    for (const needle of [rider.username, rider.email, privateNote, 'Recommended for you', 'Next in My list']) {
      assert.equal(
        signedOutText.includes(needle),
        false,
        `${tag}: private state leaked after sign-out: ${needle}`,
      );
    }

    const other = await createSyntheticRider(createClient, anonKey, 'other-' + width, nonce);
    await signInViaProfile(page1, origin, other);
    await page1.goto(origin);
    await waitForHomeSettled(page1);
    assert.equal((await readNextQueueState(page1)).href, null);
    assert.equal((await readFavoritesState(page1)).hrefs.length, 0);
    const otherText = await page1.locator('body').innerText();
    for (const needle of [privateNote, privateQuery, rider.username, 'Recommended for you']) {
      assert.equal(otherText.includes(needle), false, 'previous profile state visible to second rider');
    }
    console.log(tag, 'Explore return and account switch passed');
    assert.equal(pageErrors.length, 0, `${tag}: page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(unboundedReads, [], `${tag}: Home made unbounded reads: ${unboundedReads.join(', ')}`);
    console.log(
      `PASS  Home live cross-session sync (${width}px) — external aborted=${s1.blocked.length + s2.blocked.length}`,
    );
  } finally {
    await s1.context.close();
    await s2.context.close();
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
    browser = await chromium.launch({ channel: 'chrome' });
    console.log(`Target: ${LOCAL_SUPABASE_URL} + ${origin} (${PREVIEW_OUT_DIR})`);
    for (const width of [390, 1366]) {
      await runViewportCheck(browser, width, origin, createClient, anonKey, nonce);
    }
    console.log('ALL Home live local checks passed (390 and 1366).');
  } finally {
    await browser?.close();
    server?.httpServer.close();
  }
})().catch((err) => {
  console.error(`FATAL: ${err instanceof Error ? err.stack : String(err)}`);
  process.exitCode = 1;
});
