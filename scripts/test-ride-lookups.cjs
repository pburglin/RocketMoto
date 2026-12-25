// Run with Playwright on NODE_PATH and local Chrome. No live service requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-lookups-'));
  let server, browser;
  try {
    await build({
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
      let release;
      const delay = new Promise(resolve => { release = resolve; });
      let started;
      const request = new Promise(resolve => { started = resolve; });
      let count = 0;
      let holdForecast = false;
      let releaseForecast;
      const delayedForecast = new Promise(resolve => { releaseForecast = resolve; });
      await page.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname === '127.0.0.1') return route.continue();
        if (url.hostname === 'overpass-api.de') {
          const name = ++count === 1 ? 'Old Fuel' : 'Current Fuel';
          if (count === 1) {
            started();
            await delay;
          }
          return route.fulfill({ json: { elements: [
            { type: 'node', id: 1, lat: 33.9686, lon: -112.7296, tags: { amenity: 'fuel', name } },
          ] } });
        }
        if (url.hostname === 'api.open-meteo.com') {
          if (holdForecast) await delayedForecast;
          const time = Array.from({ length: 48 }, (_, i) => new Date(Date.now() + (i - 4) * 3600000).toISOString());
          return route.fulfill({ json: { hourly: { time, temperature_2m: time.map(() => 22) } } });
        }
        return route.abort();
      });
      await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/routes/yarnell-hill');
      await page.getByRole('tab', { name: /Fuel, stops/ }).click();
      await page.locator('#re-manual-range').fill('200');
      await page.getByText(/20% reserve/).first().waitFor();
      const load = page.getByRole('button', { name: 'Load selected stops' });
      await load.click();
      await Promise.race([request, page.waitForTimeout(3000).then(() => { throw Error('Missing stop request'); })]);
      await page.getByRole('button', { name: 'Rest', exact: true }).click();
      await load.click();
      await page.getByText('Current Fuel', { exact: true }).first().waitFor();
      const late = page.waitForResponse(/overpass-api/);
      release();
      await late;
      const weather = page.getByRole('button', { name: 'Load forecast along ride' });
      await weather.click();
      const stamp = page.getByText(/Forecast fetched/);
      await stamp.waitFor();
      const departure = page.locator('#re-departure');
      const original = await departure.inputValue();
      await departure.fill('');
      await stamp.waitFor({ state: 'hidden' });
      assert.ok(await weather.isDisabled());
      await departure.fill(original);
      holdForecast = true;
      const pending = page.waitForRequest(/api.open-meteo/);
      await weather.click();
      await pending;
      await departure.fill('');
      // Service requests run in sequence. Wait for all four old checkpoints.
      let replies = 0;
      const finished = page.waitForResponse(response =>
        response.url().includes('api.open-meteo.com') && ++replies === 4);
      releaseForecast();
      await (await finished).finished();
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      assert.equal(await stamp.count(), 0);
      assert.ok(await page.getByText('Current Fuel', { exact: true }).first().isVisible());
      assert.equal(await page.getByText('Old Fuel', { exact: true }).count(), 0);
      await page.close();
      console.log('Ride lookup changes passed at', width);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
