// Run only against disposable local Supabase with auto-confirm and LOCAL_ANON_KEY.
// Creates one fictional rider, two trips and one revoked link. Requires Chrome and Playwright.
const { chromium } = require('playwright');
const { randomBytes } = require('node:crypto');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const api = 'http://127.0.0.1:54321';
const key = process.env.LOCAL_ANON_KEY?.trim();
if (!key?.startsWith('sb_publishable_')) {
  const payload = key?.split('.')[1];
  if (!payload || JSON.parse(Buffer.from(payload, 'base64url')).role !== 'anon') {
    throw Error('Use a disposable LOCAL_ANON_KEY');
  }
}

async function verify(page, origin) {
  page.setDefaultTimeout(10000);
  await page.route('**/*', route => [api, origin].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const button = name => page.getByRole('button', { name, exact: true });
  await page.goto(origin);
  await button('Account').click();
  await page.getByText('Sign in or register', { exact: true }).click();
  await button('Create account').click();
  const id = 'demo' + randomBytes(6).toString('hex');
  await page.locator('[name=username]').fill(id);
  await page.locator('[name=email]').fill(id + '@example.test');
  await page.locator('[name=password]').fill(randomBytes(18).toString('hex') + 'aA1!');
  await button('Register').click();
  const signedIn = page.locator('.rider-pill-name').filter({ hasText: id });
  await button('Finish profile').or(signedIn).waitFor({ state: 'attached' });
  if (await button('Finish profile').isVisible()) await button('Finish profile').click();
  await signedIn.waitFor({ state: 'attached' });
  await page.goto(origin + '/my-list?tab=trips');
  await page.getByText('Plan your first multi-day ride').waitFor();
  const name = page.locator('#trip-name-input');
  const selector = page.getByLabel('Select trip itinerary');
  const path = api + '/rest/v1/rider_trips*';
  for (const [index, action] of ['Save trip', 'Save trip', 'Create share link & QR'].entries()) {
    if (index !== 1) {
      await page.getByLabel('New trip name').fill('Draft ' + index);
      await button('New trip').click();
    }
    const gate = Promise.withResolvers();
    const started = Promise.withResolvers();
    await page.route(path, async route => {
      if (!['POST', 'PATCH'].includes(route.request().method())) return route.fallback();
      const response = await route.fetch({ maxRedirects: 0 });
      started.resolve();
      await gate.promise;
      await route.fulfill({ response });
    });
    const edit = 'Edited during save ' + index;
    try {
      await button(action).click();
      await Promise.race([started.promise, page.waitForTimeout(8000).then(() => { throw Error('Missing trip write'); })]);
      assert.ok(await button('New trip').isDisabled());
      assert.ok(await selector.isDisabled());
      await name.fill(edit);
    } finally {
      gate.resolve();
    }
    if (index === 2) {
      const url = new URL(await page.getByLabel('Generated share URL').inputValue());
      assert.equal(url.origin, origin);
      const guest = await page.context().browser().newPage({ serviceWorkers: 'block' });
      guest.setDefaultTimeout(8000);
      await guest.route('**/*', route => [api, origin].includes(new URL(route.request().url()).origin)
        ? route.continue() : route.abort());
      await guest.goto(url.href);
      await guest.getByRole('heading', { name: 'Draft 2', exact: true }).waitFor();
      assert.doesNotMatch(await guest.locator('body').innerText(), /Edited during save/);
      await guest.close();
      await button('Revoke').click();
      await button('Revoke').waitFor({ state: 'hidden' });
    }
    await button('Save trip').waitFor();
    await page.unroute(path);
    assert.equal(await name.inputValue(), edit);
    await page.getByText(/You have unsaved edits/).waitFor();
    console.log('Preserved edit during', ['insert', 'update', 'share'][index]);
  }
  const written = page.waitForResponse(r => r.url().startsWith(api + '/rest/v1/rider_trips') && r.request().method() === 'PATCH');
  await button('Save trip').click();
  assert.equal((await written).status(), 200);
  await page.getByText(/You have unsaved edits/).waitFor({ state: 'hidden' });
  await page.reload();
  await selector.selectOption({ label: 'Edited during save 2 (1d)' });
  assert.equal(await selector.locator('option').count(), 2);
  assert.equal(await name.inputValue(), 'Edited during save 2');
  console.log('Verified persisted revision and trip count');
}

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-trip-save-'));
  let server, browser;
  try {
    await build({
      define: {
        'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(api),
        'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(key),
        'import.meta.env.VITE_LOCAL_DEMO': '"false"',
      }, build: { outDir }, logLevel: 'error',
    });
    server = await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ channel: 'chrome' });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
    await verify(page, 'http://127.0.0.1:' + server.httpServer.address().port);
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
