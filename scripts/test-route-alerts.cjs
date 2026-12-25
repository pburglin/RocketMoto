// RM-108/204. Read public Rim Road. Intercept conditions with synthetic data. No writes.
const { chromium } = require('playwright'), assert = require('node:assert/strict'), origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';
(async () => {
    const browser = await chromium.launch({ channel: 'chrome' });
    try {
        for (let width of [390, 1366]) {
            let p = await browser.newPage({ viewport: { width, height: 840 }, serviceWorkers: 'block' });
            p.setDefaultTimeout(18000);
            let unit = 'mi';
            await p.addInitScript(u => localStorage.setItem('rocketmoto.guestDistanceUnit.v1', u), unit);
            await p.route(/tile\.|tiles\.|tile.openstreetmap/, r => r.abort());
            const id = 'ddfd0d3c-a0c8-4198-ba24-a791d51122ff';
            await p.route('**/rest/v1/route_conditions?*', r => { let now = Date.now(), stamp = n => new Date(now + n).toISOString(); let base = { route_id: id, lat: 34.4, lng: -111, source_type: 'community_observation', category: 'obstacle', severity: 'hazard', status: 'active', reported_at: stamp(-60000), expires_at: stamp(60000), photo_urls: [] }; const row = (id, summary, other) => ({ ...base, id, summary, ...other }); return r.fulfill({ json: [row('orig', 'Old obstacle', {}), row('resolved', 'Corrected', { reported_at: stamp(-30000), status: 'resolved', supersedes_id: 'orig' }), row('soon', 'Brief closure', { expires_at: stamp(4500), severity: 'closure' }), row('agency', 'Official detour', { source_type: 'official_restriction', lat: 34.5 }), row('rider', 'Rider note', { reported_at: stamp(-30000), lat: 34.6, supersedes_id: 'agency', photo_urls: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='] }), row('secret', 'Private report', { status: 'pending_review' })] }); });
            await p.goto(origin + '/routes/' + id + '#conditions', { waitUntil: 'domcontentloaded' });
            const report = p.locator('#conditions'), pins = p.locator('.rm-map-cond-badge');
            await report.getByText('Brief closure', { exact: true }).waitFor();
            await pins.nth(2).waitFor({ state: 'attached' });
            assert.equal(await pins.count(), 3);
            assert.doesNotMatch(await report.innerText(), /Old obstacle|Private report/i);
            await report.getByText('Brief closure', { exact: true }).waitFor({ state: 'detached', timeout: 8000 });
            assert.equal(await pins.count(), 2);
            assert.match(await report.innerText(), /Official detour/i);
            const view = report.getByRole('button', { name: /View enlarged/i }).first();
            await view.click();
            await report.locator('dialog[open] img').waitFor();
            await p.keyboard.press('Escape');
            await report.locator('dialog[open]').waitFor({ state: 'detached' });
            assert(await view.evaluate(el => document.activeElement === el));
            console.log(width, 'photo Escape and focus, expired, resolved, pending and official pass');
            for (const name of ['confidence', 'photos', 'notes', 'map', 'conditions']) {
                await p.goto(origin + '/routes/' + id + '#' + name, { waitUntil: 'domcontentloaded' });
                const locator = p.locator('#' + name);
                await locator.waitFor({ state: 'attached' });
                assert.equal(await locator.count(), 1);
                await p.waitForFunction(key => document.activeElement?.id === key, name);
                await p.waitForTimeout(1200);
                const pos = await locator.boundingBox();
                assert(pos.y >= 0 && pos.y < 760, name + ' position ' + pos.y);
            }
            console.log(width, 'all 5 section links focused and visible');
            await p.close();
        }
    }
    finally {
        await browser.close();
    }
})();
