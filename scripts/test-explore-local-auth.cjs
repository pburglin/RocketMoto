// RM-102/103. Isolated Chrome acceptance for cross-tab Explore rider switching.
// Run with Chrome installed, Playwright on NODE_PATH, local GoTrue on 127.0.0.1:54321,
// and prebuilt /tmp/rm39-local. Usage: LOCAL_ANON_KEY=... node scripts/test-explore-local-auth.cjs
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { existsSync } = require('node:fs');
const { chromium } = require('playwright');

const LOCAL_SUPABASE_URL = 'http://127.0.0.1:54321';
const PREVIEW_OUT_DIR = '/tmp/rm39-local';
const PREFS_PREFIX = 'rocketmoto:explore-prefs:v1:';
const SEARCH_PLACEHOLDER = 'Route name, region, keyword...';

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

async function createSyntheticRider(createClient, anonKey, label, nonce) {
  const client = createClient(LOCAL_SUPABASE_URL, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    db: { schema: 'public' },
  });
  const email = `${label}-${nonce}@example.test`;
  const password = randomPassword();
  const username = `synth_${label.replace('-', '_')}_${nonce}`;
  const { data, error } = await client.auth.signUp({ email, password });
  assert.ifError(error);
  assert.ok(data.user?.id, `${label}: auth.signUp did not return a user id`);
  assert.ok(data.session, `${label}: auth.signUp did not return a session (auto-confirm required)`);

  const { error: insertError } = await client.from('users').insert({
    id: data.user.id,
    username,
    location: label === 'rider-a' ? '33.448400, -112.074000' : '32.222600, -110.974700',
    theme: 'dark',
    distance_unit: label === 'rider-a' ? 'mi' : 'km',
  });
  if (insertError) {
    if (insertError.code !== '23505') throw insertError;
    const { data: updated, error: updateError } = await client
      .from('users')
      .update({ username })
      .eq('id', data.user.id)
      .select('id');
    assert.ifError(updateError);
    assert.equal(updated?.length, 1, `${label}: failed to update own synthetic profile`);
  }
  return { id: data.user.id, email, password, username };
}

async function signInViaProfile(page, origin, rider) {
  await page.goto(`${origin}/profile`);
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

async function readPrefs(page, scopeKey) {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  }, `${PREFS_PREFIX}${scopeKey}`);
}

async function waitForExploreSettled(page) {
  await page.getByPlaceholder(SEARCH_PLACEHOLDER).waitFor();
  await page.waitForLoadState('networkidle');
}

async function applyQueryAndBounds(page, query) {
  const input = page.getByPlaceholder(SEARCH_PLACEHOLDER);
  await input.fill(query);
  await page.waitForURL((url) => url.searchParams.get('q') === query);
  const mode = page.getByRole('group', { name: 'Explore view mode' });
  await mode.getByText('Map', { exact: true }).click();
  await page.locator('.leaflet-container').waitFor();
  await page.locator('.leaflet-container').press('ArrowRight');
  await page.getByText('Search this area', { exact: true }).click();
  await page.waitForURL((url) => url.searchParams.has('bbox'));
  await page.getByText('Map area filter').first().waitFor();
  await waitForExploreSettled(page);
  return new URL(page.url()).searchParams.get('bbox');
}

async function assertCleanExplore(page, { forbiddenQueries, forbiddenUsernames, forbiddenBbox }) {
  await waitForExploreSettled(page);
  const currentUrl = new URL(page.url());
  assert.equal(await page.getByPlaceholder(SEARCH_PLACEHOLDER).inputValue(), '');
  assert.equal(currentUrl.searchParams.has('q'), false, 'old q param must not remain in URL');
  assert.equal(currentUrl.searchParams.has('bbox'), false, 'old bbox param must not remain in URL');
  assert.equal(await page.getByText('Map area filter').count(), 0, 'old bounds chip must not appear');

  const bodyText = await page.locator('body').innerText();
  for (const needle of [...forbiddenQueries, ...forbiddenUsernames, forbiddenBbox].filter(Boolean)) {
    assert.equal(bodyText.includes(needle), false, `stale text leaked into Explore view: ${needle}`);
  }
}

