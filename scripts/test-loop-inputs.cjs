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
            await p.route('**/route/v1/**', r => r.abort());
            await p.goto(origin + '/routes/ddfd0d3c-a0c8-4198-ba24-a791d51122ff', { waitUntil: 'domcontentloaded' });
            await p.getByRole('tab', { name: 'Plan my ride' }).click();
            const planner = p.getByRole('tabpanel', { name: 'Plan my ride' }), budget = planner.locator('#re-time-budget'), suggest = planner.getByRole('button', { name: /Suggest up to/ });
            await planner.locator('#re-origin-select').selectOption('Peoria, AZ');
            await budget.selectOption('240');
            await suggest.click();
            await suggest.waitFor();
            const cards = planner.locator('article.re-card').filter({ hasText: 'Save plan' });
            const names = await cards.locator('h3').allTextContents();
            assert(names.length > 0 && names.length <= 3 && new Set(names).size === names.length);
            assert(await cards.first().getByText('GPX blocked', { exact: true }).isDisabled());
            await cards.first().getByText('Save plan', { exact: true }).click();
            await planner.getByText(/Saved loop plans \(1\)/).waitFor();
            await budget.selectOption('60');
            assert.equal(await cards.count(), 0);
            await planner.getByText(/Saved loop plans \(1\)/).waitFor();
            await planner.locator("#re-origin-select").selectOption("custom");
            await planner.locator("#re-origin-custom").fill("-72.5,15.5");
            await suggest.click();
            await suggest.waitFor();
            await planner.getByText('No matching loops found').waitFor();
            console.log(width, names, 'saved plan retained and stale results cleared');
            await p.close();
        }
    }
    finally {
        await browser.close();
    }
})();
