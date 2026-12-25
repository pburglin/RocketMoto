#!/usr/bin/env node
// RM-102/RM-103 Explore scale smoke test (390 & 1366).
// Runs Chrome via Playwright (on NODE_PATH) against a prebuilt local Supabase
// 10k Tucson bundle served via Vite preview (default: /tmp/rm39-local).
// Loopback-only, map tiles blocked, no credentials or external requests.
//
// Usage:
//   node scripts/test-explore-scale.cjs [--dist /tmp/rm39-local] [--port 0] [--timeout 15000]
// Env overrides:
//   RM_DIST_DIR    Path to prebuilt Vite dist dir (default: /tmp/rm39-local)
//   RM_PORT        Loopback preview port (default: 0)
//   RM_MIN_TOTAL   Minimum expected Tucson total rows (default: 10000)
//   RM_MAX_BYTES   Max allowed bytes for first-page RPC response (default: 524288)
//   RM_TIMEOUT_MS  Per-action timeout in ms (default: 15000)

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const DEFAULT_DIST = '/tmp/rm39-local';
const DEFAULT_MAX_FIRST_PAGE_BYTES = 512 * 1024;
const EXPLORE_PAGE_SIZE = 20;
const EXPLORE_MAX_PINS = 400;
const TARGET_SCROLL_COUNT = 40;
const CARD_INDEX_26 = 25;
const PREFS_KEY = 'rocketmoto:explore-prefs:v1:guest';

const VIEWPORTS = [
  { name: 'mobile', width: 390, height: 844, hasTouch: true },
  { name: 'desktop', width: 1366, height: 844, hasTouch: false },
];

function parseArgs(argv) {
  const opts = {
    distDir: process.env.RM_DIST_DIR || DEFAULT_DIST,
    port: Number.parseInt(process.env.RM_PORT || '0', 10) || 0,
    minTotal: Number.parseInt(process.env.RM_MIN_TOTAL || '10000', 10) || 10000,
    maxFirstPageBytes:
      Number.parseInt(process.env.RM_MAX_BYTES || '', 10) || DEFAULT_MAX_FIRST_PAGE_BYTES,
    timeoutMs: Number.parseInt(process.env.RM_TIMEOUT_MS || '15000', 10) || 15000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--dist' && next) {
      opts.distDir = next;
      i += 1;
    } else if (arg === '--port' && next) {
      opts.port = Number.parseInt(next, 10) || 0;
      i += 1;
    } else if (arg === '--min-total' && next) {
      opts.minTotal = Number.parseInt(next, 10) || 40;
      i += 1;
    } else if (arg === '--max-bytes' && next) {
      opts.maxFirstPageBytes = Number.parseInt(next, 10) || DEFAULT_MAX_FIRST_PAGE_BYTES;
      i += 1;
    } else if (arg === '--timeout' && next) {
      opts.timeoutMs = Number.parseInt(next, 10) || 15000;
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/test-explore-scale.cjs [--dist /tmp/rm39-local] [--port 0] [--min-total 40] [--max-bytes 524288] [--timeout 15000]',
      );
      process.exit(0);
    }
  }
  return opts;
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
}

function isTileHost(hostname) {
  const h = String(hostname || '').toLowerCase();
  return (
    h === 'tile.openstreetmap.org' ||
    h.endsWith('.tile.openstreetmap.org') ||
    h === 'basemaps.cartocdn.com' ||
    h.endsWith('.basemaps.cartocdn.com')
  );
}

function parseJsonSafe(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function collectCardIds(page) {
  return page.evaluate(() => {
    const links = document.querySelectorAll('.explore-cards-grid .route-card-media[href^="/routes/"]');
    const ids = [];
    for (const a of links) {
      const href = a.getAttribute('href') || '';
      const id = href.replace(/^\/routes\//, '').split(/[?#]/)[0];
      if (id) ids.push(id);
    }
    return ids;
  });
}

async function readScrollPositions(page) {
  return page.evaluate(() => {
    const listPane = document.querySelector('.explore-list-pane');
    return {
      windowY: window.scrollY || 0,
      listTop: listPane ? listPane.scrollTop : 0,
    };
  });
}

async function assertNoOverflow(page, label) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    dims.scrollWidth <= dims.clientWidth + 2,
    `${label}: horizontal overflow ${dims.scrollWidth} > ${dims.clientWidth}`,
  );
}

