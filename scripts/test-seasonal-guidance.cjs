// Run with Playwright on NODE_PATH and local Chrome. No live service requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

// Only identifiers and titles change in the disposable demo. Geometry stays synthetic.
const cases = [
  ['yarnell-hill', 'Yarnell Hill (AZ-89)', '4f2af487-c445-41b5-9c79-90ba19aa19e1', 'Grand Canyon North Rim (AZ-67)', 'May 15, 2027'],
  ['bartlett-lake', 'Bartlett Lake Road', '2045e686-04fb-4856-97f2-3c8fb12c82ac', 'Swift Trail (Mount Graham)', 'Shannon Campground'],
];

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-guidance-'));
  let server, browser;
  try {
    await build({
      plugins: [{
        name: 'seasonal-guidance-fixtures',
        enforce: 'pre',
        transform(source, id) {
          if (!id.endsWith('/src/data/seed.ts')) return;
          for (const [oldId, oldName, routeId, title] of cases) {
            source = source.replaceAll(oldId, routeId).replaceAll(oldName, title);
          }
          return source;
        },
      }],
      define: {
        'import.meta.env.VITE_SUPABASE_URL': '""',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
        'import.meta.env.VITE_LOCAL_DEMO': '"true"',
      }, build: { outDir }, logLevel: 'error',
    });
    server = await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ channel: 'chrome' });
    for (const width of [390, 1366]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: "allow" });
      page.setDefaultTimeout(6000);
      const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
      await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
      for (const [, , id, , marker] of cases) {
        await page.goto(origin + '/routes/' + id);
        await page.getByText(marker).first().waitFor();
        await page.getByRole('link', { name: 'ADOT seasonal closure schedule' }).waitFor();
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await page.getByText('Offline & Ride Mode', { exact: true }).click();
        await page.getByText('Download offline package', { exact: true }).click();
        await page.getByText('Update offline package', { exact: true }).waitFor();
      }
      await page.unrouteAll();
      await page.context().setOffline(true);
      const response = await page.goto(origin + '/offline.html');
      assert.ok(response.fromServiceWorker());
      for (const [, , , title, marker] of cases) {
        const card = page.locator('.pack-card').filter({ hasText: title });
        await card.waitFor();
        assert.equal((await card.innerText()).split(marker).length, 2);
        await card.getByRole('button', { name: 'Open Ride Mode' }).click();
        await page.locator('#ride-mode-panel').getByText(marker).first().waitFor();
      }
      await page.close();
      console.log('Seasonal guidance in details, saved cards and offline Ride Mode passed at', width);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
