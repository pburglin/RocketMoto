// RM-301. Run with Chrome and Playwright on NODE_PATH. Set RM_WEBKIT=1 for WebKit. Uses a disposable local demo.
const { chromium, webkit } = require('playwright');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const useWebkit = process.env.RM_WEBKIT === '1';

async function launch(profile, width, offline) {
  const ctx = useWebkit
    ? await webkit.launchPersistentContext(profile, {
        viewport: { width, height: 844 },
        offline,
        acceptDownloads: true,
      })
    : await chromium.launchPersistentContext(profile, {
        channel: 'chrome',
        viewport: { width, height: 844 },
        offline,
        args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
      });
  ctx.setDefaultTimeout(7000);
  if (useWebkit) {
    // WebKit does not support Chromium's --host-resolver-rules flag; block non-local traffic explicitly.
    await ctx.route('**/*', route => {
      const requestUrl = route.request().url();
      if (requestUrl.startsWith('data:') || requestUrl.startsWith('blob:')) {
        return route.continue();
      }
      try {
        if (new URL(requestUrl).hostname === '127.0.0.1') {
          return route.continue();
        }
      } catch {}
      return route.abort('failed');
    });
  }
  await ctx.addInitScript(() => {
    window.watches = [];
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition() {},
      watchPosition(ok, fail) { return window.watches.push({ ok, fail }) - 1; },
      clearWatch(id) { window.watches[id].cleared = true; },
    } });
  });
  return ctx;
}

async function checkGps(page, offline) {
  const ui = offline ? page.locator('#ride-mode-panel') : page.locator('.rm-ride-overlay');
  const banner = ui.locator(offline ? '#ride-status-title' : '.rm-ride-banner');
  const cross = ui.locator(offline ? '#metric-cross-track' : '.rm-ride-stat-value').first();
  const click = name => ui.getByRole('button', { name: new RegExp("^" + name + "$", "i") }).click();
  const fix = (i, far = false, accuracy = 5, age = 0) => page.evaluate(([id, away, radius, delay]) => window.watches[id].ok({
    coords: { latitude: away ? 34.5 : 33.9686, longitude: -112.7296, accuracy: radius },
    timestamp: Date.now() - delay,
  }), [i, far, accuracy, age]);
  const expectBanner = async pattern => {
    await banner.filter({ hasText: pattern }).waitFor();
  };
  assert.equal(await page.evaluate(() => window.watches.length), 0);
  await click(offline ? 'Start GPS' : 'Start / Retry GPS');
  const bearing = ui.locator(offline ? '#metric-bearing' : '.rm-ride-stat-value').nth(offline ? 0 : 1);
  for (const [accuracy, age, warning] of [[5, 45000, /stale|30 seconds old/i], [240, 0, /accuracy/i]]) {
    await fix(0, true, accuracy, age);
    await expectBanner(warning);
    assert.equal((await cross.innerText()).trim(), '—');
    assert.equal((await bearing.innerText()).trim(), '—');
  }
  await fix(0);
  await expectBanner(/on course/i);
  await page.evaluate(() => window.watches[0].fail({ code: 2 }));
  await expectBanner(/lost|unavailable|interrupted/i);
  assert.equal((await cross.innerText()).trim(), '—');
  if (offline) {
    // Cross a real telemetry tick so a stale fix cannot replace the warning.
    await page.waitForTimeout(5200);
    assert.match(await banner.innerText(), /lost|unavailable|interrupted/i);
    await click('Retry GPS');
  } else {
    await click('Start / Retry GPS');
  }
  assert.equal(await page.evaluate(() => window.watches[0].cleared), true);
  await fix(0, true);
  await expectBanner(/waiting/i);
  await fix(1, true);
  await expectBanner(/off.course/i);
  await fix(1);
  await expectBanner(/on course/i);
  await click(offline ? 'Stop GPS' : 'Pause GPS');
  await fix(1, true);
  await expectBanner(/off \(opt-in\)|paused/i);
  assert.equal((await cross.innerText()).trim(), '—');
}

