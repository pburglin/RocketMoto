// Run with Playwright on NODE_PATH and local Chrome. No live service requests or external writes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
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

function formatRangeInput(km, unit) {
  const value = unit === 'mi' ? km / KM_PER_MILE : km;
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function fromKmLimit(km, unit, precision = 2) {
  const value = unit === 'mi' ? km / KM_PER_MILE : km;
  return Number(value.toFixed(precision)).toString();
}

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-units-'));
  let server;
  let browser;

  const yarnellKm = 44.2;
  const bikeRangeMi = 150;
  const bikeRangeKm = bikeRangeMi * KM_PER_MILE;
  const overrideMi = 100;
  const overrideKm = overrideMi * KM_PER_MILE;
  const usableKm = overrideKm * USABLE_FUEL_RANGE_FACTOR;
  const exploreRadiusMi = 80;
  const exploreMaxLenMi = 50;
  const exploreRadiusKm = exploreRadiusMi * KM_PER_MILE;
  const exploreMaxLenKm = exploreMaxLenMi * KM_PER_MILE;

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
      const page = await browser.newPage({
        viewport: { width, height: 844 },
        serviceWorkers: 'block',
      });
      page.setDefaultTimeout(6000);

      await page.route('**/*', (route) => {
        const hostname = new URL(route.request().url()).hostname;
        return hostname === '127.0.0.1' ? route.continue() : route.abort();
      });

      const assertNoOverflow = async () => {
        assert.ok(
          await page.evaluate(() => document.body.scrollWidth <= innerWidth),
          `Horizontal overflow detected at width ${width}`,
        );
      };

      const switchRider = async (name) => {
        await page.getByRole('button', { name: 'Switch demo rider' }).click();
        await page.getByRole('menuitem', { name }).click();
      };

      const switchUnitViaTopbar = async (unit) => {
        const label = unit === 'km' ? 'Kilometers (km)' : 'Miles (mi)';
        await page.getByRole('button', { name: 'Switch demo rider' }).click();
        const radio = page.getByRole('menuitemradio', { name: label });
        await radio.click();
      };

      const assertTopbarUnit = async (unit) => {
        const activeLabel = unit === 'km' ? 'Kilometers (km)' : 'Miles (mi)';
        const inactiveLabel = unit === 'km' ? 'Miles (mi)' : 'Kilometers (km)';
        await page.getByRole('button', { name: 'Switch demo rider' }).click();
        assert.equal(
          await page.getByRole('menuitemradio', { name: activeLabel }).getAttribute('aria-checked'),
          'true',
        );
        assert.equal(
          await page.getByRole('menuitemradio', { name: inactiveLabel }).getAttribute('aria-checked'),
          'false',
        );
        await page.getByRole('button', { name: 'Switch demo rider' }).click();
      };

      const navigateToExplore = async () => {
        if (width < 900) {
          await page.getByRole('button', { name: 'Toggle navigation menu' }).click();
          await page.getByRole('navigation', { name: 'Mobile navigation' }).getByRole('link', { name: 'Explore' }).click();
        } else {
          await page.getByRole('navigation', { name: 'Primary navigation' }).getByRole('link', { name: 'Explore' }).click();
        }
        await page.getByRole('heading', { name: 'Explore Routes' }).waitFor();
      };

      // 1. Profile unit switching
      await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/profile`);
      await switchRider(/Maya Ortega/);

      const unitGroup = page.getByRole('group', { name: 'Distance units' });
      const profileMiBtn = unitGroup.getByRole('button', { name: 'Miles (mi)' });
      const profileKmBtn = unitGroup.getByRole('button', { name: 'Kilometers (km)' });
      const history = page.locator('.panel').filter({
        has: page.getByRole('heading', { name: /Completion history/i }),
      });

      assert.equal(await profileMiBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(await profileKmBtn.getAttribute('aria-pressed'), 'false');
      const historyTextMi = await history.innerText();
      assert.ok(historyTextMi.includes(formatDistance(yarnellKm, 'mi', 1)));

      await profileKmBtn.click();
      assert.equal(await profileKmBtn.getAttribute('aria-pressed'), 'true');
      assert.equal(await profileMiBtn.getAttribute('aria-pressed'), 'false');
      const historyTextKm = await history.innerText();
      assert.ok(historyTextKm.includes(formatDistance(yarnellKm, 'km', 1)));
      assert.ok(!historyTextKm.includes(formatDistance(yarnellKm, 'mi', 1)));

      await profileMiBtn.click();
      assert.equal(await profileMiBtn.getAttribute('aria-pressed'), 'true');
      assert.ok((await history.innerText()).includes(formatDistance(yarnellKm, 'mi', 1)));
      await assertNoOverflow();

      // 2. Garage: add 150 mi bike and verify conversion via topbar
      const garage = page.locator('#garage');
      await garage.getByRole('button', { name: 'Add bike' }).click();
      await page.locator('#garage-bike-name').fill('Unit Smoke 150');
      assert.equal(
        (await garage.locator('label[for="garage-bike-range"]').innerText()).trim(),
        'Fuel / battery range (mi)',
      );
      await page.locator('#garage-bike-range').fill(String(bikeRangeMi));
      await garage.getByRole('button', { name: 'Add to garage' }).click();

      const bikeCard = garage.locator('.garage-bike-card').filter({ hasText: 'Unit Smoke 150' });
      await bikeCard.waitFor();
      assert.ok((await bikeCard.innerText()).includes(`Range: ${formatDistance(bikeRangeKm, 'mi', 0)}`));

      await switchUnitViaTopbar('km');
      assert.ok((await bikeCard.innerText()).includes(`Range: ${formatDistance(bikeRangeKm, 'km', 0)}`));
      assert.equal(await profileKmBtn.getAttribute('aria-pressed'), 'true');

      await switchUnitViaTopbar('mi');
      assert.ok((await bikeCard.innerText()).includes(`Range: ${formatDistance(bikeRangeKm, 'mi', 0)}`));
      assert.equal(await profileMiBtn.getAttribute('aria-pressed'), 'true');
      await assertNoOverflow();

      // 3. Route detail (in-app navigation preserves in-memory demo garage bike)
      await history.getByRole('link', { name: /Yarnell Hill/i }).click();
      const toolkit = page.locator('section.re-root');
      await toolkit.waitFor();
      const briefing = page.getByRole('region', { name: 'Ride briefing' });
      await briefing.waitFor();
      assert.ok((await briefing.innerText()).includes(formatDistance(yarnellKm, 'mi', 1)));

      // Plan, Fuel & Offline -> Fuel, stops & weather tab
      await toolkit.getByRole('tab', { name: /Fuel, stops & weather/i }).click();
      const fuelPanel = toolkit.getByRole('tabpanel', { name: /Fuel, stops and weather/i });
      await fuelPanel.waitFor();

      const bikePill = toolkit.locator('.re-bike-pill');
      assert.ok((await bikePill.innerText()).includes('Unit Smoke 150'));
      assert.ok((await bikePill.innerText()).includes(`${formatDistance(bikeRangeKm, 'mi', 0)} range`));

      const rangeInput = fuelPanel.locator('#re-manual-range');
      const rangeLabel = fuelPanel.locator('label[for="re-manual-range"]');
      assert.equal((await rangeLabel.innerText()).trim(), 'Override range (mi):');

      await rangeInput.fill(String(overrideMi));
      const assertFuelState = async (unit) => {
        const expectedRoute = formatDistance(yarnellKm, unit, 1);
        const expectedNominal = formatDistance(overrideKm, unit, 0);
        const expectedUsable = formatDistance(usableKm, unit, 0);
        const expectedReserve = formatDistance(overrideKm - usableKm, unit, 0);
        const expectedMargin = formatDistance(usableKm - yarnellKm, unit, 1);
        const expectedOverride = formatRangeInput(overrideKm, unit);

        assert.equal((await rangeLabel.innerText()).trim(), `Override range (${unit}):`);
        assert.equal(await rangeInput.inputValue(), expectedOverride);

        const fuelPlanPanel = fuelPanel.locator('.fuel-plan-panel');
        await fuelPlanPanel.waitFor();

        const telemetry = await fuelPlanPanel
          .locator('.fuel-plan-telemetry')
          .evaluate((dl) => {
            const out = {};
            for (const row of dl.querySelectorAll(':scope > div')) {
              const dt = row.querySelector('dt')?.textContent?.trim();
              const dd = row.querySelector('dd')?.textContent?.trim();
              if (dt && dd) out[dt] = dd;
            }
            return out;
          });

        assert.equal(telemetry.Route, expectedRoute, `Unexpected Route telemetry in ${unit}: ${JSON.stringify(telemetry)}`);
        assert.equal(telemetry['Full tank'], expectedNominal, `Unexpected Full tank in ${unit}: ${JSON.stringify(telemetry)}`);
        assert.equal(telemetry['Usable (80%)'], expectedUsable, `Unexpected Usable (80%) in ${unit}: ${JSON.stringify(telemetry)}`);
        assert.equal(telemetry['Reserve (20%)'], expectedReserve, `Unexpected Reserve (20%) in ${unit}: ${JSON.stringify(telemetry)}`);

        const panelText = await fuelPlanPanel.innerText();
        assert.ok(
          panelText.includes('No fuel stop expected with a full tank'),
          `Expected direct verdict in ${unit}: ${panelText}`,
        );
        assert.ok(
          panelText.includes(`Finish in ${expectedRoute} with ${expectedMargin} remaining above your 20% reserve`),
          `Expected finish margin copy in ${unit}: ${panelText}`,
        );
        assert.ok((await bikePill.innerText()).includes(`${formatDistance(bikeRangeKm, unit, 0)} range`));
        assert.ok((await briefing.innerText()).includes(formatDistance(yarnellKm, unit, 1)));
      };

      await assertFuelState('mi');
      await assertNoOverflow();

      // Switch via topbar to kilometers: verify override, nominal, usable, max gap, and message
      await switchUnitViaTopbar('km');
      await assertFuelState('km');
      await assertTopbarUnit('km');
      await assertNoOverflow();

      // Repeat switch back to miles: verify no reset or reinterpretation
      await switchUnitViaTopbar('mi');
      await assertFuelState('mi');
      await assertTopbarUnit('mi');

      // Repeat once more to confirm stability across multiple toggles
      await switchUnitViaTopbar('km');
      await assertFuelState('km');
      await switchUnitViaTopbar('mi');
      await assertFuelState('mi');
      await assertNoOverflow();

      // 4. Navigate to Explore (in-app) and verify unit conversion of filter inputs & labels
      await navigateToExplore();
      const radiusLabel = page.locator('label[for="search-radius"]');
      const maxLenLabel = page.locator('label[for="search-maxlen"]');
      const radiusInput = page.locator('#search-radius');
      const maxLenInput = page.locator('#search-maxlen');

      assert.equal((await radiusLabel.innerText()).trim(), 'Max distance from you (mi)');
      assert.equal((await maxLenLabel.innerText()).trim(), 'Max route length (mi)');
      await radiusInput.fill(String(exploreRadiusMi));
      await maxLenInput.fill(String(exploreMaxLenMi));

      await switchUnitViaTopbar('km');
      assert.equal((await radiusLabel.innerText()).trim(), 'Max distance from you (km)');
      assert.equal((await maxLenLabel.innerText()).trim(), 'Max route length (km)');
      assert.equal(await radiusInput.inputValue(), fromKmLimit(exploreRadiusKm, 'km', 2));
      assert.equal(await maxLenInput.inputValue(), fromKmLimit(exploreMaxLenKm, 'km', 2));

      await switchUnitViaTopbar('mi');
      assert.equal((await radiusLabel.innerText()).trim(), 'Max distance from you (mi)');
      assert.equal((await maxLenLabel.innerText()).trim(), 'Max route length (mi)');
      assert.equal(await radiusInput.inputValue(), String(exploreRadiusMi));
      assert.equal(await maxLenInput.inputValue(), String(exploreMaxLenMi));
      await assertNoOverflow();

      await page.close();
      console.log('Distance units smoke passed at', width);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