async function runViewportCheck(browser, width, origin, riderA, riderB, nonce) {
  const context = await browser.newContext({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  context.setDefaultTimeout(8000);
  const blocked = [];
  await context.route('**/*', (route) => {
    const reqUrl = new URL(route.request().url());
    if (reqUrl.origin === origin || reqUrl.origin === LOCAL_SUPABASE_URL) {
      return route.continue();
    }
    blocked.push(reqUrl.origin);
    return route.abort();
  });

  const pageA = await context.newPage();
  const pageB = await context.newPage();
  const queryA = `riderA-only-${nonce}-${width}`;
  const queryB = `riderB-only-${nonce}-${width}`;
  const keyA = `user:${riderA.id}`;
  const keyB = `user:${riderB.id}`;

  try {
    // 1. Rider A signs in via actual app UI and establishes query + bounds in Explore.
    await signInViaProfile(pageA, origin, riderA);
    const unbounded = [];
    const watchReads = request => {
      const url = new URL(request.url());
      if (url.origin !== LOCAL_SUPABASE_URL || !url.pathname.startsWith('/rest/v1/')) return;
      const table = url.pathname.split('/').pop();
      if (['routes', 'users', 'route_stages'].includes(table) &&
          !['id','route_id','limit','author_id'].some(k => url.searchParams.has(k))) unbounded.push(table);
    };
    pageA.on('request', watchReads);
    for (const path of ['/faq','/terms','/submissions','/create','/routes/new','/routes/11111111-1111-4111-8111-111111111111/edit']) {
      await pageA.goto(origin + path);
      if (path.endsWith('/edit')) await pageA.getByText(/route not found|could not find|no longer available/i).first().waitFor({timeout:8000});
      else if (path === '/create' || path.endsWith('/new')) await pageA.getByRole('heading',{name:'Add Route',exact:true}).waitFor({timeout:8000});
      else await pageA.waitForLoadState('networkidle');
      assert.deepEqual(unbounded, [], path + ' made an unbounded read');
    }
    pageA.off('request',watchReads);
    console.log('PASS ancillary startup',width);
    await pageA.goto(`${origin}/search`);
    await waitForExploreSettled(pageA);
    // RM-101. Submit a map correction on the disposable local stack only.
    const result = pageA.locator('.explore-card-slot a.route-card-media').nth(width === 390 ? 0 : 1);
    await result.waitFor();
    const detail = await result.getAttribute('href');
    assert.match(detail, /^\/routes\/[a-f0-9-]+$/i);
    await pageA.goto(origin + detail);
    await pageA.getByRole('button', { name: 'Propose map correction' }).click();
    const map = pageA.locator('.map-shell .leaflet-container').first();
    await map.scrollIntoViewIfNeeded();
    await map.click({ position: { x: 90, y: 160 } });
    await map.click({ position: { x: 140, y: 190 } });
    await pageA.getByText(/2 placed/).waitFor();
    await pageA.locator('#correction-note').fill('Synthetic correction test');
    const submitted = pageA.waitForResponse(r => r.url().startsWith(LOCAL_SUPABASE_URL + '/rest/v1/route_reports') &&
      r.request().method() === 'POST');
    await pageA.getByRole('button', { name: 'Submit correction for review' }).click();
    const res = await submitted;
    assert.equal(res.ok(), true, 'Report response ' + res.status());
    const payload = res.request().postDataJSON();
    assert.equal(payload.route_id, detail.split('/').pop());
    assert.equal(payload.user_id, riderA.id);
    assert.match(payload.details, /Synthetic correction test.*Proposed points \(2\).*Deviation check/);
    await pageA.getByText(/Correction proposal submitted/).waitFor();
    console.log('PASS two-pin correction', width);
    await pageA.goto(origin + '/search');
    await waitForExploreSettled(pageA);
    const bboxA = await applyQueryAndBounds(pageA, queryA);
    assert.ok(bboxA, 'Rider A bbox should be set');

    const prefsA = await readPrefs(pageA, keyA);
    assert.equal(prefsA?.query, queryA, 'Rider A prefs should store Rider A query');
    assert.ok(prefsA?.bounds, 'Rider A prefs should store Rider A bounds');

    // 2. Cross-tab sign-out via second tab while Explore is open in pageA.
    await pageB.goto(`${origin}/profile`);
    await signOutViaAccountMenu(pageB);
    await pageA.getByRole('button', { name: 'Account', exact: true })
      .filter({ hasText: 'Sign in' }).waitFor();
    await assertCleanExplore(pageA, {
      forbiddenQueries: [queryA],
      forbiddenUsernames: [riderA.username, riderB.username],
      forbiddenBbox: bboxA,
    });
    const guestPrefsAfterA = await readPrefs(pageA, 'guest');
    assert.notEqual(guestPrefsAfterA?.query, queryA, 'guest prefs must not inherit Rider A query');
    assert.equal(guestPrefsAfterA?.bounds ?? null, null, 'guest prefs must not inherit Rider A bounds');

    // 3. Cross-tab sign-in as Rider B via second tab while Explore stays open in pageA.
    await signInViaProfile(pageB, origin, riderB);
    await pageA.getByRole('button', { name: 'Account', exact: true })
      .filter({ hasText: riderB.username }).waitFor();
    await assertCleanExplore(pageA, {
      forbiddenQueries: [queryA],
      forbiddenUsernames: [riderA.username],
      forbiddenBbox: bboxA,
    });
    const prefsBBefore = await readPrefs(pageA, keyB);
    assert.notEqual(prefsBBefore?.query, queryA, 'Rider B prefs must not inherit Rider A query');
    assert.equal(prefsBBefore?.bounds ?? null, null, 'Rider B prefs must not inherit Rider A bounds');

    // 4. Rider B applies its own query + bounds, then cross-tab sign-out clears it too.
    const bboxB = await applyQueryAndBounds(pageA, queryB);
    assert.ok(bboxB, 'Rider B bbox should be set');
    const prefsBAfter = await readPrefs(pageA, keyB);
    assert.equal(prefsBAfter?.query, queryB);
    assert.ok(prefsBAfter?.bounds);
    const prefsAIntact = await readPrefs(pageA, keyA);
    assert.equal(prefsAIntact?.query, queryA, 'Rider A cached prefs must remain isolated');

    await signOutViaAccountMenu(pageB);
    await pageA.getByRole('button', { name: 'Account', exact: true })
      .filter({ hasText: 'Sign in' }).waitFor();
    await assertCleanExplore(pageA, {
      forbiddenQueries: [queryA, queryB],
      forbiddenUsernames: [riderA.username, riderB.username],
      forbiddenBbox: bboxB,
    });
    const guestPrefsAfterB = await readPrefs(pageA, 'guest');
    assert.notEqual(guestPrefsAfterB?.query, queryA);
    assert.notEqual(guestPrefsAfterB?.query, queryB);
    assert.equal(guestPrefsAfterB?.bounds ?? null, null);

    console.log(
      `PASS  Explore cross-tab auth switch (${width}px) — external aborted=${blocked.length}`,
    );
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

  const riderA = await createSyntheticRider(createClient, anonKey, 'rider-a', nonce);
  const riderB = await createSyntheticRider(createClient, anonKey, 'rider-b', nonce);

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
      await runViewportCheck(browser, width, origin, riderA, riderB, nonce);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
  }
})().catch((err) => {
  console.error(`FATAL: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
