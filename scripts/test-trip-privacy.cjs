// Run with Playwright on NODE_PATH and local Chrome. No live service requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-trips-'));
  let server, browser;
  try {
    await build({
      // Apply a fictional direction restriction only to the temporary demo rides.
      plugins: [{
        name: 'one-way-trip-fixture',
        enforce: 'pre',
        transform(code, id) {
          if (!id.endsWith('/src/data/seed.ts')) return;
          return code.replaceAll('stageNumber:', "direction: 'one_way', stageNumber:");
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
      const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
      page.setDefaultTimeout(6000);
      await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
      await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/my-list?tab=trips');
      const button = name => page.getByRole('button', { name, exact: true });
      await button('Switch demo rider').click();
      await page.getByRole('menuitem').first().click();
      const create = async name => {
        await page.getByLabel('New trip name').fill(name);
        await button('New trip').click();
      };
      await create('First trip');
      const flags = page.getByRole('checkbox', { name: /include.*private/i });
      assert.equal(await flags.count(), 2);
      for (const flag of await flags.all()) await flag.check();
      await create('Range rehearsal');
      for (const flag of await flags.all()) assert.equal(await flag.isChecked(), false);
      await page.locator('#trip-private-note').fill('owner-only-marker');
      for (const index of [1, 2]) {
        await page.getByLabel('Add route to Day 1').selectOption({ index });
        await button('Add ride').click();
      }
      await page.locator('select[id^="stop-kind-"]').selectOption('fuel');
      await page.locator('input[id^="stop-label-"]').fill('Ridge station');
      const placement = page.locator('select[id^="fuel-placement-"]').last();
      await placement.selectOption({ index: 2 });
      await button('Add stop').click();
      const verifyGpx = async () => {
        const download = page.waitForEvent('download');
        await button('Export GPX').click();
        const xml = readFileSync(await (await download).path(), 'utf8');
        assert.doesNotMatch(xml, /owner-only-marker/);
        assert.match(xml, /Ridge station/);
        const rides = xml.match(/<trk>[\s\S]*?<\/trk>/g) || [];
        assert.equal(rides.filter(track => /one-way/i.test(track)).length, 2);
        assert.ok((xml.match(/<trk>/g) ?? []).length >= 2);
      };
      await verifyGpx();
      const share = async () => {
        await button('Create share link & QR').click();
        return page.getByLabel('Generated share URL').inputValue();
      };
      const revoked = await share();
      await button('Revoke').click();
      await page.getByLabel('Generated share URL').waitFor({ state: 'hidden' });
      const available = await share();
      const navigate = url => page.evaluate(value => {
        history.pushState({}, '', value);
        dispatchEvent(new PopStateEvent('popstate'));
      }, url);
      await navigate(available);
      const recipient = page.getByRole('region', { name: 'Shared motorcycle trip itinerary' });
      await recipient.getByText('Ridge station', { exact: true }).waitFor();
      assert.doesNotMatch(await recipient.innerText(), /owner-only-marker/);
      assert.match(await recipient.locator('.trip-fuel-placement').innerText(), /start of Ride 2/i);
      await verifyGpx();
      await navigate(revoked);
      await page.getByText('Shared trip unavailable', { exact: true }).waitFor();
      assert.equal(await recipient.count(), 0);
      await page.close();
      console.log('Trip fuel, notes and revocation passed at', width);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