(async () => {
  const { build, preview } = await import('vite');
  const temp = mkdtempSync(join(tmpdir(), 'rocketmoto-cold-'));
  const outDir = join(temp, 'build');
  let server, ctx;
  try {
    await build({
      // Fictional restrictions only in this temporary test build.
      plugins: [{
        name: 'offline-briefing-fixture',
        enforce: 'pre',
        transform(code, id) {
          if (!id.endsWith('/src/data/seed.ts')) return;
          return code.replace("id: 'yarnell-hill',", `id: 'yarnell-hill',
            direction: 'one_way',
            technicalSections: [{ id: 'test', label: 'Fixture bend', description: 'Synthetic offline guidance' }],
            technicalSourceUrl: 'https://example.org/briefing',
            sources: ['https://example.org/briefing'],`);
        },
      }],
      define: {
        'import.meta.env.VITE_SUPABASE_URL': '""',
        'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
        'import.meta.env.VITE_LOCAL_DEMO': '"true"',
      }, build: { outDir }, logLevel: 'error',
    });
    const worker = readFileSync(join(outDir, 'sw.js'), 'utf8');
    const html = readFileSync(join(outDir, 'offline.html'), 'utf8');
    const revision = createHash('sha256').update(html).digest('hex');
    assert.ok(worker.includes(revision));
    for (const width of [390, 1366]) {
      const profile = join(temp, String(width));
      let simulatePartialDeploy = false;
      let mismatchedFetches = 0;
      server = await preview({
        configFile: false, build: { outDir }, preview: { host: '127.0.0.1', port: 0 },
        plugins: [{
          name: 'simulate-partial-deploy',
          configurePreviewServer(instance) {
            instance.middlewares.use((req, res, next) => {
              if (!simulatePartialDeploy) return next();
              if (req.url === '/sw.js') {
                res.setHeader('Content-Type', 'text/javascript');
                return res.end(worker + '\n// New deployment');
              }
              if (req.url === '/offline.html') {
                mismatchedFetches++;
                res.setHeader('Content-Type', 'text/html');
                return res.end(html.replace('<body>', '<body data-wrong-version>'));
              }
              next();
            });
          },
        }],
      });
      const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/routes/yarnell-hill';
      ctx = await launch(profile, width, false);
      const page = await ctx.newPage();
      await page.goto(url);
      await page.waitForFunction(() => !!navigator.serviceWorker.controller);
      const direct = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download GPX track' }).click();
      assert.match(readFileSync(await (await direct).path(), 'utf8'), /one-way/i);
      await page.getByText('Offline & Ride Mode', { exact: true }).click();
      const ready = page.getByText('Offline page ready', { exact: true });
      const missing = page.getByText('Offline page missing from browser storage.', { exact: true });
      const recheck = page.getByRole('button', { name: 'Check again', exact: true });
      await ready.waitFor();
      const mapArea = page.locator('a[href*="map_action=map"]');
      assert.equal(await mapArea.count(), 0);
      // Simulate the browser evicting the fallback independently of localStorage.
      assert.equal(await page.evaluate(async () => {
        const cache = await caches.open('rocketmoto-offline-v2');
        return cache.delete('/offline.html');
      }), true);
      await page.getByText('Download offline package', { exact: true }).click();
      await page.getByText('Update offline package', { exact: true }).waitFor();
      await missing.waitFor();
      await mapArea.waitFor();
      const area = new URL(await mapArea.getAttribute('href'));
      assert.equal(area.origin, 'https://www.google.com');
      assert.equal(area.pathname, '/maps/@');
      assert.deepEqual([...area.searchParams.keys()].sort(), ['api', 'center', 'map_action', 'zoom']);
      const [lat, lng] = area.searchParams.get('center').split(',').map(Number);
      assert.ok(lat > 33 && lat < 35 && lng < -112 && lng > -114);
      assert.ok(Number.isInteger(Number(area.searchParams.get('zoom'))));
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth));
      assert.match(await page.locator('body').innerText(), /Select your own map/i);
      // A failed repair cannot claim success or discard the already saved route.
      simulatePartialDeploy = true;
      await recheck.click();
      await page.waitForFunction(() => document.body.innerText.includes('Offline page missing from browser storage.'));
      assert.equal(mismatchedFetches, 1);
      assert.equal(await page.evaluate(async () => Boolean(await caches.match('/offline.html'))), false);
      simulatePartialDeploy = false;
      mismatchedFetches = 0;
      await recheck.click();
      await ready.waitFor();
      assert.equal(await page.evaluate(async () => Boolean(await caches.match('/offline.html'))), true);
      await page.getByText(/This ride is saved in this browser/).waitFor();
      await page.getByText('Enter Ride Mode', { exact: true }).click();
      await checkGps(page, false);
      simulatePartialDeploy = true;
      await page.evaluate(async () => {
        const reg = await navigator.serviceWorker.ready;
        window.installResult = 'pending';
        reg.addEventListener('updatefound', () => {
          const candidate = reg.installing;
          candidate.addEventListener('statechange', () => { window.installResult = candidate.state; });
        }, { once: true });
        await reg.update();
      });
      await page.waitForFunction(() => ['redundant', 'activated'].includes(window.installResult));
      assert.equal(await page.evaluate(() => window.installResult), 'redundant');
      assert.ok(mismatchedFetches > 0);
      await ctx.close();
      await new Promise(resolve => server.httpServer.close(resolve));
      server = null;
      ctx = await launch(profile, width, true);
      const reopened = await ctx.newPage();
      const response = await reopened.goto(url);
      assert.ok(response.fromServiceWorker());
      assert.equal(await reopened.locator('body').getAttribute('data-wrong-version'), null);
      assert.equal(await reopened.evaluate(() => navigator.onLine), false);
      assert.match(await reopened.locator('#offline-packs-container').innerText(), /One-way/i);
      await reopened.getByRole('button', { name: 'Open Ride Mode', exact: true }).click();
      assert.match(await reopened.locator('#ride-route-title').innerText(), /Yarnell/i);
      assert.match(await reopened.locator('#ride-route-badges').innerText(), /One-way/i);
      const notices = await reopened.locator('#ride-conditions-container').textContent();
      assert.match(notices, /Synthetic offline guidance/);
      assert.match(notices, /example\.org/);
      await checkGps(reopened, true);
      const download = reopened.waitForEvent('download');
      await reopened.locator('#ride-gpx-btn').click();
      const xml = readFileSync(await (await download).path(), 'utf8');
      assert.match(xml, /one-way/i);
      assert.match(xml, /<trkpt lat="33\.96860*" lon="-112\.72960*"/);
      assert.ok((xml.match(/<trkpt /g) || []).length >= 6);
      await ctx.close();
      ctx = null;
      console.log(
        useWebkit
          ? 'WebKit offline restart and GPS recovery passed at'
          : 'Offline restart and GPS recovery passed at',
        width,
      );
    }
  } finally {
    await ctx?.close();
    server?.httpServer.close();
    rmSync(temp, { recursive: true, force: true });
  }
})();
