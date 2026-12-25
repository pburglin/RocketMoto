// Guest-only smoke. Never requests location or writes to a rider account.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const catalog = require('../src/data/terrain.json');
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [width, unit, id] of [
      [390, 'mi', 'ddfd0d3c-a0c8-4198-ba24-a791d51122ff'],
      [1366, 'km', '0d7c751b-8ff2-4f0d-b4c8-ba1ab6bdb39c'],
    ]) {
      const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
      page.setDefaultTimeout(16000);
      await page.addInitScript(u => localStorage.setItem('rocketmoto.guestDistanceUnit.v1', u), unit);
      await page.route(/tile\.|tiles\.|tile.openstreetmap/, r => r.abort());
      await page.goto(origin + '/routes/' + id, { waitUntil: 'domcontentloaded' });
      const card = page.locator('.rm-elev-card');
      await card.getByRole('link', { name: /Mapzen Terrain Tiles/ }).waitFor();
      assert.match(await card.innerText(), unit === 'mi' ? / ft/ : / m\b/);
      assert.ok(await card.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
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
      console.log(width, before.length, 'terrain points mirrored, gain/loss swapped, original restored');
      await page.close();
    }
  } finally {
    await browser.close();
  }
})();
