// Browser-only catalog fixtures. Never writes to a backend or launches navigation.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { decodePolyline5 } = require('./catalog-corridors.mjs');
const { buildGoogleMapsSegments } = require('../src/lib/trailFidelity.ts');
const entries = require('../src/data/reverseRoads.json');
const drafts = [
  ...require('../docs/catalog/turkey-aegean.json'),
  ...require('../docs/catalog/turkey-coasts.json'),
  ...require('../docs/catalog/turkey-highways.json'),
  ...require('../docs/catalog/arizona-sr86.json'),
  ...require('../docs/catalog/arizona-sr95.json'),
  ...require('../docs/catalog/washington-sr14.json'),
  ...require('../docs/catalog/arizona-sr90.json'),
  ...require('../docs/catalog/arizona-sr92.json'),
  ...require('../docs/catalog/arizona-us70.json'),
  ...require('../docs/catalog/arizona-us89.json'),
  ...require('../docs/catalog/arizona-us93-south.json'),
  ...require('../docs/catalog/arizona-us60-west.json'),
  ...require('../docs/catalog/arizona-us93.json'),
  ...require('../docs/catalog/netherlands-oesterdam.json'),
  ...require('../docs/catalog/netherlands-lauwersmeer.json'),
  ...require('../docs/catalog/netherlands-maasduinen.json'),
  ...require('../docs/catalog/netherlands-achterhoek.json'),
  ...require('../docs/catalog/netherlands-brabant.json'),
  ...require('../docs/catalog/netherlands-flevoland.json'),
  ...require('../docs/catalog/netherlands-highways.json'),
  ...require('../docs/catalog/netherlands-veluwe-ijssel.json'),
  ...require('../docs/catalog/france-highways.json'),
  ...require('../docs/catalog/nevada-spring-mountains.json'),
  ...require('../docs/catalog/morocco-highways.json'),
  ...require('../docs/catalog/nevadasr225.json'),
  ...require('../docs/catalog/utah-little-cottonwood.json'),
];
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';
const id = '11111111-1111-4111-8111-111111111111';
const stressGuidance = process.env.RM_TEST_GUIDANCE === '1';
async function checkGuidance(page, selector, saved) {
  const box = page.locator(selector);
  await box.waitFor();
  assert.equal(await box.locator('h3').textContent(), saved ? 'Saved road guidance' : 'Road guidance');
  assert.match(await box.innerText(), /separately routed path/);
  assert.doesNotMatch(await box.innerText(), /Fixture end restriction/);
  await box.locator('summary').click();
  assert.match(await box.innerText(), /Fixture end restriction/);
  assert.equal(await box.locator('img').count(), 0);
  const layout = await box.evaluate(el => ({
    width: el.clientWidth, content: el.scrollWidth, right: el.getBoundingClientRect().right, viewport: innerWidth, pageWidth: document.documentElement.scrollWidth,
  }));
  assert(layout.content <= layout.width + 1 && layout.right <= layout.viewport && (selector !== "#ride-road-guidance" || layout.pageWidth <= layout.viewport), selector + ' ' + JSON.stringify(layout));
  await box.locator('summary').click();
}
async function checkFile(page, button, track) {
  await button.waitFor().catch(async e => { console.log((await page.locator("body").innerText()).slice(0,1100));throw e });
  const [file] = await Promise.all([page.waitForEvent('download'), button.click()]);
  const xml = fs.readFileSync(await file.path(), 'utf8');
  if (track.reverseCheck) assert.match(xml, /separately routed path/);
  const actual = Array.from(xml.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)"/g), m => [+m[1], +m[2]]);
  assert.deepEqual(actual, decodePolyline5(track.polyline).map(p => [p.lat, p.lng]));
}
(async () => {
  const browser = process.env.RM_WEBKIT ? await webkit.launch() : await chromium.launch({ channel: 'chrome' });
  try {
    const requested = process.env.RM_REVERSE_TITLES?.split('|') ?? [];
    const selected = requested.length ? entries.filter(e => requested.includes(e.title)) : entries;
    if (requested.length) assert.equal(selected.length, requested.length, 'Unknown or repeated route title');
    for (const entry of selected) {
      const draft = drafts.find(r => r.title === entry.title);
      const details = stressGuidance ? {
        ...draft.details,
        roadNotes: draft.details.roadNotes + ' ' + 'X'.repeat(650) + ' <img src="invalid"> Fixture end restriction.',
      } : draft.details;
      for (const width of [390, 1366]) {
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        page.on("pageerror", e => console.log(e.message.slice(0,200)));
        page.setDefaultTimeout(14000);
        await page.context().route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
        // Serve synthetic catalog rows inside this isolated page. WebKit can
        // reject a cross-origin preflight before Playwright sees the fixture.
        await page.addInitScript(({ id, draft, details }) => {
          const geo = p => ({ type: 'Point', coordinates: [p.lng, p.lat] });
          const network = window.fetch.bind(window);
          window.fetch = async (input, init) => {
            const u = new URL(input instanceof Request ? input.url : input, location.href);
            if (!u.pathname.startsWith('/rest/v1/')) return network(input, init);
            const table = u.pathname.split('/').pop();
            let data = [];
            if (table === 'routes' && u.searchParams.get('id') === 'eq.' + id) {
              data = [{ id, title: draft.title, description: draft.description, created_by: id,
                created_at: '2026-12-20T00:00:00Z', start_point: geo(draft.start), end_point: geo(draft.end),
                distance: draft.distanceKm, duration: new Date(draft.durationMinutes * 60000).toISOString().slice(11, 19), route_tags: [] }];
            }
            if (table === 'route_stages') data = [{ route_id: id, details }];
            if (table === 'route_road_cache') data = [{ waypoints: draft.details.waypoints,
              polyline: draft.roadCache.polyline, distance_km: draft.distanceKm, duration_minutes: draft.durationMinutes }];
            return Response.json(data, { headers: { 'content-range': '0-0/1' } });
          };
        }, { id, draft, details });
        await page.goto(origin + '/routes/' + id, { waitUntil: 'domcontentloaded' });
        const button = name => page.getByRole('button', { name, exact: true });
        for (const state of ['forward', 'reverse', 'reload']) {
          if (state === 'reverse') await page.locator('button[aria-label^="Reverse direction for"]').first().click();
          if (state === 'reload') await page.reload({ waitUntil: 'domcontentloaded' });
          const track = state === 'forward' ? { ...draft.roadCache, waypoints: draft.details.waypoints } : { ...entry.reverse, reverseCheck: true };
          await checkFile(page, button('Download GPX track'), track);
          const urls = await page.locator('a[href*="google.com/maps/dir/"]').evaluateAll(links => links.map(a => a.href));
          for (const segment of buildGoogleMapsSegments(track.waypoints)) assert(urls.includes(segment.url), entry.title);
        }
        await page.waitForFunction(() => !!navigator.serviceWorker.controller);
        await page.getByText('Offline & Ride Mode', { exact: true }).click();
        if (stressGuidance) {
          await button('Enter Ride Mode').click();
          await checkGuidance(page, '.rm-ride-guidance', false);
          await button('Exit Ride Mode').click();
        }
        await button('Download offline package').click();
        await button('Update offline package').waitFor();
        if (stressGuidance) {
          await button('Enter Ride Mode').click();
          await checkGuidance(page, '.rm-ride-guidance', true);
          await button('Exit Ride Mode').click();
        }
        await page.context().setOffline(true);
        const response = await page.goto(origin + '/offline.html');
        assert(response.fromServiceWorker());
        await checkFile(page, button('Download GPX'), { ...entry.reverse, reverseCheck: true });
        if (stressGuidance) {
          await button('Open Ride Mode').click();
          await checkGuidance(page, '#ride-road-guidance', true);
          assert.equal(await page.locator('#gps-toggle-btn').getAttribute('aria-pressed'), 'false');
        }
        console.log(width, entry.title, 'verified');
        await page.close();
      }
    }
  } finally {
    await browser.close();
  }
})().catch(e => { console.error(e.message.slice(0, 650)); process.exitCode = 1; });
