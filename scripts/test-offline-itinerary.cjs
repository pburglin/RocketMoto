// RM-301. Run with Chrome and Playwright on NODE_PATH. Uses a disposable local demo and mocked Overpass.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

// Mock Overpass elements anchored on Yarnell Hill (AZ-89) seed waypoints:
//   [0] 33.9686, -112.7296 (Start, Wickenburg)
//   [1] 34.0835, -112.8455 (Desert Pullout Rest)
//   [2] 34.1604, -112.8520 (Congress Fuel Stop)
//   [3] 34.1972, -112.7903 (Summit Cafe)
//   [5] 34.2742, -112.7105 (Finish)
const MOCK_ELEMENTS = {
  fuel: {
    type: 'node',
    id: 101,
    lat: 34.16041,
    lon: -112.852,
    tags: { amenity: 'fuel', name: 'Congress Fuel Stop' },
  },
  rest: {
    type: 'node',
    id: 201,
    lat: 34.0835,
    lon: -112.8455,
    tags: { highway: 'rest_area', name: 'Desert Pullout Rest' },
  },
  services: {
    type: 'node',
    id: 301,
    lat: 34.1972,
    lon: -112.7903,
    tags: { amenity: 'cafe', name: 'Summit Cafe' },
  },
};

function parseRequestedLayers(postData) {
  const params = new URLSearchParams(postData || '');
  const query = params.get('data') || '';
  const requested = [];
  if (query.includes('"amenity"="fuel"')) requested.push('fuel');
  if (query.includes('"highway"="rest_area"')) requested.push('rest');
  if (query.includes('"amenity"="cafe"')) requested.push('services');
  return requested;
}

async function launch(profile, width, offline) {
  const ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chrome',
    viewport: { width, height: 844 },
    offline,
    args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  });
  ctx.setDefaultTimeout(8000);
  return ctx;
}

async function readItineraryVisits(itineraryRegion) {
  return itineraryRegion.locator('table.ci-table tbody tr').evaluateAll((rows) => {
    const visits = [];
    for (const row of rows) {
      if (row.classList.contains('ci-row-anchor') || row.classList.contains('ci-row-empty')) continue;
      const name = row.querySelector('.ci-stop-name')?.textContent?.trim() || '';
      if (name) visits.push(name);
    }
    return visits;
  });
}

