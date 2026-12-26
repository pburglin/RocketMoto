// Guest browser checks. RM_PREVIEW may point to the local production preview or a deployed build.
const { chromium, webkit } = require('playwright');
const assert = require('node:assert/strict');
const origin = process.env.RM_PREVIEW || 'http://127.0.0.1:44151';

(async () => {
  for (const [engine, width] of [[chromium, 1366], [webkit, 390], [chromium, 320]]) {
    const browser = await engine.launch(engine === chromium ? { channel: 'chrome' } : {});
    try {
      const page = await browser.newPage({ viewport: { width, height: 850 }, reducedMotion: 'reduce' });
      page.setDefaultTimeout(10000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(origin + '/faq', { waitUntil: 'domcontentloaded' });
      const faq = page.locator('.faq');
      const search = faq.getByRole('searchbox', { name: 'Search questions and answers' });
      await search.waitFor();
      await page.evaluate(() => document.fonts.ready);
      if (process.env.FAQ_SHOTS) await page.screenshot({ path: process.env.FAQ_SHOTS + width + '.png' });
      const topics = faq.getByRole('navigation', { name: 'FAQ topics' }).getByRole('link');
      assert.equal(await topics.count(), 8);
      const count = await faq.locator('summary').count();
      assert.ok(count >= 38);
      await topics.filter({ hasText: 'Plan a round trip' }).click();
      await page.waitForFunction(() => {
        const y = document.querySelector('#faq-loops').getBoundingClientRect().top;
        return y >= 64 && y < 300;
      });
      const loop = faq.locator('summary').filter({ hasText: 'Suggest up to 3 loops' });
      await loop.focus();
      await page.keyboard.press('Enter');
      await faq.getByText('Peoria, AZ', { exact: true }).first().waitFor();
      await search.fill('missing search term 98765');
      await faq.getByRole('button', { name: 'Show all topics' }).click();
      assert.equal(await faq.locator('summary').count(), count);
      await search.fill('peoria paved');
      assert.equal(await faq.locator('summary').count(), 1);
      await search.fill('GPS');
      await faq.locator('summary').filter({ hasText: 'GPS' }).first().waitFor();
      await faq.getByRole('button', { name: 'Clear search' }).click();
      await faq.locator('details').evaluateAll(items => items.forEach(el => { el.open = true; }));
      const examples = faq.getByRole('button', { name: /Enlarge screenshot/ });
      assert.equal(await examples.count(), 8);
      for (const button of await examples.all()) {
        await button.click();
        const dialog = faq.getByRole('dialog');
        await dialog.waitFor();
        await dialog.locator('img').evaluate(img => img.decode());
        assert.ok(await dialog.locator('img').evaluate(img => img.alt.length && img.naturalWidth > 500));
        await dialog.getByRole('button', { name: 'Zoom in' }).click();
        await dialog.getByRole("button", { name: "Fit to screen" }).waitFor();
        await page.waitForFunction(el => el.scrollWidth > el.clientWidth, await dialog.locator(".faq-photo-view").elementHandle());
        await dialog.getByRole('button', { name: 'Fit to screen' }).click();
        await page.keyboard.press('Escape');
        await dialog.waitFor({ state: 'hidden' });
        await page.waitForFunction(el => document.activeElement === el, await button.elementHandle());
      }
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      await page.goto(origin + '/routes/ddfd0d3c-a0c8-4198-ba24-a791d51122ff', { waitUntil: 'domcontentloaded' });
      await page.getByRole('tab', { name: 'Plan my ride' }).click();
      await page.selectOption('#re-time-budget', '240');
      const [help] = await Promise.all([
        page.waitForEvent('popup'),
        page.getByRole('link', { name: /How loops work/ }).click(),
      ]);
      await help.locator('#plan-peoria-loop[open]').waitFor();
      await help.waitForFunction(() => {
        const top = document.querySelector('#plan-peoria-loop').getBoundingClientRect().top;
        return top >= 64 && top < 300;
      });
      await help.close();
      assert.equal(await page.inputValue('#re-time-budget'), '240');
      assert.deepEqual(errors, []);
      console.log(engine.name(), width, count, 'answers and 8 screenshots passed');
    } finally {
      await browser.close();
    }
  }
})();
