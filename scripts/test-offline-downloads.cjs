// Run with Playwright on NODE_PATH, local Chrome and Playwright WebKit.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

async function check(preview, outDir, engine, width) {
  const server = await preview({
    configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 },
  });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  const stopServer = () => new Promise(resolve => server.httpServer.close(resolve));
  let ctx;
  try {
    ctx = await engine.launchPersistentContext('', {
      ...(engine === chromium ? {
        channel: 'chrome',
        args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
      } : {}),
      viewport: { width, height: 844 },
      acceptDownloads: true,
    });
    ctx.setDefaultTimeout(10000);
    await ctx.route('**/*', route => {
      const url = new URL(route.request().url());
      return url.origin === origin || url.protocol === 'data:' ? route.continue() : route.abort();
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const button = name => page.getByRole('button', { name, exact: true });
    const account = button('Switch demo rider');
    const menu = page.getByRole('menu');
    const heading = page.getByRole('heading', { name: 'Offline content', level: 1, exact: true });
    const list = page.locator('#offline-packs-container');
    const card = list.getByRole('article').filter({ hasText: 'Yarnell Hill (AZ-89)' });
    const action = name => card.getByRole('button', { name, exact: true });
    await page.goto(origin + '/routes/yarnell-hill');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await account.click();
    await menu.getByRole('menuitem', { name: /Maya Ortega/ }).click();
    await page.getByText('Offline & Ride Mode', { exact: true }).click();
    await page.getByText('Offline page ready', { exact: true }).waitFor();
    await page.getByText('Download offline package', { exact: true }).click();
    await page.getByText('Update offline package', { exact: true }).waitFor();
    await account.click();
    const link = menu.getByRole('menuitem', { name: 'Offline content', exact: true });
    assert.equal(await link.evaluate(el => el.tagName), 'A');
    assert.equal(await link.getAttribute('href'), '/offline.html#downloads');
    await link.click();
    await page.waitForURL(origin + '/offline.html#downloads');
    await heading.waitFor();
    await card.waitFor();
    await action('Delete').click();
    await card.getByText('Delete "Yarnell Hill (AZ-89)" from this browser?', { exact: true }).waitFor();
    await action('Cancel').click();
    await action('Confirm delete').waitFor({ state: 'detached' });
    await card.waitFor();

    // A responding development server would mask a missing service worker fallback.
    await ctx.setOffline(true);
    await stopServer();
    const reloadOffline = async () => {
      const response = await page.reload();
      assert.ok(response?.fromServiceWorker());
      assert.equal(await page.evaluate(() => navigator.onLine), false);
      await heading.waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    };
    await reloadOffline();
    const download = page.waitForEvent('download');
    await action('Download GPX').click();
    const file = await download;
    assert.match(file.suggestedFilename(), /\.gpx$/i);
    const xml = readFileSync(await file.path(), 'utf8');
    const points = [...xml.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g)].map(m => [+m[1], +m[2]]);
    assert.deepEqual(points, [
      [33.9686, -112.7296], [34.0835, -112.8455], [34.1604, -112.852],
      [34.1972, -112.7903], [34.2226, -112.7478], [34.2742, -112.7105],
    ]);
    await action('Open Ride Mode').click();
    await page.locator('#ride-mode-panel').waitFor();
    assert.equal(await page.locator('#ride-route-title').textContent(), 'Yarnell Hill (AZ-89)');
    assert.match(await page.locator('#ride-status-title').innerText(), /GPS is off/i);
    await button('Close Ride Mode').click();
    await action('Delete').click();
    await action('Confirm delete').click();
    const empty = list.getByText(/No rides saved in this browser profile/i);
    await empty.waitFor();
    await reloadOffline();
    await empty.waitFor();
    assert.equal(await list.getByRole('article').count(), 0);
    assert.deepEqual(errors, []);
    console.log(engine === chromium ? 'Chrome' : 'WebKit', width, 'Offline content passed');
  } finally {
    await ctx?.close();
    if (server.httpServer.listening) await stopServer();
  }
}

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-downloads-'));
  try {
    await build({
      define: {
        'import.meta.env.VITE_SUPABASE_URL': '""',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
        'import.meta.env.VITE_LOCAL_DEMO': '"true"',
      },
      build: { outDir }, logLevel: 'error',
    });
    for (const engine of [chromium, webkit]) {
      for (const width of [390, 1366]) await check(preview, outDir, engine, width);
    }
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
})();
