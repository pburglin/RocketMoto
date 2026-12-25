// Guest-only smoke test. Block external tiles and inspect Maps URLs without following them.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const tracks = require('../src/data/tamiami.json');
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';
const coord = p => [p.lat, p.lng].map(x => x.toFixed(6)).join(',');

(async () => {
  const { decodePolyline5 } = await import('../scripts/catalog-corridors.mjs');
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, unit] of [[390, 'mi'], [1366, 'km']]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
      page.setDefaultTimeout(18000);
      await page.addInitScript(u => localStorage.setItem('rocketmoto.guestDistanceUnit.v1', u), unit);
      await page.route(/tile\.|tiles\.|tile.openstreetmap/, r => r.abort());
      await page.goto(origin + '/routes/c1f286df-c67b-4397-9029-55e8361d6580', { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Preview US 41 alternative' }).click();
      const panel = page.getByRole('region', { name: 'US 41 alternative', exact: true });
      for (const [direction, data] of Object.entries(tracks)) {
        const reversed = direction === 'reverse';
        if (reversed) await panel.getByText('Switch direction for preview and saved route').click();
        await panel.getByText(reversed ? 'Tampa → Miami' : 'Miami → Tampa').waitFor();
        await panel.locator('.leaflet-overlay-pane path').first().waitFor({ state: 'attached' });
        const expected = (data.distanceKm / (unit === 'mi' ? 1.609344 : 1)).toFixed(1);
        assert.ok((await panel.innerText()).includes(expected + ' ' + unit));
        assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
        const links = await panel.locator('ol a').evaluateAll(els => els.map(e => e.href));
        assert.equal(links.length, 5);
        const stops = [];
        for (const url of links) {
          const link = new URL(url);
          assert.equal(link.hostname, 'www.google.com');
          const params = link.searchParams;
          const via = params.get('waypoints')?.split('|') ?? [];
          assert.ok(via.length <= 3);
          if (!stops.length) stops.push(params.get('origin'));
          else assert.equal(stops.at(-1), params.get('origin'));
          stops.push(...via, params.get('destination'));
        }
        assert.deepEqual(stops, data.waypoints.map(coord));
        const pending = page.waitForEvent('download');
        await panel.getByText('Download US 41 GPX').click();
        const xml = fs.readFileSync(await (await pending).path(), 'utf8');
        const points = Array.from(xml.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g), m => m[1] + ',' + m[2]);
        assert.deepEqual(points, decodePolyline5(data.polyline).map(coord));
        assert.match(xml, /US 41 alternative/);
        console.log(width, direction, points.length, 'GPX points and', stops.length, 'Maps pins');
      }
      await page.getByRole('button', { name: 'Hide US 41 alternative' }).click();
      assert.equal(await panel.count(), 0);
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
