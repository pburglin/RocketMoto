// Run with Playwright on NODE_PATH and local Chrome. No live service requests or external tiles.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const KM_PER_MILE = 1.609344;
const USABLE_FUEL_RANGE_FACTOR = 0.8;

function formatDistance(km, unit, decimals = 1) {
  if (unit === 'mi') {
    return `${(km / KM_PER_MILE).toFixed(decimals)} mi`;
  }
  return `${km.toFixed(decimals)} km`;
}

// Mock Overpass elements anchored directly on Yarnell Hill (AZ-89) seed waypoints:
//   [0] 33.9686, -112.7296 (Start, Wickenburg)
//   [1] 34.0835, -112.8455 (~16.7 km)
//   [2] 34.1604, -112.8520 (~25.5 km along 44.2 km route)
//   [3] 34.1972, -112.7903 (~32.6 km)
//   [4] 34.2226, -112.7478 (~37.5 km)
//   [5] 34.2742, -112.7105 (Finish, ~44.2 km)
const MOCK_ELEMENTS = {
  fuel: {
    type: 'node',
    id: 101,
    lat: 34.16041,
    lon: -112.852,
    tags: { amenity: 'fuel', name: 'Congress Fuel Stop', brand: 'Shell' },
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
  viewpoints: {
    type: 'node',
    id: 401,
    lat: 34.2226,
    lon: -112.7478,
    tags: { tourism: 'viewpoint', name: 'Yarnell Overlook' },
  },
};

function parseRequestedLayers(postData) {
  const params = new URLSearchParams(postData || '');
  const query = params.get('data') || '';
  const requested = [];
  if (query.includes('"amenity"="fuel"')) requested.push('fuel');
  if (query.includes('"highway"="rest_area"')) requested.push('rest');
  if (query.includes('"amenity"="cafe"')) requested.push('services');
  if (query.includes('"tourism"="viewpoint"')) requested.push('viewpoints');
  return requested;
}

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-corridor-'));
  let server;
  let browser;

  const yarnellKm = 44.2;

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

    server = await preview({
      configFile: false,
      build: { outDir },
      preview: { host: '127.0.0.1', port: 0 },
    });

    browser = await chromium.launch({ channel: 'chrome' });

    for (const width of [390, 1366]) {
      const context = await browser.newContext({
        viewport: { width, height: 844 },
        serviceWorkers: 'block',
      });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);

      let overpassMode = 'normal';
      let releaseStale;
      let staleStartedResolve;
      let stalePromise = new Promise((resolve) => {
        releaseStale = resolve;
      });
      let staleStarted = new Promise((resolve) => {
        staleStartedResolve = resolve;
      });
      const blockedExternalHosts = new Set();

      await page.route('**/*', async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === '127.0.0.1') {
          return route.continue();
        }
        if (url.hostname === 'overpass-api.de') {
          if (overpassMode === 'http-500') {
            return route.fulfill({
              status: 500,
              contentType: 'application/json',
              body: JSON.stringify({ error: 'simulated overpass failure' }),
            });
          }
          if (overpassMode === 'delay-stale-first') {
            overpassMode = 'normal';
            staleStartedResolve();
            await stalePromise;
            return route.fulfill({
              json: {
                elements: [
                  {
                    type: 'node',
                    id: 999,
                    lat: 34.16041,
                    lon: -112.852,
                    tags: { amenity: 'fuel', name: 'Stale Old Fuel' },
                  },
                ],
              },
            });
          }
          const requested = parseRequestedLayers(route.request().postData());
          const elements = requested.map((layer) => MOCK_ELEMENTS[layer]).filter(Boolean);
          if (overpassMode === 'long-list') {
            for (let i = 0; i < 32; i++) {
              const fraction = (i + 1) / 33;
              elements.push({
                ...MOCK_ELEMENTS.services, id: 8000 + i,
                lat: 34.1604 + fraction * 0.0368, lon: -112.852 + fraction * 0.0617,
                tags: { amenity: 'cafe', name: 'Cafe ' + i },
              });
            }
          }
          return route.fulfill({ json: { elements } });
        }
        // Block external map tiles and all other external network traffic.
        blockedExternalHosts.add(url.hostname);
        return route.abort();
      });

      const assertNoOverflow = async () => {
        assert.ok(
          await page.evaluate(() => document.body.scrollWidth <= innerWidth),
          `Horizontal overflow detected at width ${width}`,
        );
      };

      const readTelemetry = async () => {
        return page.locator('.fuel-plan-telemetry').evaluate((dl) => {
          const out = {};
          for (const row of dl.querySelectorAll(':scope > div')) {
            const dt = row.querySelector('dt')?.textContent?.trim();
            const dd = row.querySelector('dd')?.textContent?.trim();
            if (dt && dd) out[dt] = dd;
          }
          return out;
        });
      };

      let toolkit;
      let fuelPanel;
      let fuelPlanPanel;
      let rangeInput;
      let loadStopsBtn;
      let corridorToggleBtn;
      let mapRegion;
      let infoCard;
      let itineraryRegion;
      let only;
      let reverseBtn;

      const openFuelTab = async () => {
        toolkit = page.locator('section.re-root');
        await toolkit.waitFor();
        await toolkit.getByRole('tab', { name: /Fuel, stops & weather/i }).click();
        fuelPanel = toolkit.getByRole('tabpanel', { name: /Fuel, stops and weather/i });
        await fuelPanel.waitFor();
        fuelPlanPanel = fuelPanel.locator('.fuel-plan-panel');
        rangeInput = fuelPanel.locator('#re-manual-range');
        loadStopsBtn = fuelPanel.getByRole('button', { name: 'Load selected stops' });
        corridorToggleBtn = fuelPanel.getByRole('button', { name: /corridor map/i });
        mapRegion = fuelPanel.getByRole('region', { name: 'Route corridor map with stops and services' });
        infoCard = fuelPanel.locator('article.rm-corridor-info');
        itineraryRegion = fuelPanel.getByRole('region', { name: 'Corridor itinerary' });
        only = fuelPanel.getByRole('checkbox', { name: 'Your stops only' });
        reverseBtn = page.getByRole('button', { name: /Reverse direction/i }).last();
      };

      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/routes/yarnell-hill`);
      await openFuelTab();

      // Default demo guest uses miles (mi).
      assert.equal(
        (await fuelPanel.locator('label[for="re-manual-range"]').innerText()).trim(),
        'Override range (mi):',
      );

      // 1. 180 mi range -> no stop needed even before loading fuel stops.
      const range180Mi = 180;
      const range180Km = range180Mi * KM_PER_MILE;
      const usable180Km = range180Km * USABLE_FUEL_RANGE_FACTOR;
      await rangeInput.fill(String(range180Mi));

      const tel180 = await readTelemetry();
      assert.equal(tel180.Route, formatDistance(yarnellKm, 'mi', 1));
      assert.equal(tel180['Full tank'], formatDistance(range180Km, 'mi', 0));
      assert.equal(tel180['Usable (80%)'], formatDistance(usable180Km, 'mi', 0));
      assert.equal(tel180['Reserve (20%)'], formatDistance(range180Km - usable180Km, 'mi', 0));

      const directText = await fuelPlanPanel.innerText();
      assert.ok(directText.toLowerCase().includes('no stop needed'), `Expected direct badge: ${directText}`);
      assert.ok(
        directText.includes('No fuel stop expected with a full tank'),
        `Expected direct verdict: ${directText}`,
      );
      assert.ok(
        directText.includes(
          `Finish in ${formatDistance(yarnellKm, 'mi', 1)} with ${formatDistance(usable180Km - yarnellKm, 'mi', 1)} remaining above your 20% reserve`,
        ),
        `Expected direct margin copy: ${directText}`,
      );
      await assertNoOverflow();

      // 2. Open CorridorMap & enable all four layers (Fuel + Rest default on).
      await corridorToggleBtn.click();
      await mapRegion.waitFor();
      await mapRegion.locator('.leaflet-container').waitFor();

      // Default layers (Fuel + Rest) auto-load when opening the map.
      await mapRegion.locator('.rm-corridor-pin--fuel').waitFor();
      await mapRegion.locator('.rm-corridor-pin--rest').waitFor();

      // Enable Services and Viewpoints so all four layer marker types appear.
      await fuelPanel.getByRole('button', { name: 'Services', exact: true }).click();
      await fuelPanel.getByRole('button', { name: 'Viewpoints', exact: true }).click();

      await mapRegion.locator('.rm-corridor-pin--services').waitFor();
      await mapRegion.locator('.rm-corridor-pin--viewpoints').waitFor();

      assert.equal(await mapRegion.locator('.rm-corridor-pin--fuel').count(), 1);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--rest').count(), 1);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--viewpoints').count(), 1);

      // Confirm local Leaflet loaded while external tiles were blocked.
      assert.ok(
        blockedExternalHosts.has('tile.openstreetmap.org'),
        'Expected external OpenStreetMap tile requests to be blocked',
      );
      await assertNoOverflow();

      // 3. Click real marker pins and verify selected stop info card below map.
      await mapRegion.locator('.rm-corridor-pin--fuel').click();
      await infoCard.waitFor();
      assert.ok((await infoCard.innerText()).includes('Congress Fuel Stop'));
      assert.ok((await infoCard.innerText()).includes('Shell'));
      assert.ok(await infoCard.getByRole('link', { name: /Search exact coordinates on Google Maps/i }).isVisible());

      await mapRegion.locator('.rm-corridor-pin--services').click();
      assert.ok((await infoCard.innerText()).includes('Summit Cafe'));

      await mapRegion.locator('.rm-corridor-pin--viewpoints').click();
      assert.ok((await infoCard.innerText()).includes('Yarnell Overlook'));

      // 4. Disable layers and confirm markers are removed from the map.
      await fuelPanel.getByRole('button', { name: 'Viewpoints', exact: true }).click();
      await mapRegion.locator('.rm-corridor-pin--viewpoints').waitFor({ state: 'detached' });
      assert.equal(await mapRegion.locator('.rm-corridor-pin--viewpoints').count(), 0);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--fuel').count(), 1);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--rest').count(), 1);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);

      await fuelPanel.getByRole('button', { name: 'Services', exact: true }).click();
      await mapRegion.locator('.rm-corridor-pin--services').waitFor({ state: 'detached' });
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 0);

      await fuelPanel.getByRole('button', { name: 'Rest', exact: true }).click();
      await mapRegion.locator('.rm-corridor-pin--rest').waitFor({ state: 'detached' });
      assert.equal(await mapRegion.locator('.rm-corridor-pin--rest').count(), 0);

      // Backup fuel option appears in 180 mi direct case when Fuel is loaded.
      assert.ok(
        (await fuelPlanPanel.innerText()).toLowerCase().includes('optional reachable backup'),
        'Expected optional backup fuel card when fuel layer is loaded',
      );
      await assertNoOverflow();

      // 4b. Corridor itinerary: select two suggestions, test Reverse direction toggle,
      // remove one stop, and verify total distance, Google Maps URLs, and KML export.
      const readItineraryState = async (itineraryRegion) => {
        return itineraryRegion.locator('table.ci-table tbody tr').evaluateAll((rows) => {
          const visits = [];
          let finishTotal = null;
          for (const row of rows) {
            const name = row.querySelector('.ci-stop-name')?.textContent?.trim() || '';
            const total = row.querySelector('td[data-label="Total"]')?.textContent?.trim() || '';
            if (row.classList.contains('ci-row-anchor')) {
              if (name === 'Finish') finishTotal = total;
            } else if (!row.classList.contains('ci-row-empty') && name) {
              visits.push(name);
            }
          }
          return { visits, finishTotal };
        });
      };

      const readGoogleMapsChain = async (itineraryRegion) => {
        // Export is intentionally paused while changes trigger a stop refresh.
        await itineraryRegion.locator('.ci-export-box a').first().waitFor();
        const hrefs = await itineraryRegion
          .locator('.ci-export-box a[href^="https://www.google.com/maps/dir/"]')
          .evaluateAll((links) => links.map((a) => a.getAttribute('href') || ''));
        assert.ok(hrefs.length > 0, 'Expected Google Maps export link(s)');
        const chain = [];
        for (let i = 0; i < hrefs.length; i += 1) {
          const u = new URL(hrefs[i]);
          assert.equal(u.searchParams.get('api'), '1');
          assert.equal(u.searchParams.get('travelmode'), 'driving');
          const origin = u.searchParams.get('origin');
          const destination = u.searchParams.get('destination');
          assert.ok(origin && destination, `Expected origin and destination in ${hrefs[i]}`);
          if (i === 0) chain.push(origin);
          else {
            const prevDest = new URL(hrefs[i - 1]).searchParams.get('destination');
            assert.equal(origin, prevDest, `Expected continuous Google Maps chain at segment ${i}`);
          }
          const wpParam = u.searchParams.get('waypoints');
          if (wpParam) {
            for (const pt of wpParam.split('|')) {
              if (pt) chain.push(pt);
            }
          }
          chain.push(destination);
        }
        return { hrefs, chain };
      };

      const startCoord = '33.968600,-112.729600';
      const finishCoord = '34.274200,-112.710500';
      const fuelCoord = '34.160410,-112.852000';
      const cafeCoord = '34.197200,-112.790300';

      // Re-enable Services so both Congress Fuel Stop (fuel) and Summit Cafe (services) are available.
      await fuelPanel.getByRole('button', { name: 'Services', exact: true }).click();
      await mapRegion.locator('.rm-corridor-pin--services').waitFor();

      await itineraryRegion.waitFor();

      const beforeFilter = await readTelemetry();
      await only.check();
      await fuelPanel.getByText(/No active stops in Your stops/).waitFor();
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 0);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--fuel').count(), 0);
      assert.deepEqual(await readTelemetry(), beforeFilter);
      await itineraryRegion.getByRole('button', { name: 'Add Congress Fuel Stop to itinerary' }).click();
      await mapRegion.locator('.rm-corridor-pin--fuel').waitFor();
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 0);
      await only.uncheck();
      await mapRegion.locator('.rm-corridor-pin--services').waitFor();
      await only.check();
      await itineraryRegion.getByRole('button', { name: 'Add Summit Cafe to itinerary' }).click();

      const forwardState = await readItineraryState(itineraryRegion);
      assert.deepEqual(forwardState.visits, ['Congress Fuel Stop', 'Summit Cafe']);
      assert.equal(forwardState.finishTotal, formatDistance(yarnellKm, 'mi', 1));

      const forwardMaps = await readGoogleMapsChain(itineraryRegion);
      assert.equal(forwardMaps.chain[0], startCoord);
      assert.equal(forwardMaps.chain[forwardMaps.chain.length - 1], finishCoord);
      assert.ok(
        forwardMaps.chain.indexOf(fuelCoord) >= 0 &&
          forwardMaps.chain.indexOf(cafeCoord) > forwardMaps.chain.indexOf(fuelCoord),
        `Expected forward stop order in Google Maps URLs: ${forwardMaps.chain.join(' -> ')}`,
      );
      await assertNoOverflow();

      // Reverse direction toggle near main route map reverses start/end and selected order,
      // keeps selection, and toggles back.
      await reverseBtn.waitFor();
      await reverseBtn.click();

      assert.ok(await only.isChecked());
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);
      const reversedState = await readItineraryState(itineraryRegion);
      assert.deepEqual(reversedState.visits, ['Summit Cafe', 'Congress Fuel Stop']);
      assert.equal(reversedState.finishTotal, formatDistance(yarnellKm, 'mi', 1));

      const reversedMaps = await readGoogleMapsChain(itineraryRegion);
      assert.equal(reversedMaps.chain[0], finishCoord);
      assert.equal(reversedMaps.chain[reversedMaps.chain.length - 1], startCoord);
      assert.ok(
        reversedMaps.chain.indexOf(cafeCoord) >= 0 &&
          reversedMaps.chain.indexOf(fuelCoord) > reversedMaps.chain.indexOf(cafeCoord),
        `Expected reversed stop order in Google Maps URLs: ${reversedMaps.chain.join(' -> ')}`,
      );
      await assertNoOverflow();

      // Reload while reversed with both stops; verify auto-loaded itinerary keeps direction, order, and export.
      await page.reload();
      await openFuelTab();
      await itineraryRegion.waitFor();
      await itineraryRegion.locator('table.ci-table tbody tr:not(.ci-row-anchor):not(.ci-row-empty)').first().waitFor();
      const reloadedReversedState = await readItineraryState(itineraryRegion);
      assert.deepEqual(reloadedReversedState, reversedState);
      const reloadedReversedMaps = await readGoogleMapsChain(itineraryRegion);
      assert.deepEqual(reloadedReversedMaps, reversedMaps);
      await assertNoOverflow();

      // Re-open corridor map so subsequent direction/removal assertions check pins and toggle state.
      await corridorToggleBtn.click();
      await mapRegion.waitFor();
      await mapRegion.locator('.leaflet-container').waitFor();
      assert.ok(await only.isChecked());
      await mapRegion.locator('.rm-corridor-pin--fuel').waitFor();
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);

      // Toggle back to forward direction.
      await reverseBtn.waitFor();
      await reverseBtn.click();
      const restoredState = await readItineraryState(itineraryRegion);
      assert.deepEqual(restoredState.visits, ['Congress Fuel Stop', 'Summit Cafe']);
      assert.equal(restoredState.finishTotal, formatDistance(yarnellKm, 'mi', 1));

      const restoredMaps = await readGoogleMapsChain(itineraryRegion);
      assert.equal(restoredMaps.chain[0], startCoord);
      assert.equal(restoredMaps.chain[restoredMaps.chain.length - 1], finishCoord);
      assert.ok(
        restoredMaps.chain.indexOf(fuelCoord) >= 0 &&
          restoredMaps.chain.indexOf(cafeCoord) > restoredMaps.chain.indexOf(fuelCoord),
        `Expected restored forward stop order in Google Maps URLs: ${restoredMaps.chain.join(' -> ')}`,
      );

      // Remove one suggestion and verify total, Google Maps URLs, and KML export.
      await itineraryRegion.getByRole('button', { name: 'Remove Congress Fuel Stop from itinerary' }).click();

      await mapRegion.locator('.rm-corridor-pin--fuel').waitFor({ state: 'detached' });
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);
      await only.uncheck();
      const afterRemoveState = await readItineraryState(itineraryRegion);
      assert.deepEqual(afterRemoveState.visits, ['Summit Cafe']);
      assert.equal(afterRemoveState.finishTotal, formatDistance(yarnellKm, 'mi', 1));

      const afterRemoveMaps = await readGoogleMapsChain(itineraryRegion);
      assert.equal(afterRemoveMaps.chain[0], startCoord);
      assert.equal(afterRemoveMaps.chain[afterRemoveMaps.chain.length - 1], finishCoord);
      assert.ok(afterRemoveMaps.chain.includes(cafeCoord), 'Expected remaining stop in Google Maps URLs');
      assert.ok(!afterRemoveMaps.chain.includes(fuelCoord), 'Did not expect removed stop in Google Maps URLs');

      const [kmlDownload] = await Promise.all([
        page.waitForEvent('download'),
        itineraryRegion.getByRole('button', { name: /Download KML/i }).click(),
      ]);
      assert.ok(
        kmlDownload.suggestedFilename().endsWith('.kml'),
        `Expected .kml filename, got ${kmlDownload.suggestedFilename()}`,
      );
      const kmlPath = await kmlDownload.path();
      assert.ok(kmlPath, 'Expected KML download path');
      const kmlText = readFileSync(kmlPath, 'utf8');
      assert.ok(kmlText.includes('xmlns="http://www.opengis.net/kml/2.2"'), 'Expected KML 2.2 namespace');
      assert.ok(kmlText.includes('<LineString>'), 'Expected route LineString in KML');
      assert.ok(kmlText.includes('<name>Start</name>'), 'Expected Start placemark in KML');
      assert.ok(kmlText.includes('<name>Finish</name>'), 'Expected Finish placemark in KML');
      assert.ok(kmlText.includes('1. Services: Summit Cafe'), 'Expected remaining stop placemark in KML');
      assert.ok(kmlText.includes('-112.790300,34.197200,0'), 'Expected remaining stop coordinates in KML');
      assert.ok(!kmlText.includes('Congress Fuel Stop'), 'Did not expect removed stop in KML');
      assert.ok(kmlText.includes(`Total: ${formatDistance(yarnellKm, 'mi', 1)}`), 'Expected preferred mi total in KML');
      await assertNoOverflow();

      // Reload after removal with "Your stops only" checked; verify dismissed ids, layers, toggle, and manual range persist.
      await only.check();
      await page.reload();
      await openFuelTab();
      await itineraryRegion.waitFor();
      await itineraryRegion.locator('table.ci-table tbody tr:not(.ci-row-anchor):not(.ci-row-empty)').first().waitFor();
      assert.equal(await fuelPanel.getByRole('button', { name: 'Fuel', exact: true }).getAttribute('aria-pressed'), 'true');
      assert.equal(await fuelPanel.getByRole('button', { name: 'Services', exact: true }).getAttribute('aria-pressed'), 'true');
      assert.equal(await fuelPanel.getByRole('button', { name: 'Rest', exact: true }).getAttribute('aria-pressed'), 'false');
      assert.equal(await fuelPanel.getByRole('button', { name: 'Viewpoints', exact: true }).getAttribute('aria-pressed'), 'false');
      assert.equal(await rangeInput.inputValue(), String(range180Mi));
      assert.deepEqual(await readTelemetry(), tel180);
      assert.deepEqual(await readItineraryState(itineraryRegion), afterRemoveState);
      const restoreRemovedBtn = itineraryRegion.getByRole('button', { name: /Restore removed/i });
      await restoreRemovedBtn.waitFor();
      assert.ok(
        (await restoreRemovedBtn.innerText()).includes('1'),
        'Expected 1 dismissed stop to persist after reload',
      );
      await corridorToggleBtn.click();
      await mapRegion.waitFor();
      await mapRegion.locator('.leaflet-container').waitFor();
      assert.ok(await only.isChecked());
      assert.equal(await mapRegion.locator('.rm-corridor-pin--fuel').count(), 0);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);
      await only.uncheck();
      await mapRegion.locator('.rm-corridor-pin--services').waitFor();
      assert.equal(await mapRegion.locator('.rm-corridor-pin--fuel').count(), 0);
      await assertNoOverflow();

      // Clear itinerary and restore removed stop so fuel planning checks run cleanly below.
      await itineraryRegion.getByRole('button', { name: 'Clear itinerary' }).click();
      await itineraryRegion.getByRole('button', { name: /Restore removed/i }).click();
      const restoredResponse = page.waitForResponse(/overpass-api[.]de/);
      await fuelPanel.getByRole('button', { name: 'Services', exact: true }).click();
      await restoredResponse;
      await mapRegion.locator('.rm-corridor-pin--services').waitFor({ state: 'detached' });

      // 5. Range requiring 1 stop: 25 mi (40.2 km) -> usable ~32.2 km (20 mi).
      // Congress Fuel Stop at ~25.5 km splits 44.2 km into ~25.5 km and ~18.7 km legs.
      await rangeInput.fill('25');
      const refuelText = await fuelPlanPanel.innerText();
      assert.ok(refuelText.includes('1 suggested stop'), `Expected 1 suggested stop badge: ${refuelText}`);
      assert.ok(refuelText.includes('Congress Fuel Stop'), `Expected Congress Fuel Stop in plan: ${refuelText}`);
      assert.ok(
        await mapRegion.locator('.rm-corridor-pin--recommended').isVisible(),
        'Expected recommended fuel pin on corridor map',
      );
      const recPinLabel = await mapRegion.locator('.rm-corridor-pin--recommended').getAttribute('aria-label');
      assert.ok(
        recPinLabel && recPinLabel.includes('Recommended fuel:') && recPinLabel.includes('Congress Fuel Stop'),
        `Expected recommended fuel pin aria-label, got: ${recPinLabel}`,
      );

      await only.check();
      await mapRegion.locator('.rm-corridor-pin--recommended').waitFor({ state: 'detached' });
      assert.ok((await fuelPlanPanel.innerText()).includes('Congress Fuel Stop'));
      // "Show on map" button selects the recommended stop in the info card.
      await fuelPlanPanel.getByRole('button', { name: /Show Congress Fuel Stop on map/i }).click();
      await infoCard.waitFor();
      assert.ok(!(await only.isChecked()));
      assert.ok((await infoCard.innerText()).includes('Congress Fuel Stop'));
      assert.ok((await infoCard.textContent()).includes('Recommended fuel'));
      await assertNoOverflow();

      // 6. Insufficient range: 15 mi (24.1 km) -> usable ~19.3 km (< ~25.5 km to first station).
      await rangeInput.fill('15');
      const unreachableText = await fuelPlanPanel.innerText();
      assert.ok(
        unreachableText.toLowerCase().includes('out of range'),
        `Expected unreachable badge: ${unreachableText}`,
      );
      assert.ok(
        unreachableText.includes('Fuel stops do not reach the finish'),
        `Expected unreachable verdict: ${unreachableText}`,
      );
      assert.equal(await mapRegion.locator('.rm-corridor-pin--recommended').count(), 0);
      await assertNoOverflow();

      // 7. Stale Overpass response must be ignored after layer change + newer load.
      overpassMode = 'delay-stale-first';
      await loadStopsBtn.click();
      await Promise.race([
        staleStarted,
        page.waitForTimeout(4000).then(() => {
          throw new Error('Stale Overpass request never started');
        }),
      ]);

      // Toggle Services on and load fresh data before the stale request resolves.
      await fuelPanel.getByRole('button', { name: 'Services', exact: true }).click();
      await loadStopsBtn.click();
      await mapRegion.locator('.rm-corridor-pin--services').waitFor();

      const lateRespPromise = page.waitForResponse(/overpass-api\.de/);
      releaseStale();
      await lateRespPromise;
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

      assert.equal(await page.getByText('Stale Old Fuel').count(), 0);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--services').count(), 1);
      assert.equal(await mapRegion.locator('.rm-corridor-pin--fuel').count(), 1);

      overpassMode = 'long-list';
      await loadStopsBtn.click();
      await itineraryRegion.getByText('Add corridor stops (34)', { exact: true }).waitFor();
      const suggestions = itineraryRegion.locator('.ci-suggestion-row');
      assert.equal(await suggestions.count(), 10);
      await itineraryRegion.getByRole('button', { name: /^More 10/ }).click();
      assert.equal(await suggestions.count(), 20);
      await itineraryRegion.getByRole('button', { name: 'Collapse Add corridor stops and return to top' }).click();
      const expand = itineraryRegion.getByRole('button', { name: 'Expand Add corridor stops' });
      assert.equal(await suggestions.count(), 0);
      assert.ok(await expand.evaluate(el => el === document.activeElement));
      await expand.click();
      assert.equal(await suggestions.count(), 10);
      await itineraryRegion.getByRole('button', { name: 'Add all visible (34)' }).click();
      const allState = await readItineraryState(itineraryRegion);
      assert.equal(allState.visits.length, 34);
      await itineraryRegion.getByRole('button', { name: 'Collapse Your stops and return to top' }).click();
      assert.equal(await itineraryRegion.locator('.ci-table').count(), 0);
      await itineraryRegion.getByText(/34 stops selected/).waitFor();
      await itineraryRegion.getByRole('button', { name: 'Expand Your stops' }).click();
      assert.deepEqual(await readItineraryState(itineraryRegion), allState);
      await itineraryRegion.getByRole('button', { name: 'Clear itinerary' }).click();
      await assertNoOverflow();

      // 8. HTTP 500 error shows unavailable notice and Google Maps fallback links.
      overpassMode = 'http-500';
      await loadStopsBtn.click();
      await fuelPanel.getByText(/Stop data unavailable:/i).waitFor();
      assert.ok((await fuelPanel.innerText()).includes('HTTP 500'));
      const unavailableBanner = fuelPanel.locator('.rm-corridor-status--unavailable');
      await unavailableBanner.waitFor();
      assert.ok(
        await unavailableBanner.getByRole('link', { name: /Fuel on Google Maps/i }).isVisible(),
        'Expected Fuel fallback link on HTTP 500',
      );
      assert.ok(
        await unavailableBanner.getByRole('link', { name: /Services on Google Maps/i }).isVisible(),
        'Expected Services fallback link on HTTP 500',
      );
      await assertNoOverflow();

      await context.close();
      console.log('Corridor plan smoke passed at', width);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
