// Guest-only Chrome smoke. No GPS requests or rider account changes.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { TECHNICAL_FALLBACK_DATA } = require('../src/lib/technicalFallback.ts');
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';

async function download(page, button, sections) {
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
  assert(description.includes('services6.arcgis.com'));
  assert(!description.includes('FeatureServer/17'));
  return points;
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    for (const [id, { sections }] of Object.entries(TECHNICAL_FALLBACK_DATA)) {
      for (const width of [390, 1366]) {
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
          const points = await download(page, button('Download GPX track'), notes);
          if (reversed) assert.deepEqual(points, [...forward].reverse());
          else forward = points;
          await page.waitForFunction(() => !!navigator.serviceWorker.controller);
          await page.getByText('Offline & Ride Mode', { exact: true }).click();
          await button('Download offline package').click();
          await button('Update offline package').waitFor();
          await page.context().setOffline(true);
          const response = await page.goto(origin + '/offline.html');
          assert(response.fromServiceWorker());
          assert.deepEqual(await download(page, button('Download GPX'), notes), points);
          await button('Open Ride Mode').click();
          assert.deepEqual(await download(page, page.locator('#ride-gpx-btn'), notes), points);
          console.log(id, width, reversed ? 'reverse' : 'forward', points.length, 'points verified');
          await page.close();
        }
      }
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error.message.slice(0, 500)); process.exitCode = 1; });
