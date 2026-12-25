// RM-106. Run with Chrome installed and Playwright on NODE_PATH.
// Build an isolated demo and intercept every external request.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function checkSwitch(browser, width, origin) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    window.callbacks = [];
    Object.defineProperty(navigator, 'geolocation', {
      value: { getCurrentPosition: (yes, no) => window.callbacks.push({ yes, no }) },
    });
  });
  let response = Promise.withResolvers();
  const address = 'Synthetic late address';
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    if (url.searchParams.get('q') !== address) return route.abort();
    await response.promise;
    return route.fulfill({ json: [{ display_name: 'STALE ADDRESS', lat: '42', lon: '-100' }] });
  });

  await page.goto(origin);
  const input = page.getByLabel('Set starting city or ZIP code');
  const search = page.getByLabel('Search routes', { exact: true });
  const button = name => page.getByRole('button', { name, exact: true });
  const switchTo = async index => {
    await button('Switch demo rider').click();
    await page.getByRole('menuitem').nth(index).click();
  };
  const manual = async () => {
    await input.fill('36.1234,-113.5678');
    await button('Set').click();
    assert.match(await input.getAttribute('placeholder'), /36.123/);
  };
  const request = async () => {
    await page.locator('form').getByRole('button', { name: 'Near me', exact: true }).click();
    return page.evaluate(() => window.callbacks.length - 1);
  };
  const deliver = async id => {
    await page.evaluate(i => window.callbacks[i].yes({
      coords: { latitude: 45, longitude: -100 },
    }), id);
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
  };

  await switchTo(0);
  const pending = await request();
  await manual();
  await deliver(pending);
  assert.match(await input.getAttribute('placeholder'), /36.123/);

  await search.fill('private search');
  await input.fill(address);
  const started = page.waitForRequest(r => new URL(r.url()).searchParams.get('q') === address);
  await button('Set').click();
  await started;
  await switchTo(1);
  response.resolve();
  await page.waitForLoadState('networkidle');
  assert.equal(await input.inputValue(), '');
  assert.equal(await search.inputValue(), '');
  assert.doesNotMatch(await input.getAttribute('placeholder'), /36.123|STALE/);
  assert.doesNotMatch(await page.locator('body').innerText(), /36.123|STALE/);

  const late = await request();
  await button('Switch demo rider').click();
  await page.getByRole('menuitem', { name: 'Browse as guest' }).click();
  await deliver(late);
  assert.doesNotMatch(await input.getAttribute('placeholder'), /GPS|STALE|36.123/);
  assert.equal(await page.evaluate(() => window.callbacks.length), late + 1,
    'sign-out should not issue another GPS request');
  const guest = await request();
  await page.evaluate(i => window.callbacks[i].no({ code: 1 }), guest);
  await page.getByText(/Location permission denied/).first().waitFor();
  await manual();
  assert.equal(await page.getByText(/Location permission denied/).count(), 0);
  await page.goto(origin + '/search');
  await button('Switch demo rider').click();
  await page.getByRole('menuitem', { name: 'Browse as guest' }).click();
  const near = page.locator('.explore-origin-row').getByRole('button', { name: 'Near me' });
  const countGps = () => page.evaluate(() => window.callbacks.length);
  await near.click();
  await deliver((await countGps()) - 1);
  await switchTo(0);
  const query = page.getByPlaceholder('Route name, region, keyword...');
  await query.fill('private rider query');
  await page.waitForLoadState('networkidle');
  const before = await countGps();
  await button('Switch demo rider').click();
  await page.getByRole('menuitem', { name: 'Browse as guest' }).click();
  await page.waitForLoadState('networkidle');
  assert.equal(await query.inputValue(), '');
  assert.equal(await countGps(), before, 'guest Near me must not replay on sign-out');
  await near.click();
  assert.equal(await countGps(), before + 1);
  await deliver(before);
  const mode = page.getByRole('group', { name: 'Explore view mode' });
  await mode.getByText('List', {exact:true}).click();
  await mode.getByText('Map', {exact:true}).click();
  await page.locator('.leaflet-control-zoom-in').click();
  await page.getByText('Search this area', {exact:true}).waitFor();
  const guestMap = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem('rocketmoto:explore-prefs:v1:guest')));
  assert.equal((await guestMap()).mapCenter, null, 'zoom must not save GPS center');
  await page.getByText('Search this area', { exact: true }).click();
  await page.getByText('Map area filter').first().waitFor();
  assert.equal((await guestMap()).bounds, null);
  assert.equal(new URL(page.url()).searchParams.has('bbox'), false);
  await button('Clear area').click();
  await page.locator('.leaflet-container').press('ArrowRight');
  await page.getByText('Search this area', { exact: true }).click();
  await page.waitForURL(url => url.searchParams.has('bbox'));
  assert.ok((await guestMap()).mapCenter);
  assert.ok((await guestMap()).bounds);
  await button('Clear area').click();
  await mode.getByText('List', { exact: true }).click();

  response = Promise.withResolvers();
  const field = page.getByLabel('Set origin city, ZIP, or coordinates');
  await field.fill(address);
  const lookup = page.waitForRequest(r => new URL(r.url()).searchParams.get('q') === address);
  await button('Apply origin').click();
  await lookup;
  await field.fill('Preserve this edit');
  response.resolve();
  await page.waitForLoadState('networkidle');
  assert.equal(await field.inputValue(), 'Preserve this edit');
  assert.doesNotMatch(await page.locator('body').innerText(), /STALE/);
  await page.close();
  console.log('Home and Explore location and rider switch checks passed at', width);
}

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-switch-'));
  let server, browser;
  try {
    await build({
      define: {
        'import.meta.env.VITE_SUPABASE_URL': '""',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
        'import.meta.env.VITE_LOCAL_DEMO': '"true"',
      },
      build: { outDir, emptyOutDir: true }, logLevel: 'error',
    });
    server = await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ channel: 'chrome' });
    const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
    for (const width of [390, 1366]) await checkSwitch(browser, width, origin);
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
