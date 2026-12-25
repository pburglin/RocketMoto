// RM-101. Run against a live-configured preview. All backend calls intercepted with synthetic responses.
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
            await p.route('**/*', r => new URL(r.request().url()).origin === origin ? r.continue() : r.abort());
            const { encodePolyline5 } = await import('../src/lib/polyline.ts'), id = '11111111-1111-4111-8111-111111111111';
            const A = { lat: 34, lng: -111 }, B = { lat: 34.04, lng: -111 }, C = { lat: 34.04, lng: -110.96 }, D = { lat: 34, lng: -110.96 }, geo = { type: 'Point', coordinates: [-111, 34] }, waypoints = [A, B, A], original = [A, B, C, D, A];
            let kind = '', hits = 0;
            await p.route('**/rest/v1/**', async (r) => {
                let u = new URL(r.request().url()), t = u.pathname.split('/').pop(), data = [];
                if (t === 'routes' && u.searchParams.get('id') === 'eq.' + id)
                    data = [{ id, title: 'Synthetic loop', description: 'Fixture', created_by: id, created_at: '2023-12-10T00:00:00Z', start_point: geo, end_point: geo, distance: 15, duration: '01:00:00', route_tags: [{ tag: 'dirt' }] }];
                if (t === 'route_stages') {
                    hits++;
                    if (kind === 'error' && hits > 1)
                        return r.fulfill({ status: 500, json: { code: 'XX000', message: 'Synthetic failure' } });
                    data = [{ details: { waypoints, surface: 'gravel', trailVerified: true, importedFromGpx: true, preservedTrack: original, verifiedAt: kind === 'undated' ? null : '2024-01-01', provenanceSource: 'Fixture GPX' } }];
                }
                if (t === 'route_road_cache')
                    data = [{ waypoints, polyline: encodePolyline5(kind === 'bypass' ? waypoints : original), duration_minutes: 60, distance_km: 15 }];
                await r.fulfill({ json: data, headers: { 'content-range': '0-0/1' } });
            });
            for (kind of ['matched', 'undated', 'bypass', 'error']) {
                hits = 0;
                await p.goto(origin + '/routes/' + id, { waitUntil: 'domcontentloaded' });
                let panel = p.locator('[aria-label="Route confidence and provenance"]');
                let button = p.getByText('Download GPX track', { exact: true }).first();
                if (kind === 'error') {
                    let retry = p.getByRole('button', { name: 'Retry loading saved track details', exact: true });
                    await retry.waitFor();
                    assert.equal(await button.count(), 0);
                    assert.equal(await panel.count(), 0);
                    kind = 'retry';
                    await retry.click();
                }
                await panel.waitFor();
                let copy = await panel.innerText();
                if (kind === 'matched' || kind === 'retry')
                    assert.match(copy, /VERIFIED TRACK/);
                else
                    assert.doesNotMatch(copy, /VERIFIED TRACK/);
                if (kind === 'bypass')
                    assert.match(copy, /Loop \/ trail bypass detected/);
                let d = p.waitForEvent('download');
                await button.click();
                let xml = require('fs').readFileSync(await (await d).path(), 'utf8');
                let pts = [...xml.matchAll(/<trkpt\s+lat="([^"]+)"\s+lon="([^"]+)"/g)].map(m => ({ lat: +m[1], lng: +m[2] }));
                assert.deepEqual(pts, original);
                if (kind === 'bypass')
                    assert.match(xml, /mismatch/i);
                console.log(width, kind, hits, 'confidence and GPX OK');
            }
            await p.close();
        }
    }
    finally {
        await browser.close();
    }
})();