async function runViewportSmoke(browser, origin, vp, opts) {
  const tag = `[${vp.name}-${vp.width}]`;
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(opts.timeoutMs);

  const pageErrors = [];
  const consoleErrors = [];
  const badLocalResponses = [];
  const blockedExternal = [];
  let blockedTileCount = 0;
  const globalRouteFetches = [];
  const rpcCalls = [];

  page.on('pageerror', (err) => pageErrors.push(String(err?.message || err)));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    const loc = msg.location()?.url || '';
    const isExpectedBlock =
      /tile\.openstreetmap\.org|cartocdn|ERR_FAILED|ERR_ABORTED/i.test(text) ||
      isTileHost((() => { try { return new URL(loc).hostname; } catch { return ''; } })());
    if (!isExpectedBlock) consoleErrors.push(text);
  });

  await context.route('**/*', async (route) => {
    const reqUrl = route.request().url();
    if (reqUrl.startsWith('data:') || reqUrl.startsWith('blob:') || reqUrl.startsWith('about:')) {
      return route.continue();
    }
    let parsed;
    try {
      parsed = new URL(reqUrl);
    } catch {
      return route.abort();
    }
    if (!isLoopbackHost(parsed.hostname)) {
      if (isTileHost(parsed.hostname)) blockedTileCount += 1;
      else if (!['https://fonts.googleapis.com/css2', 'https://rocketwebmetrics.netlify.app/rocket-metrics.js'].includes(parsed.origin + parsed.pathname)) {
        blockedExternal.push(parsed.origin + parsed.pathname);
      }
      return route.abort();
    }
    return route.continue();
  });

  page.on('response', async (res) => {
    const rawUrl = res.url();
    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return;
    }
    if (!isLoopbackHost(parsed.hostname)) return;

    const status = res.status();
    if (status >= 400 && !rawUrl.includes('favicon')) {
      badLocalResponses.push({ status, url: parsed.pathname + parsed.search });
    }

    // Detect any unfiltered / global full-table routes fetch.
    if (parsed.pathname.endsWith('/rest/v1/routes')) {
      const req = res.request();
      const rangeHeader = req.headers()['range'] || '';
      const hasLimit = parsed.searchParams.has('limit') || rangeHeader !== '';
      let bodyLen = 0;
      let rowCount = 0;
      try {
        const buf = await res.body();
        bodyLen = buf.length;
        const json = parseJsonSafe(buf.toString('utf8'));
        if (Array.isArray(json)) rowCount = json.length;
      } catch {
        // Ignore aborted bodies.
      }
      if (!hasLimit || rowCount > 50 || bodyLen > opts.maxFirstPageBytes) {
        globalRouteFetches.push({
          url: parsed.pathname + parsed.search,
          rowCount,
          bytes: bodyLen,
        });
      }
      return;
    }

    // Record Explore RPC calls and measure exact payload bytes/rows.
    if (
      parsed.pathname.endsWith('/rest/v1/rpc/explore_routes_in_bounds') ||
      parsed.pathname.endsWith('/rest/v1/rpc/explore_routes_page')
    ) {
      const reqBody = parseJsonSafe(res.request().postData() || '');
      let bytes = 0;
      let json = null;
      try {
        const buf = await res.body();
        bytes = buf.length;
        json = parseJsonSafe(buf.toString('utf8'));
      } catch {
        // Ignore aborted bodies.
      }
      const items = Array.isArray(json?.items) ? json.items : [];
      const pins = Array.isArray(json?.pins) ? json.pins : [];
      rpcCalls.push({
        rpc: parsed.pathname.split('/').pop(),
        status,
        bytes,
        reqBody,
        itemCount: items.length,
        pinCount: pins.length,
        total: typeof json?.total === 'number' ? json.total : null,
        hasMore: typeof json?.hasMore === 'boolean' ? json.hasMore : null,
        hasRoadCache: items.some((row) => row?.details && ('roadCache' in row.details || 'roadGeometry' in row.details)),
      });
    }
  });

  try {
    // 1. Cold load /search?q=Tucson with tiles blocked.
    await page.goto(`${origin}/search?q=Tucson`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible' });
    await page.locator('.explore-cards-grid .route-card').first().waitFor({ state: 'visible' });
    await page.waitForFunction(
      () => !document.querySelector('.explore-cards-grid')?.getAttribute('aria-busy') ||
        document.querySelector('.explore-cards-grid')?.getAttribute('aria-busy') === 'false',
    );
    // Allow response listeners to finish reading RPC body.
    await page.waitForTimeout(250);

    const searchVal = await page.locator('#search-q').inputValue();
    assert.equal(searchVal, 'Tucson', `${tag}: expected #search-q="Tucson", got "${searchVal}"`);
    await assertNoOverflow(page, `${tag} cold load`);

    // 2. Assert bounded first-page RPC read, no global fetch, no roadCache bloat.
    assert.equal(
      globalRouteFetches.length,
      0,
      `${tag}: detected unbounded global /rest/v1/routes fetch: ${JSON.stringify(globalRouteFetches)}`,
    );
    assert.ok(blockedTileCount > 0, 'Map tiles must be blocked');
    assert.ok(rpcCalls.length >= 1, `${tag}: expected at least 1 Explore RPC call on cold load`);
    const firstRpc = rpcCalls[0];
    assert.equal(firstRpc.rpc, 'explore_routes_in_bounds', `${tag}: expected explore_routes_in_bounds, got ${firstRpc.rpc}`);
    assert.equal(firstRpc.status, 200, `${tag}: first RPC HTTP ${firstRpc.status}`);
    assert.equal(firstRpc.reqBody?.p_query, 'Tucson', `${tag}: first RPC p_query should be "Tucson"`);
    assert.equal(firstRpc.itemCount, EXPLORE_PAGE_SIZE, `${tag}: expected ${EXPLORE_PAGE_SIZE} items on page 1, got ${firstRpc.itemCount}`);
    assert.ok(firstRpc.pinCount <= EXPLORE_MAX_PINS, `${tag}: pins exceeded cap (${firstRpc.pinCount} > ${EXPLORE_MAX_PINS})`);
    assert.equal(firstRpc.hasRoadCache, false, `${tag}: RPC payload leaked roadCache/roadGeometry`);
    assert.ok(
      firstRpc.bytes > 0 && firstRpc.bytes <= opts.maxFirstPageBytes,
      `${tag}: first page bytes out of bounds: ${firstRpc.bytes} (max ${opts.maxFirstPageBytes})`,
    );
    assert.ok(
      typeof firstRpc.total === 'number' && firstRpc.total >= opts.minTotal,
      `${tag}: expected total >= ${opts.minTotal}, got ${firstRpc.total}`,
    );
    assert.equal(firstRpc.hasMore, true, `${tag}: expected hasMore=true for Tucson dataset`);

    const initialIds = await collectCardIds(page);
    assert.equal(initialIds.length, EXPLORE_PAGE_SIZE, `${tag}: expected ${EXPLORE_PAGE_SIZE} initial cards`);
    assert.equal(new Set(initialIds).size, initialIds.length, `${tag}: duplicate route IDs on page 1`);

    console.log(
      `${tag} cold load OK: rpc=${firstRpc.rpc} bytes=${firstRpc.bytes} rows=${firstRpc.itemCount} pins=${firstRpc.pinCount} total=${firstRpc.total} tilesBlocked=${blockedTileCount}`,
    );

    // 3. Verify mobile sheet controls (390) vs desktop split layout (1366).
    const viewToggle = page.locator('[aria-label="Explore view mode"]');
    if (vp.name === 'mobile') {
      await page.locator('.explore-mobile-sheet-host').waitFor({ state: 'visible' });
      const sheetGroup = page.locator('[aria-label="Sheet size"]');
      await sheetGroup.getByRole('button', { name: /^Map$/ }).click();
      assert.equal(await page.locator('.explore-list-pane.sheet-collapsed').count(), 1, `${tag}: sheet did not collapse`);
      await sheetGroup.getByRole('button', { name: /^List$/ }).click();
      assert.equal(await page.locator('.explore-list-pane.sheet-expanded').count(), 1, `${tag}: sheet did not expand`);
      await assertNoOverflow(page, `${tag} mobile sheet expanded`);
      await sheetGroup.getByRole('button', { name: 'Half' }).click();
    } else {
      assert.equal(
        await viewToggle.getByRole('button', { name: /^Split$/ }).getAttribute('aria-pressed'),
        'true',
        `${tag}: expected Split view active on desktop`,
      );
      await page.locator('.explore-map-frame').waitFor({ state: 'visible' });
      await page.locator('.explore-list-pane').waitFor({ state: 'visible' });
      const [mapBox, listBox] = await Promise.all([
        page.locator('.explore-map-frame').boundingBox(),
        page.locator('.explore-list-pane').boundingBox(),
      ]);
      assert.ok(mapBox && listBox && mapBox.width > 200 && listBox.width > 200, `${tag}: desktop split panes missing width`);
      assert.ok(Math.abs(mapBox.y - listBox.y) < 120, `${tag}: expected side-by-side split layout on desktop`);
    }

    // 4. Scroll to load at least 40 unique cards.
    const rpcCountBeforeScroll = rpcCalls.length;
    await page.locator('.explore-cards-grid .route-card').nth(EXPLORE_PAGE_SIZE - 1).scrollIntoViewIfNeeded();
    await page.waitForFunction(
      (min) => document.querySelectorAll('.explore-cards-grid .route-card').length >= min,
      TARGET_SCROLL_COUNT,
    );
    await page.waitForFunction(
      () => document.querySelector('.explore-cards-grid')?.getAttribute('aria-busy') === 'false',
    );
    await page.waitForTimeout(200);

    const loadedIds = await collectCardIds(page);
    const uniqueLoaded = new Set(loadedIds);
    assert.ok(loadedIds.length >= TARGET_SCROLL_COUNT, `${tag}: expected >= ${TARGET_SCROLL_COUNT} cards, got ${loadedIds.length}`);
    assert.equal(uniqueLoaded.size, loadedIds.length, `${tag}: duplicate route IDs after scroll (${loadedIds.length} vs ${uniqueLoaded.size} unique)`);
    assert.ok(
      rpcCalls.slice(rpcCountBeforeScroll).some((c) => c.reqBody?.p_offset === EXPLORE_PAGE_SIZE),
      `${tag}: expected second page RPC with p_offset=${EXPLORE_PAGE_SIZE}`,
    );

    console.log(`${tag} scroll OK: ${loadedIds.length} unique cards loaded`);

    // 5. Open card 26 and verify Back restores query, count, scroll positions, and focus.
    const card26Slot = page.locator('.explore-card-slot').nth(CARD_INDEX_26);
    await card26Slot.scrollIntoViewIfNeeded();
    await page.waitForTimeout(150);

    const card26Link = card26Slot.locator('.route-card-media[href^="/routes/"]').first();
    const card26Href = await card26Link.getAttribute('href');
    assert.ok(card26Href && card26Href.startsWith('/routes/'), `${tag}: invalid card 26 href "${card26Href}"`);
    const card26Id = card26Href.replace(/^\/routes\//, '').split(/[?#]/)[0];
    assert.equal(card26Id, loadedIds[CARD_INDEX_26], `${tag}: card 26 ID mismatch`);

    // Playwright can reposition the link before dispatching a click. Capture the actual departure position.
    await card26Link.evaluate(link => link.addEventListener('click', () => {
      sessionStorage.setItem('test:explore-departure', JSON.stringify({
        windowY: window.scrollY, listTop: document.querySelector('.explore-list-pane').scrollTop,
      }));
    }, { once: true }));
    await card26Link.click();
    const beforeScroll = await page.evaluate(() => JSON.parse(sessionStorage.getItem('test:explore-departure')));
    assert.ok(
      beforeScroll.windowY > 0 || beforeScroll.listTop > 0,
      `${tag}: expected non-zero scroll position before opening card 26 (${JSON.stringify(beforeScroll)})`,
    );

    await page.waitForURL(new RegExp(`/routes/${card26Id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[/?#]|$)`));
    await page.locator('h1.hero-title').waitFor({ state: 'visible' });

    await page.goBack({ waitUntil: 'domcontentloaded' });
    await page.waitForURL(/\/search/);
    await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible' });
    await page.waitForFunction(
      (min) => document.querySelectorAll('.explore-cards-grid .route-card').length >= min,
      TARGET_SCROLL_COUNT,
    );
    await page.waitForTimeout(350);

    const restoredQuery = await page.locator('#search-q').inputValue();
    assert.equal(restoredQuery, 'Tucson', `${tag}: Back did not restore query="Tucson" (got "${restoredQuery}")`);
    assert.ok(new URL(page.url()).searchParams.get('q') === 'Tucson', `${tag}: Back URL missing q=Tucson`);

    const afterIds = await collectCardIds(page);
    assert.ok(afterIds.length >= TARGET_SCROLL_COUNT, `${tag}: Back did not restore ${TARGET_SCROLL_COUNT}+ cards (${afterIds.length})`);
    assert.equal(new Set(afterIds).size, afterIds.length, `${tag}: duplicate IDs after Back`);
    assert.equal(afterIds[CARD_INDEX_26], card26Id, `${tag}: card 26 shifted after Back`);

    const afterScroll = await readScrollPositions(page);
    if (vp.name === 'mobile') assert.ok(beforeScroll.listTop > 100, 'Expected nested sheet scroll');
    if (beforeScroll.windowY > 100) {
      assert.ok(
        Math.abs(afterScroll.windowY - beforeScroll.windowY) <= 2,
        `${tag}: windowY not restored (before=${beforeScroll.windowY}, after=${afterScroll.windowY})`,
      );
    }
    if (beforeScroll.listTop > 100) {
      assert.ok(
        Math.abs(afterScroll.listTop - beforeScroll.listTop) <= 2,
        `${tag}: listTop not restored (before=${beforeScroll.listTop}, after=${afterScroll.listTop})`,
      );
    }

    const focusInfo = await page.evaluate(() => {
      const el = document.activeElement;
      const slot = el?.closest?.('.explore-card-slot');
      return {
        tag: el?.tagName || '',
        href: el?.getAttribute?.('href') || '',
        hasSlot: Boolean(slot),
      };
    });
    assert.ok(
      focusInfo.tag === 'A' && focusInfo.hasSlot && focusInfo.href === card26Href,
      `${tag}: Back did not restore focus to card 26 link (expected ${card26Href}, got ${JSON.stringify(focusInfo)})`,
    );

    console.log(
      `${tag} Back restore OK: card26=${card26Id} windowY=${beforeScroll.windowY}->${afterScroll.windowY} listTop=${beforeScroll.listTop}->${afterScroll.listTop} focus=${focusInfo.href}`,
    );

    // 6. Keyboard pan on map -> Search this area -> bbox URL & persisted bounds.
    if (vp.name === 'mobile') {
      await page.locator('[aria-label="Sheet size"]').getByRole('button', { name: /^Map$/ }).click();
      assert.equal(await page.locator('.explore-list-pane.sheet-collapsed').count(), 1, `${tag}: failed to show map sheet`);
    }
    const mapContainer = page.locator('.leaflet-container');
    await mapContainer.waitFor({ state: 'visible' });
    await mapContainer.focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowDown');

    const searchAreaBtn = page.getByRole('button', { name: 'Search this area', exact: true });
    await searchAreaBtn.waitFor({ state: 'visible' });

    const rpcCountBeforeArea = rpcCalls.length;
    await searchAreaBtn.click();
    await page.waitForURL((u) => u.searchParams.has('bbox'));
    await page.locator('.explore-active-area-pill').waitFor({ state: 'visible' });
    await page.waitForFunction(
      () => document.querySelector('.explore-cards-grid')?.getAttribute('aria-busy') !== 'true',
    );
    await page.waitForTimeout(250);

    const areaRpc = rpcCalls.slice(rpcCountBeforeArea).find(
      (c) =>
        typeof c.reqBody?.p_south === 'number' &&
        typeof c.reqBody?.p_west === 'number' &&
        typeof c.reqBody?.p_north === 'number' &&
        typeof c.reqBody?.p_east === 'number',
    );
    assert.ok(areaRpc, `${tag}: Search this area did not issue bounded explore_routes_in_bounds RPC`);

    const savedPrefs = await page.evaluate((key) => {
      const raw = window.localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    }, PREFS_KEY);
    assert.ok(savedPrefs?.bounds, `${tag}: expected persisted bounds in ${PREFS_KEY}`);
    assert.ok(
      Number.isFinite(savedPrefs.bounds.south) &&
      Number.isFinite(savedPrefs.bounds.west) &&
      Number.isFinite(savedPrefs.bounds.north) &&
      Number.isFinite(savedPrefs.bounds.east) &&
      savedPrefs.bounds.north > savedPrefs.bounds.south,
      `${tag}: persisted bounds invalid: ${JSON.stringify(savedPrefs.bounds)}`,
    );
    assert.ok(savedPrefs?.mapCenter, `${tag}: expected persisted mapCenter in ${PREFS_KEY}`);

    // Reload /search?q=Tucson and verify bounds persist in URL and UI.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible' });
    await page.locator('.explore-active-area-pill').waitFor({ state: 'visible' });
    assert.ok(new URL(page.url()).searchParams.has('bbox'), `${tag}: bbox missing after reload`);

    console.log(
      `${tag} area & persistence OK: bbox=${new URL(page.url()).searchParams.get('bbox')} areaRpcTotal=${areaRpc.total}`,
    );

    // A click past both the 200-card restore cap and 400-pin map cap.
    // Start with the persisted area, exercising the spatial result order on Back.
    const areaUrl = new URL(page.url());
    if (vp.name === 'mobile') {
      await page.locator('[aria-label="Sheet size"]').getByRole('button', {name:'Half'}).click();
    }
    const slots = page.locator('.explore-card-slot');
    const reach = 440;
    for (let i = 20; i < reach; i += 20) {
      await slots.nth(i - 1).scrollIntoViewIfNeeded();
      await slots.nth(i).waitFor({ state:'attached' });
    }
    await slots.nth(reach - 1).waitFor({ state:'attached' });
    const all = await collectCardIds(page);
    assert.equal(new Set(all).size,all.length,'Repeated page in deep results');
    const index = 405;
    const slot = slots.nth(index);
    const media = slot.locator('a.route-card-media');
    const deepHref = await media.getAttribute('href');
    await slot.locator('.explore-card-locate-btn').click();
    await page.locator('.explore-pin-preview a[href="' + deepHref + '"]').waitFor();
    await media.evaluate(el => el.scrollIntoView({block:'center',behavior:'instant'}));
    await media.focus();
    const topAtClick = (await media.boundingBox()).y;
    await page.keyboard.press('Enter');
    await page.waitForURL(url=>url.pathname===deepHref);
    await page.locator('h1.hero-title').waitFor();
    const beforeBack=rpcCalls.length;
    await page.goBack();
    const activeLink=page.locator('.explore-card-slot a.route-card-media:focus');
    await activeLink.waitFor();
    assert.equal(await activeLink.getAttribute('href'),deepHref);
    assert.equal(new URL(page.url()).searchParams.get('bbox'),areaUrl.searchParams.get('bbox'));
    const topOnReturn=(await activeLink.boundingBox()).y;
    assert.ok(Math.abs(topOnReturn-topAtClick)<5, 'Selected card shifted '+topAtClick+' -> '+topOnReturn);
    assert.ok(rpcCalls.length-beforeBack<=3, 'Back should request at most three pages');
    const restored = await collectCardIds(page);
    assert.ok(restored.length<=60);
    const first = all.indexOf(restored[0]);
    assert.deepEqual(restored,all.slice(first,first+restored.length));
    await page.getByRole('button',{name:/earlier routes/i}).click();
    await slots.nth(restored.length).waitFor({state:'attached'});
    assert.deepEqual((await collectCardIds(page)).slice(0,20),all.slice(first-20,first));
    console.log(tag,'deep Back: card 406, bbox, keyboard, earlier page and pin passed');

    // 7. Final safety/error checks.
    assert.equal(pageErrors.length, 0, `${tag}: page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `${tag}: console errors: ${consoleErrors.join('; ')}`);
    assert.equal(badLocalResponses.length, 0, `${tag}: local HTTP >= 400: ${JSON.stringify(badLocalResponses)}`);
    assert.equal(blockedExternal.length, 0, `${tag}: unexpected external requests blocked: ${blockedExternal.join(', ')}`);
  } finally {
    await context.close();
  }
}

(async () => {
  const opts = parseArgs(process.argv.slice(2));
  const distDir = path.resolve(opts.distDir);
  assert.ok(
    fs.existsSync(path.join(distDir, 'index.html')),
    `Prebuilt dist not found at ${distDir} (missing index.html). Override with --dist or RM_DIST_DIR.`,
  );

  const { preview } = await import('vite');
  let server;
  let browser;
  try {
    server = await preview({
      configFile: false,
      build: { outDir: distDir },
      preview: { host: '127.0.0.1', port: opts.port, strictPort: opts.port !== 0 },
    });
    const addr = server.httpServer.address();
    const origin = `http://127.0.0.1:${addr.port}`;
    browser = await chromium.launch({ channel: 'chrome', headless: true });

    console.log(`Explore scale smoke: ${origin} (dist=${distDir})`);
    for (const vp of VIEWPORTS) {
      await runViewportSmoke(browser, origin, vp, opts);
    }
    console.log('ALL Explore scale smoke checks passed (390 and 1366).');
  } finally {
    await browser?.close();
    server?.httpServer.close();
  }
})();
