// Guest-only browser smoke. No GPS requests or rider account changes.
const alabama = !!process.env.RM_ALABAMA;
const separateReturns = {
  '1c19946e-1bdf-4717-b2b0-e27b3e00888c': 'idaho-clearwater',
  'e7dfe3ef-caab-4244-88e2-7875184482d1': 'idaho-losttrail',
  '044f2c5d-3630-4216-b291-a61c1d4db0d1': 'connecticut-marsh',
  '251cd9a7-5fcd-4c49-922c-2a55da0a9564': 'arkansas-spring',
  '7a538dad-a198-4225-ae30-2981228a1780': 'alabama-rim',
};
const arkansas = !!process.env.RM_ARKANSAS;
const safari = !!process.env.RM_WEBKIT;
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { TECHNICAL_FALLBACK_DATA } = require('../src/lib/technicalFallback.ts');
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';

async function download(page, button, sections, sourceUrl) {
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const xml = fs.readFileSync(await file.path(), 'utf8');
  const { description, points } = await page.evaluate(text => {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw Error('Malformed XML');
    return {
      description: doc.querySelector('metadata > desc')?.textContent,
      points: [...doc.querySelectorAll('trkpt')].map(p => [p.getAttribute('lat'), p.getAttribute('lon')]),
    };
  }, xml);
  assert(points.length > 100);
  let previous = -1;
  for (const section of sections) {
    const index = description.indexOf(section.label);
    assert(index > previous, section.label);
    assert.equal(description.lastIndexOf(section.label), index);
    assert(description.includes(section.description));
    previous = index;
  }
  assert(description.includes(new URL(sourceUrl).hostname));
  assert(!description.includes('FeatureServer/17'));
  return points;
}

(async () => {
  const browser = await (safari ? webkit.launch() : chromium.launch({ channel: 'chrome' }));
  try {
    for (const [id, { sections, sourceUrl }] of Object.entries(TECHNICAL_FALLBACK_DATA)) {
      const indiana = sections[0].id.startsWith('in-');
      if (process.env.RM_INDIANA && !indiana) continue;
      if (process.env.RM_IDAHO && new URL(sourceUrl).hostname !== 'gisp.itd.idaho.gov') continue;
      if (process.env.RM_CONNECTICUT && !sourceUrl.includes('/CTDOT_State_Routes_and_Local_Roads/')) continue;
      if (alabama && (indiana || !sourceUrl.includes('/HPMS_National_2024_FullJoin_FHWA/'))) continue;
      if (arkansas && new URL(sourceUrl).hostname !== 'gis.ardot.gov') continue;
      for (const width of arkansas ? [safari ? 390 : 1366] : [390, 1366]) {
        let forward;
        for (const reversed of [false, true]) {
          const page = await browser.newPage({ viewport: { width, height: 844 } });
          page.setDefaultTimeout(18000);
          const button = name => page.getByRole('button', { name, exact: true });
          await page.route(/tile\.|tiles\.|tile.openstreetmap/, r => r.abort());
          await page.goto(origin + '/routes/' + id, { waitUntil: 'domcontentloaded' });
          await button('Download GPX track').waitFor();
          if (reversed) await page.locator('button[aria-label^="Reverse direction for"]').first().click();
          const notes = reversed ? [...sections].reverse() : sections;
          await page.getByText(notes[0].label, { exact: true }).first().waitFor({ state: 'attached' });
          const points = await download(page, button('Download GPX track'), notes, sourceUrl);
          if (reversed && separateReturns[id]) {
            const road = require('../src/data/reverseRoads.json').find(r =>
              r.title === require('../docs/catalog/' + separateReturns[id] + '.json')[0].title);
            const line = require('../src/lib/polyline.ts').decodePolyline5(road.reverse.polyline);
            assert.deepEqual(points.map(pair => pair.map(Number)), line.map(p => [p.lat, p.lng]));
          } else if (reversed) assert.deepEqual(points, [...forward].reverse());
          else forward = points;
          await page.waitForFunction(() => !!navigator.serviceWorker.controller);
          await page.getByText('Offline & Ride Mode', { exact: true }).click();
          await button('Download offline package').click();
          await button('Update offline package').waitFor();
          await page.context().setOffline(true);
          const response = await page.goto(origin + '/offline.html');
          assert(response.fromServiceWorker());
          assert.deepEqual(await download(page, button('Download GPX'), notes, sourceUrl), points);
          await button('Open Ride Mode').click();
          assert.deepEqual(await download(page, page.locator('#ride-gpx-btn'), notes, sourceUrl), points);
          console.log(id, width, reversed ? 'reverse' : 'forward', points.length, 'points verified');
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.stack.slice(0, 500)); process.exitCode = 1; });