(async () => {
  const { build, preview } = await import('vite');
  const temp = mkdtempSync(join(tmpdir(), 'rocketmoto-offline-itinerary-'));
  const outDir = join(temp, 'build');
  let server;
  let ctx;

  try {
    await build({
      define: {
        'import.meta.env.VITE_SUPABASE_URL': '""',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
        'import.meta.env.VITE_LOCAL_DEMO': '"true"',
      },
      build: { outDir },
      logLevel: 'error',
    });

    for (const width of [390, 1366]) {
      const profile = join(temp, String(width));
      server = await preview({
        configFile: false,
        build: { outDir },
        preview: { host: '127.0.0.1', port: 0 },
      });
      const url = `http://127.0.0.1:${server.httpServer.address().port}/routes/yarnell-hill`;

      ctx = await launch(profile, width, false);
      const page = await ctx.newPage();

      await page.route('**/*', async (route) => {
        const reqUrl = new URL(route.request().url());
        if (reqUrl.hostname === '127.0.0.1') {
          return route.continue();
        }
        if (reqUrl.hostname === 'overpass-api.de') {
          const requested = parseRequestedLayers(route.request().postData());
          const elements = requested.map((layer) => MOCK_ELEMENTS[layer]).filter(Boolean);
          return route.fulfill({ json: { elements } });
        }
        return route.abort();
      });

      const assertNoOverflow = async (targetPage, label) => {
        assert.ok(
          await targetPage.evaluate(() => document.body.scrollWidth <= innerWidth),
          `Horizontal overflow detected (${label}) at width ${width}`,
        );
      };

      await page.goto(url);
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);

      // Open Fuel, stops & weather tab and load 3 mocked stops (Fuel, Rest, Services).
      const toolkit = page.locator('section.re-root');
      await toolkit.waitFor();
      await toolkit.getByRole('tab', { name: /Fuel, stops & weather/i }).click();
      const fuelPanel = toolkit.getByRole('tabpanel', { name: /Fuel, stops and weather/i });
      await fuelPanel.waitFor();

      await fuelPanel.getByRole('button', { name: /corridor map/i }).click();
      const mapRegion = fuelPanel.getByRole('region', { name: 'Route corridor map with stops and services' });
      await mapRegion.waitFor();
      await mapRegion.locator('.rm-corridor-pin--fuel').waitFor();
      await mapRegion.locator('.rm-corridor-pin--rest').waitFor();

      await fuelPanel.getByRole('button', { name: 'Services', exact: true }).click();
      await mapRegion.locator('.rm-corridor-pin--services').waitFor();

      const itineraryRegion = fuelPanel.getByRole('region', { name: 'Corridor itinerary' });
      await itineraryRegion.waitFor();
      assert.ok(
        (await itineraryRegion.locator('.ci-suggestion-row').count()) >= 3,
        'Expected at least 3 mocked corridor stop suggestions',
      );

      // Choose 2 of the 3 stops (leaving Desert Pullout Rest unselected).
      await itineraryRegion.getByRole('button', { name: 'Add Congress Fuel Stop to itinerary' }).click();
      await itineraryRegion.getByRole('button', { name: 'Add Summit Cafe to itinerary' }).click();
      assert.deepEqual(
        await readItineraryVisits(itineraryRegion),
        ['Congress Fuel Stop', 'Summit Cafe'],
      );

      // Reverse direction and confirm the itinerary order reverses.
      const reverseBtn = page.getByRole('button', { name: /Reverse direction/i }).last();
      await reverseBtn.waitFor();
      await reverseBtn.click();
      assert.deepEqual(
        await readItineraryVisits(itineraryRegion),
        ['Summit Cafe', 'Congress Fuel Stop'],
      );
      await assertNoOverflow(page, 'reversed corridor itinerary');

      // Reload and open Offline & Ride Mode directly without reopening the Fuel tab.
      await page.reload();
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.getByText('Offline & Ride Mode', { exact: true }).click();

      const stopsToSave = page.getByRole('combobox', { name: 'Stops to save' });
      await stopsToSave.waitFor();
      assert.equal(await stopsToSave.inputValue(), 'selected');
      const optionValues = await stopsToSave.locator('option').evaluateAll((opts) => opts.map((o) => o.value));
      assert.deepEqual(optionValues, ['selected', 'all', 'none']);

      await page.getByText('Download offline package', { exact: true }).click();
      await page.getByText('Update offline package', { exact: true }).waitFor();
      await assertNoOverflow(page, 'offline download panel');

      // Close browser and preview server, then restart offline with the same profile.
      await ctx.close();
      ctx = null;
      await new Promise((resolve) => server.httpServer.close(resolve));
      server = null;

      ctx = await launch(profile, width, true);
      const reopened = await ctx.newPage();
      const response = await reopened.goto(url);
      assert.ok(response && response.fromServiceWorker(), 'Expected offline page from service worker');
      assert.equal(await reopened.evaluate(() => navigator.onLine), false);

      await reopened.getByRole('button', { name: 'Open Ride Mode', exact: true }).click();
      await reopened.locator('#ride-stops-container .item-title').first().waitFor();

      const savedStopTitles = await reopened
        .locator('#ride-stops-container .item-title')
        .evaluateAll((els) => els.map((el) => el.textContent.trim()));
      assert.deepEqual(savedStopTitles, ['Summit Cafe', 'Congress Fuel Stop']);
      await assertNoOverflow(reopened, 'offline Ride Mode stops');

      await ctx.close();
      ctx = null;
      console.log('Offline itinerary restart passed at', width);
    }
  } finally {
    await ctx?.close();
    server?.httpServer.close();
    rmSync(temp, { recursive: true, force: true });
  }
})();
