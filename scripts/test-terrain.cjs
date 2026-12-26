// Guest-only smoke. Never requests location or writes to a rider account.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const catalog = require('../src/data/terrain.json');
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';

(async () => {
  const browser = process.env.RM_WEBKIT ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
  try {
    const selected = process.env.RM_TERRAIN_IDS?.split(',').map(id => id.trim());
    const cases = selected ? selected.map(id => {
      assert.ok(Object.hasOwn(catalog, id), 'Unknown terrain route ' + id);
      return process.env.RM_WEBKIT ? [390, 'mi', id] : [1366, 'km', id];
    }) : [
      [390, 'mi', 'bcaea0c6-8a5c-4d1f-ac91-4259731839cb'],
      [1366, 'km', 'bcaea0c6-8a5c-4d1f-ac91-4259731839cb'],
      [390, 'mi', 'ddfd0d3c-a0c8-4198-ba24-a791d51122ff'],
      [1366, 'km', '0d7c751b-8ff2-4f0d-b4c8-ba1ab6bdb39c'],
      [390, 'km', '042d4b28-8061-4cd8-85e3-5a032f010c83'],
      [390, 'km', '14b5cd76-2f9d-4ea9-bc46-5a376885a062'],
      [1366, 'mi', '04474a57-6f35-4e75-97e6-443754b5d844'],
      ...Object.entries(catalog)
        .filter(([, entry]) => entry[2] === 'ign-bdtopo')
        .map(([id], i) => [i % 2 ? 1366 : 390, i % 2 ? 'km' : 'mi', id]),
    ];
    for (const [width, unit, id] of cases) {
      console.log(width, id);
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      page.setDefaultTimeout(16000);
      await page.addInitScript(u => localStorage.setItem('rocketmoto.guestDistanceUnit.v1', u), unit);
      await page.route(/tile\.|tiles\.|tile.openstreetmap/, r => r.abort());
      await page.goto(origin + '/routes/' + id, { waitUntil: 'domcontentloaded' });
      const card = page.locator('.rm-elev-card');
      const direct = catalog[id][2] === '3dep';
      const ign = catalog[id][2] === 'ign-bdtopo';
      const source = card.getByRole('link', { name: ign ? /IGN BD TOPO/ : direct ? /USGS 3DEP/ : /Mapzen Terrain Tiles/ });
      await source.waitFor();
      const worldCredit = await source.innerText();
      if (catalog[id][2]?.includes('uk_lidar')) assert.match(worldCredit, /Environment Agency.*2015. All rights reserved/);
      if (catalog[id][2]?.includes('gmted')) assert.match(worldCredit, /USGS GMTED2010/);
      if (catalog[id][2]?.includes('arcticdem')) assert.match(worldCredit, /ArcticDEM · Polar Geospatial Center.*NSF-OPP.*2129685/);
      if (catalog[id][2]?.includes('ned')) assert.ok(worldCredit.includes('USGS 3DEP (NED)'));
      if (ign) assert.equal(await source.getAttribute('href'), 'https://www.data.gouv.fr/datasets/bd-topo-r');
      if (direct) assert.equal(await source.getAttribute('href'), 'https://www.usgs.gov/3d-elevation-program');
      assert.match(await card.innerText(), /Terrain estimates can differ from road height/);
      assert.match(await card.innerText(), unit === 'mi' ? / ft/ : / m\b/);
      assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      const lengthText = await card.getByText(/^Profile length /).innerText();
      const length = lengthText.replace(/^Profile length\s+/, '').trim();
      assert.ok(length.endsWith(' ' + unit));
      assert.ok((await card.locator('svg.rm-elev-svg').getAttribute('aria-label')).endsWith('profile length ' + length));
      const ride = (await page.locator('.rm-briefing-stat-value').first().innerText()).trim();
      const explanation = card.getByText('The elevation samples span', { exact: false });
      assert.equal(await explanation.count(), ride === length ? 0 : 1);
      if (ride !== length) assert.ok((await explanation.innerText()).includes(ride));
      if (width === 390) {
        await page.setViewportSize({ width: 320, height: 844 });
        assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
        await page.setViewportSize({ width, height: 844 });
      }
      const line = card.locator('svg.rm-elev-svg path').last();
      const heights = async () => (await line.getAttribute('d')).split(/ [L] /).map(p => Number(p.split(',')[1]));
      const before = await heights();
      assert.equal(before.length, catalog[id][1].length);
      const stats = card.locator('.rm-elev-stats span');
      const gain = await stats.nth(2).innerText();
      const loss = await stats.nth(3).innerText();
      const toggle = page.locator('button[aria-label^="Reverse direction for"]').first();
      await toggle.click();
      await page.getByText('Planner using reversed track').waitFor();
      assert.deepEqual(await heights(), before.slice().reverse());
      assert.equal(await stats.nth(2).innerText(), loss.replace('Loss -', 'Gain +'));
      assert.equal(await stats.nth(3).innerText(), gain.replace('Gain +', 'Loss -'));
      await toggle.click();
      await page.getByText('Planner using original track').waitFor();
      assert.deepEqual(await heights(), before);
      const button = name => page.getByRole('button', { name, exact: true });
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      await page.getByText('Offline & Ride Mode', { exact: true }).click();
      await button('Download offline package').click();
      await button('Update offline package').waitFor();
      const preview = page.getByRole('link', { name: 'Check saved ride', exact: true });
      await preview.waitFor();
      assert.equal(await preview.getAttribute('href'), '/offline.html#ride=' + id);
      await preview.click();
      await page.getByRole('heading', { name: 'Saved ride check', exact: true }).waitFor();
      await page.locator('#ride-map-container svg').waitFor();
      assert.match(await page.locator('#ride-status-title').innerText(), /GPS is off/);
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      await page.goto(origin + '/offline.html?missing=1#ride=missing-route');
      await page.getByRole('heading', { name: 'Saved ride check', exact: true }).waitFor();
      assert.ok(await page.locator('#ride-mode-panel').isHidden());
      await page.context().setOffline(true);
      const response = await page.goto(origin + '/offline.html');
      assert(response.fromServiceWorker());
      const attribution = ign || catalog[id][2]?.startsWith('world:')
        ? worldCredit
        : direct ? 'Terrain estimates (USGS 3DEP)' : 'Terrain estimates (Mapzen / USGS)';
      await button('Open Ride Mode').waitFor();
      assert.ok((await page.locator('body').innerText()).includes(attribution));
      await button('Open Ride Mode').click();
      await page.locator('#ride-route-meta').waitFor();
      assert.ok((await page.locator('#ride-route-meta').innerText()).includes(attribution));
      console.log(width, before.length, 'terrain points mirrored, gain/loss swapped, original restored, saved preview and offline Ride Mode verified');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
