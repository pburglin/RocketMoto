// Run with Playwright on NODE_PATH and local Chrome. No live service requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const { decodePolyline5 } = require('./catalog-corridors.mjs');
const entries = require('../src/data/reverseRoads.json');
const drafts = [
  ...require('../docs/catalog/turkey-coasts.json'),
  ...require('../docs/catalog/turkey-highways.json'),
  ...require('../docs/catalog/arizona-sr86.json'),
  ...require('../docs/catalog/arizona-sr95.json'),
  ...require('../docs/catalog/washington-sr14.json'),
  ...require('../docs/catalog/arizona-sr92.json'),
  ...require('../docs/catalog/arizona-us89.json'),
  ...require('../docs/catalog/arizona-us93-south.json'),
  ...require('../docs/catalog/netherlands-oesterdam.json'),
  ...require('../docs/catalog/netherlands-lauwersmeer.json'),
  ...require('../docs/catalog/netherlands-highways.json'),
  ...require('../docs/catalog/netherlands-veluwe-ijssel.json'),
  ...require('../docs/catalog/france-highways.json'),
  ...require('../docs/catalog/nevada-spring-mountains.json'),
  ...require('../docs/catalog/morocco-highways.json'),
  ...require('../docs/catalog/arizona-us60-west.json'),
  ...require('../docs/catalog/arizona-us93.json'),
  ...require('../docs/catalog/nevadasr225.json'),
  ...require('../docs/catalog/utah-little-cottonwood.json'),
];
const fixtures = entries.map(({ title }, i) => {
  const draft = drafts.find(d => d.title === title);
  assert.ok(draft, 'Missing catalog draft for ' + title);
  const waypoints = draft.details.waypoints;
  return {
    id: 'review-' + i, title, waypoints,
    startPoint: draft.start, endPoint: draft.end,
    roadCache: { ...draft.roadCache, waypoints },
    distanceKm: draft.distanceKm, durationMinutes: draft.durationMinutes,
    surface: 'paved', tags: ['street'],
  };
});

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-trips-'));
  let server, browser;
  try {
    await build({
      // Inject catalog fixtures into a temporary build only.
      plugins: [{
        name: 'return-trip-fixture',
        enforce: 'pre',
        transform(code, id) {
          if (!id.endsWith('/src/data/seed.ts')) return;
          return code.replace('routes: SEED_ROUTES,',
            'routes: ' + JSON.stringify(fixtures) + '.map(r => ({ ...SEED_ROUTES[0], ...r })),');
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
      await create('Return ride');
      await page.locator('#trip-private-note').fill('owner-only-marker');
      await button('Add day').click();
      const expected = [];
      for (const day of [1, 2]) {
        for (const [i, fixture] of fixtures.entries()) {
          await page.getByLabel('Add route to Day ' + day).selectOption(fixture.id);
          await button('Add ride').nth(day - 1).click();
          const reverse = i % 2 === day % 2;
          if (reverse) await button('Reverse').last().click();
          expected.push(decodePolyline5(reverse ? entries[i].reverse.polyline : fixture.roadCache.polyline));
        }
      }
      const download = page.waitForEvent('download');
      await button('Export GPX').click();
      const xml = readFileSync(await (await download).path(), 'utf8');
      assert.doesNotMatch(xml, /owner-only-marker/);
      const result = await page.evaluate(text => {
        const doc = new DOMParser().parseFromString(text, 'application/xml');
        const points = (node, tag) => [...node.querySelectorAll(tag)].map(el =>
          ({ lat: Number(el.getAttribute('lat')), lng: Number(el.getAttribute('lon')) }));
        return {
          tracks: [...doc.querySelectorAll('trk')].map(el => points(el, 'trkpt')),
          connectors: [...doc.querySelectorAll('rte')].map(el => points(el, 'rtept')),
        };
      }, xml);
      assert.deepEqual(result.tracks, expected);
      const connectors = expected.flatMap((track, i) =>
        (i + 1) % fixtures.length === 0 ? [] : [[track.at(-1), expected[i + 1][0]]]);
      assert.deepEqual(result.connectors, connectors);
      console.log(width, result.tracks.length, 'tracks and', connectors.length, 'connectors verified');
      await page.close();
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
