// Run with Playwright on NODE_PATH and local Chrome. No live service requests.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-history-'));
  let server, browser;
  try {
    await build({
      // Only this disposable build gets extra history. Maya has 23 entries, Cal has 10.
      plugins: [{
        name: 'profile-history-fixture', enforce: 'pre',
        transform(code, id) {
          if (!id.endsWith('/src/data/seed.ts')) return;
          return code.replace('routes: SEED_ROUTES,', `routes: [
            ...SEED_ROUTES.map(route => ({ ...route, createdBy: 'rider-devon' })),
            ...Array.from({ length: 23 }, (_, i) => ({
              ...SEED_ROUTES[0], id: 'created-' + i, createdBy: 'rider-maya', title: 'Ride ' + i,
            })),
          ],`).replace('completions: [', `completions: [
            ...Array.from({ length: 30 }, (_, i) => ({
              id: 'fixture-' + i, routeId: 'yarnell-hill',
              userId: i < 21 ? 'rider-maya' : 'rider-cal',
              completedAt: new Date(Date.UTC(2026, 0, i+1)).toISOString(),
              note: 'Fixture ' + i,
            })),`);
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
      await page.goto('http://127.0.0.1:' + server.httpServer.address().port + '/profile');
      const switchTo = async name => {
        await page.getByRole('button', { name: 'Switch demo rider' }).click();
        await page.getByRole('menuitem', { name }).click();
      };
      const history = page.locator('.panel').filter({ has: page.getByRole('heading', { name: /Completion history/i }) });
      const rows = history.getByRole('button', { name: 'Remove completion entry' });
      const more = history.locator('.leaderboard-more-wrap .leaderboard-more-btn');
      const log = page.locator('.panel').filter({ has: page.getByRole('heading', { name: /Personal log/i }) }).last();
      const created = page.getByRole('heading', { name: /My Created Routes/i }).locator('../..');
      const control = '.leaderboard-more-wrap .leaderboard-more-btn';
      const verifyOthers = async (logCount, cardCount, total = 23) => {
        assert.equal(await log.locator('article.passport-history-item').count(), logCount);
        assert.equal(await created.locator('.route-grid > *').count(), cardCount);
        assert.equal(await log.locator(control).count(), Number(logCount < total));
        assert.equal(await created.locator(control).count(), Number(cardCount > 0 && cardCount < 23));
      };
      const check = async (visible, total) => {
        await history.getByRole('heading').filter({ hasText: '(' + total + ')' }).waitFor();
        assert.equal(await rows.count(), visible);
        assert.equal(await history.getByRole('link').count(), visible);
        assert.equal(await more.count(), Number(visible < total));
        if (visible < total) assert.equal((await more.innerText()).trim(), 'More');
        assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      };
      await switchTo(/Maya Ortega/);
      await check(10, 23);
      const initial = await history.getByRole('link').allTextContents();
      await more.focus();
      await page.keyboard.press('Enter');
      await check(20, 23);
      assert.deepEqual((await history.getByRole('link').allTextContents()).slice(0,10), initial);
      await more.click();
      await check(23, 23);
      await verifyOthers(10, 10);
      await log.getByRole('button', { name: 'Add check-in' }).first().click();
      await log.locator(control).click();
      await verifyOthers(20, 10);
      await log.getByRole('button', { name: 'Close', exact: true }).first().click();
      await created.locator(control).click();
      await verifyOthers(20, 20);
      await log.locator(control).click();
      await created.locator(control).click();
      await verifyOthers(23, 23);
      await check(23, 23);
      await switchTo(/Cal Henderson/);
      await check(10, 10);
      await verifyOthers(10, 0, 10);
      await switchTo(/Maya Ortega/);
      await check(10, 23);
      await verifyOthers(10, 10);
      await page.reload();
      await switchTo(/Maya Ortega/);
      await check(10, 23);
      await verifyOthers(10, 10);
      await page.close();
      console.log('Profile history passed at', width);
    }
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
