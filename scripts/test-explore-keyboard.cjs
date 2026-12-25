// RM-102 / RM-103. Run with Chrome installed and Playwright on NODE_PATH.
// Build an isolated demo and abort every external request (including map tiles).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const waitFrames = page =>
  page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

const activePinInfo = page =>
  page.evaluate(() => {
    const el = document.activeElement;
    if (!el) return null;
    return {
      tag: el.tagName,
      isPin: el.classList.contains('rm-explore-pin'),
      isCluster: el.classList.contains('rm-explore-cluster'),
      isHovered: el.classList.contains('is-hovered'),
      isSelected: el.classList.contains('is-selected'),
      ariaLabel: el.getAttribute('aria-label'),
      ariaPressed: el.getAttribute('aria-pressed'),
    };
  });

async function checkExploreKeyboard(browser, width, origin) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(5000);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    return url.origin === origin ? route.continue() : route.abort();
  });

  const button = name => page.getByRole('button', { name, exact: true });
  const switchTo = async index => {
    await button('Switch demo rider').click();
    await page.getByRole('menuitem').nth(index).click();
  };
  const pinByLabel = label =>
    page.locator(`.rm-explore-pin[aria-label=${JSON.stringify(label)}]`);

  try {
    await page.goto(`${origin}/search`);
    const pins = page.locator('.rm-explore-pin');
    const cards = page.locator('.explore-card-slot');
    await pins.first().waitFor();
    await cards.first().waitFor();

    // Blocked external tiles should show the degraded notice while keeping pins and list usable.
    await page.locator('.explore-tile-error-banner').waitFor();
    assert.ok((await pins.count()) > 0, `expected map pins with tiles blocked (${width}px)`);
    assert.ok((await cards.count()) > 0, `expected route cards with tiles blocked (${width}px)`);

    const modes = page.locator('[aria-label="Explore view mode"]');
    for (const name of ['List', 'Map', 'Split']) {
      const control = modes.getByRole('button', { name, exact: true });
      await control.click();
      assert.equal(await control.getAttribute('aria-pressed'), 'true');
    }
    await pins.first().waitFor();
    if (width < 960) {
      await page.locator('[aria-label="Sheet size"]').getByRole('button', {name:'Map'}).click();
      assert.equal(await cards.first().isVisible(), false);
    }

    // Keyboard focus on a single map pin: focus must remain with visual hover.
    const targetPin = pins.first();
    const label = await targetPin.getAttribute('aria-label');
    assert.ok(label, `pin must expose an aria-label (${width}px)`);
    const title = label.replace(/\s+\([^)]+\)$/, '');

    await targetPin.focus();
    await waitFrames(page);
    const afterFocus = await activePinInfo(page);
    assert.equal(afterFocus?.isPin, true, `focus must remain on a map pin after focus (${width}px)`);
    assert.equal(afterFocus?.ariaLabel, label, `focus must remain on the same pin after focus (${width}px)`);
    assert.equal(afterFocus?.isHovered, true, `focused pin must show visual hover state (${width}px)`);

    const linkedCard = page.locator('.explore-card-slot').filter({ hasText: title }).first();
    assert.ok(
      await linkedCard.evaluate(el => el.classList.contains('is-highlighted')),
      `linked card should highlight when pin is focused (${width}px)`,
    );

    // Enter selects the pin, opens the preview, synchronizes the linked card, and keeps focus.
    const preview = page.locator('.explore-pin-preview');
    await page.keyboard.press('Enter');
    await preview.waitFor();
    await waitFrames(page);
    const afterEnter = await activePinInfo(page);
    assert.equal(afterEnter?.ariaLabel, label, `focus must remain on the same pin after Enter (${width}px)`);
    assert.equal(afterEnter?.ariaPressed, 'true', `pin must report aria-pressed=true after Enter (${width}px)`);
    assert.equal(afterEnter?.isSelected, true, `pin must have selected state after Enter (${width}px)`);
    assert.ok(
      (await preview.locator('.explore-pin-preview-title').innerText()).toLowerCase().includes(title.toLowerCase()),
      `preview title should match selected pin (${width}px)`,
    );
    assert.ok(
      await linkedCard.evaluate(el => el.classList.contains('is-selected')),
      `linked card must synchronize selection on Enter (${width}px)`,
    );

    await linkedCard.waitFor();
    // Escape clears selection and preview while keeping focus on the same pin.
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });
    await waitFrames(page);
    const afterEscape = await activePinInfo(page);
    assert.equal(afterEscape?.ariaLabel, label, `focus must remain on the same pin after Escape (${width}px)`);
    assert.equal(afterEscape?.ariaPressed, 'false', `pin must report aria-pressed=false after Escape (${width}px)`);
    assert.equal(afterEscape?.isSelected, false, `pin must clear selected state after Escape (${width}px)`);
    assert.equal(await page.locator('.explore-card-slot.is-selected').count(), 0,
      `linked card selection must clear on Escape (${width}px)`);

    // Space reselects the pin, reopens the preview, re-syncs the card, and keeps focus.
    await page.keyboard.press('Space');
    await preview.waitFor();
    await waitFrames(page);
    const afterSpace = await activePinInfo(page);
    assert.equal(afterSpace?.ariaLabel, label, `focus must remain on the same pin after Space (${width}px)`);
    assert.equal(afterSpace?.ariaPressed, 'true', `pin must report aria-pressed=true after Space (${width}px)`);
    assert.equal(afterSpace?.isSelected, true, `pin must have selected state after Space (${width}px)`);
    assert.ok(
      await pinByLabel(label).evaluate(el => el.classList.contains('is-selected')),
      `selected class must persist on reselected pin (${width}px)`,
    );
    assert.ok(
      await linkedCard.evaluate(el => el.classList.contains('is-selected')),
      `linked card must re-synchronize selection on Space (${width}px)`,
    );

    // Clear preview so cluster activation starts cleanly if a cluster exists at this zoom.
    await page.keyboard.press('Escape');
    await preview.waitFor({ state: 'hidden' });

    const clusters = page.locator('.rm-explore-cluster');
    if ((await clusters.count()) > 0) {
      const beforeClusters = await clusters.count();
      const beforePins = await pins.count();
      const clusterLabel = await clusters.first().getAttribute('aria-label');
      await clusters.first().focus();
      await waitFrames(page);
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        ({ prevClusters, prevPins, prevLabel }) => {
          const nextClusters = document.querySelectorAll('.rm-explore-cluster');
          const nextPins = document.querySelectorAll('.rm-explore-pin');
          const sameLabel = prevLabel && nextClusters[0]?.getAttribute('aria-label') === prevLabel;
          return nextClusters.length !== prevClusters || nextPins.length > prevPins || !sameLabel;
        },
        { prevClusters: beforeClusters, prevPins: beforePins, prevLabel: clusterLabel },
      );
      const afterCluster = await activePinInfo(page);
      assert.ok(afterCluster, `focus target should exist after cluster activation (${width}px)`);
      console.log(`Cluster keyboard activation passed at ${width}px`);
    } else {
      console.log(`No cluster markers present at default zoom for ${width}px`);
    }

    // Open a route through the map and verify Back returns focus to that preview.
    await cards.first().locator('.explore-card-locate-btn').click();
    const open = preview.getByRole('link', { name: 'Open route' });
    const href = await open.getAttribute('href');
    await open.click();
    await page.waitForURL(url => url.pathname === href);
    await page.goBack();
    await page.waitForFunction(href => document.activeElement?.getAttribute('href') === href &&
      document.activeElement?.closest('.explore-pin-preview') !== null, href);
    assert.equal(await open.getAttribute('href'), href);

    // Rider account switch on Explore: rider A's search input and URL must not leak to rider B.
    await switchTo(0);
    const searchInput = page.getByPlaceholder('Route name, region, keyword...');
    const riderAQuery = 'rider-a-private-query';
    await searchInput.fill(riderAQuery);
    await page.waitForURL(url => url.searchParams.get('q') === riderAQuery);

    await switchTo(1);
    await waitFrames(page);
    await page.waitForURL(url => !url.searchParams.has('q'));
    assert.equal(await searchInput.inputValue(), '',
      `rider A search input must not leak to rider B (${width}px)`);
    assert.equal(new URL(page.url()).searchParams.get('q'), null,
      `rider A URL query param must not leak to rider B (${width}px)`);
    assert.doesNotMatch(page.url(), new RegExp(riderAQuery, 'i'),
      `rider A query must not remain in URL for rider B (${width}px)`);

    console.log('Explore keyboard and rider switch checks passed at', width);
  } finally {
    await page.close();
  }
}

(async () => {
  const { build, preview } = await import('vite');
  const outDir = mkdtempSync(join(tmpdir(), 'rocketmoto-explore-kbd-'));
  let server, browser;
  try {
    await build({
      define: {
        'import.meta.env.VITE_SUPABASE_URL': '""',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
        'import.meta.env.VITE_LOCAL_DEMO': '"true"',
      },
      build: { outDir, emptyOutDir: true },
      logLevel: 'error',
    });
    server = await preview({ configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
    browser = await chromium.launch({ channel: 'chrome' });
    const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
    for (const width of [390, 1366]) await checkExploreKeyboard(browser, width, origin);
  } finally {
    await browser?.close();
    server?.httpServer.close();
    rmSync(outDir, { recursive: true, force: true });
  }
})();
