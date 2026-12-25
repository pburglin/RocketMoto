#!/usr/bin/env node
/**
 * RocketMoto local integration review harness (RM-qa).
 *
 * Uses Playwright from /tmp/rocketmoto-review/node_modules/playwright (or
 * RM_PLAYWRIGHT_PATH) with installed Chrome, Chromium, or WebKit.
 *
 * Runs against local demo preview http://127.0.0.1:4187 (override with --url
 * or RM_BASE_URL; non-loopback hosts are refused to avoid production traffic).
 *
 * Writes assertions, errors, and screenshots strictly to /tmp/rm24-qa.
 * No production data, credentials, or private rider records are read or saved.
 *
 * Usage:
 *   node scripts/review-rider.mjs
 *   node scripts/review-rider.mjs --url http://127.0.0.1:4187 --browser auto
 *
 * Optional env vars (never printed or written to reports):
 *   RM_PLAYWRIGHT_PATH  Path to playwright package dir (default: /tmp/rocketmoto-review/node_modules/playwright)
 *   RM_BROWSER          auto | chrome | chromium | webkit
 *   RM_BASE_URL         Loopback target URL (default: http://127.0.0.1:4187)
 *   RM_TEST_EMAIL_A     Live-mode test account A email (optional)
 *   RM_TEST_PASSWORD_A  Live-mode test account A password (optional)
 *   RM_TEST_EMAIL_B     Live-mode test account B email (optional)
 *   RM_TEST_PASSWORD_B  Live-mode test account B password (optional)
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const DEFAULT_BASE_URL = 'http://127.0.0.1:4187';
const DEFAULT_OUT_DIR = '/tmp/rm24-qa';
const DEFAULT_PW_PATH = '/tmp/rocketmoto-review/node_modules/playwright';
const SYNTHETIC_NOTE_A = 'QA-NOTE-ACCOUNT-A-ONLY';
const SYNTHETIC_NOTE_B = 'QA-NOTE-ACCOUNT-B-ONLY';
const SYNTHETIC_BIKE_A = 'QA Test Bike Alpha';

const VIEWPORTS = [
  { name: 'desktop', width: 1440, height: 900, hasTouch: false },
  { name: 'mobile', width: 390, height: 844, hasTouch: true },
];

const DEMO_ACCOUNTS = [
  { key: 'account-a', displayName: 'Maya Ortega', username: 'mayarides', queueRouteId: 'bartlett-lake', queueRouteTitle: 'Bartlett Lake' },
  { key: 'account-b', displayName: 'Priya Nair', username: 'priya_tucson', queueRouteId: 'mt-lemmon', queueRouteTitle: 'Catalina Highway' },
];

function parseArgs(argv) {
  const opts = {
    url: process.env.RM_BASE_URL || DEFAULT_BASE_URL,
    outDir: DEFAULT_OUT_DIR,
    browser: process.env.RM_BROWSER || 'auto',
    pwPath: process.env.RM_PLAYWRIGHT_PATH || DEFAULT_PW_PATH,
    timeoutMs: 12000,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === '--url' && next) {
      opts.url = next;
      i += 1;
    } else if (arg === '--out' && next) {
      opts.outDir = next;
      i += 1;
    } else if (arg === '--browser' && next) {
      opts.browser = next;
      i += 1;
    } else if (arg === '--playwright' && next) {
      opts.pwPath = next;
      i += 1;
    } else if (arg === '--timeout' && next) {
      const parsed = Number.parseInt(next, 10);
      if (Number.isFinite(parsed) && parsed >= 1000) opts.timeoutMs = parsed;
      i += 1;
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: node scripts/review-rider.mjs [--url http://127.0.0.1:4187] [--browser auto|chrome|chromium|webkit] [--playwright /path/to/playwright] [--timeout 12000]',
      );
      process.exit(0);
    }
  }
  return opts;
}

function assertLoopbackUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid target URL: ${rawUrl}`);
  }
  const host = parsed.hostname.toLowerCase();
  const allowed = host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
  if (!allowed) {
    throw new Error(`Refusing non-loopback host "${host}". RM-qa runs against local previews only.`);
  }
  return parsed.origin;
}

function assertOutputDir(dir) {
  const resolved = path.resolve(dir);
  const allowedBase = path.resolve(DEFAULT_OUT_DIR);
  if (resolved !== allowedBase && !resolved.startsWith(allowedBase + path.sep)) {
    throw new Error(`Refusing output path outside ${DEFAULT_OUT_DIR}: ${resolved}`);
  }
  return resolved;
}

async function loadPlaywright(pwPath) {
  const resolved = path.resolve(pwPath);
  try {
    const indexMjs = path.join(resolved, 'index.mjs');
    if (fs.existsSync(indexMjs)) {
      const mod = await import(pathToFileURL(indexMjs).href);
      if (mod?.chromium || mod?.default?.chromium) return mod.default ?? mod;
    }
  } catch {
    // Fall through to CommonJS require.
  }
  const require = createRequire(import.meta.url);
  return require(resolved);
}

async function launchBrowser(pw, prefRaw) {
  const pref = String(prefRaw || 'auto').toLowerCase();
  const candidates =
    pref === 'webkit'
      ? [{ engine: 'webkit', opts: { headless: true } }]
      : pref === 'chrome'
        ? [{ engine: 'chromium', opts: { channel: 'chrome', headless: true } }]
        : pref === 'chromium'
          ? [{ engine: 'chromium', opts: { headless: true } }]
          : [
              { engine: 'chromium', opts: { channel: 'chrome', headless: true } },
              { engine: 'chromium', opts: { headless: true } },
              { engine: 'webkit', opts: { headless: true } },
            ];

  const attempts = [];
  for (const candidate of candidates) {
    const launcher = pw[candidate.engine];
    if (!launcher) continue;
    try {
      const browser = await launcher.launch(candidate.opts);
      const label = candidate.opts.channel
        ? `${candidate.engine}:${candidate.opts.channel}`
        : candidate.engine;
      return { browser, engine: candidate.engine, label };
    } catch (err) {
      const firstLine = String(err?.message || err).split('\n')[0];
      attempts.push(`${candidate.engine}${candidate.opts.channel ? ':' + candidate.opts.channel : ''}: ${firstLine}`);
    }
  }
  throw new Error(`Failed to launch Chrome, Chromium, or WebKit.\nAttempts:\n- ${attempts.join('\n- ')}`);
}

function redactText(text) {
  if (!text) return '';
  let out = String(text);
  const secrets = [
    process.env.RM_TEST_EMAIL_A,
    process.env.RM_TEST_PASSWORD_A,
    process.env.RM_TEST_EMAIL_B,
    process.env.RM_TEST_PASSWORD_B,
  ].filter((v) => typeof v === 'string' && v.length > 0);
  for (const secret of secrets) {
    out = out.split(secret).join('[REDACTED]');
  }
  return out;
}

function safeHostname(rawUrl) {
  try {
    return new URL(rawUrl).hostname;
  } catch {
    return '';
  }
}

function isLocalUrl(rawUrl, origin) {
  try {
    return new URL(rawUrl).origin === origin;
  } catch {
    return false;
  }
}

function isTileHost(hostname) {
  const h = hostname.toLowerCase();
  return (
    h === 'tile.openstreetmap.org' ||
    h.endsWith('.tile.openstreetmap.org') ||
    h.endsWith('.basemaps.cartocdn.com') ||
    h === 'basemaps.cartocdn.com'
  );
}

function isBlockedAnalyticsOrBackend(hostname) {
  const h = hostname.toLowerCase();
  return (
    h === 'rocketwebmetrics.netlify.app' ||
    h.endsWith('.supabase.co') ||
    h.endsWith('.supabase.in') ||
    h === 'router.project-osrm.org' ||
    h === 'nominatim.openstreetmap.org'
  );
}

function createReporter(outDir) {
  const screenshotsDir = path.join(outDir, 'screenshots');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(screenshotsDir, { recursive: true });

  const state = {
    startedAt: new Date().toISOString(),
    finishedAt: null,
    baseUrl: null,
    browser: null,
    appMode: 'unknown',
    assertions: [],
    pageErrors: [],
    consoleErrors: [],
    sameOriginHttpErrors: [],
    requestFailures: [],
    blockedRequests: [],
    screenshots: [],
    notes: [],
  };

  let seq = 0;

  function record(name, status, meta = {}) {
    seq += 1;
    const entry = {
      id: `QA-${String(seq).padStart(3, '0')}`,
      name,
      status,
      account: meta.account || 'n/a',
      viewport: meta.viewport || 'n/a',
      detail: redactText(meta.detail || ''),
      timestamp: new Date().toISOString(),
    };
    state.assertions.push(entry);
    const badge = status === 'pass' ? 'PASS' : status === 'fail' ? 'FAIL' : 'SKIP';
    console.log(`[${badge}] ${entry.id} (${entry.viewport}/${entry.account}) ${entry.name}${entry.detail ? ' — ' + entry.detail : ''}`);
    return entry;
  }

  async function runCheck(name, meta, fn) {
    try {
      const detail = await fn();
      record(name, 'pass', { ...meta, detail: typeof detail === 'string' ? detail : '' });
      return true;
    } catch (err) {
      record(name, 'fail', { ...meta, detail: String(err?.message || err).split('\n')[0] });
      return false;
    }
  }

  function skipCheck(name, meta, detail) {
    record(name, 'skip', { ...meta, detail });
  }

  async function snap(page, filename, label) {
    const target = path.join(screenshotsDir, filename);
    try {
      await page.screenshot({ path: target, fullPage: false, animations: 'disabled' });
      state.screenshots.push({ file: `screenshots/${filename}`, label: label || filename });
    } catch (err) {
      state.notes.push(`Screenshot failed (${filename}): ${redactText(err?.message || err)}`);
    }
  }

  function finalize() {
    state.finishedAt = new Date().toISOString();
    const counts = {
      pass: state.assertions.filter((a) => a.status === 'pass').length,
      fail: state.assertions.filter((a) => a.status === 'fail').length,
      skip: state.assertions.filter((a) => a.status === 'skip').length,
    };
    const unexpectedErrors =
      state.pageErrors.length +
      state.sameOriginHttpErrors.length;
    const appConsoleErrors = state.consoleErrors.filter((e) => !e.expectedExternal);
    const report = {
      ...state,
      counts,
      appConsoleErrorCount: appConsoleErrors.length,
      unexpectedErrorCount: unexpectedErrors,
      ok: counts.fail === 0 && unexpectedErrors === 0,
    };

    fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2));

    const lines = [
      '# RocketMoto RM-qa local review report',
      '',
      `- Started: ${report.startedAt}`,
      `- Finished: ${report.finishedAt}`,
      `- Target: ${report.baseUrl}`,
      `- Browser: ${report.browser}`,
      `- App mode: ${report.appMode}`,
      `- Assertions: ${counts.pass} pass / ${counts.fail} fail / ${counts.skip} skip`,
      `- Page errors: ${report.pageErrors.length}`,
      `- App console errors: ${appConsoleErrors.length} (${report.consoleErrors.length} total incl. expected blocked external)`,
      `- Same-origin HTTP >= 400: ${report.sameOriginHttpErrors.length}`,
      `- Screenshots: ${report.screenshots.length}`,
      `- Overall: **${report.ok ? 'PASS' : 'FAIL'}**`,
      '',
      '## Assertions',
      '',
      '| ID | Status | Viewport | Account | Check | Detail |',
      '|---|---|---|---|---|---|',
      ...report.assertions.map(
        (a) => `| ${a.id} | ${a.status.toUpperCase()} | ${a.viewport} | ${a.account} | ${a.name} | ${a.detail.replace(/\|/g, '\\|')} |`,
      ),
    ];

    if (report.pageErrors.length > 0) {
      lines.push('', '## Page errors', '', ...report.pageErrors.map((e) => `- \`${e.context}\`: ${e.message}`));
    }
    if (report.sameOriginHttpErrors.length > 0) {
      lines.push('', '## Same-origin HTTP errors', '', ...report.sameOriginHttpErrors.map((e) => `- ${e.status} ${e.url}`));
    }
    if (report.consoleErrors.length > 0) {
      lines.push('', '## Console errors', '', ...report.consoleErrors.map((e) => `- \`${e.context}\`: ${e.text}`));
    }
    if (report.notes.length > 0) {
      lines.push('', '## Notes', '', ...report.notes.map((n) => `- ${n}`));
    }
    if (report.screenshots.length > 0) {
      lines.push('', '## Screenshots', '', ...report.screenshots.map((s) => `- [${s.label}](${s.file})`));
    }

    fs.writeFileSync(path.join(outDir, 'summary.md'), lines.join('\n') + '\n');
    return report;
  }

  return { state, runCheck, skipCheck, snap, finalize };
}

function assert(cond, message) {
  if (!cond) throw new Error(message);
}

async function attachSafetyAndTelemetry(context, origin, reporter, contextLabel, options = {}) {
  const { blockTiles = false } = options;

  await context.route('**/*', async (route) => {
    const req = route.request();
    const rawUrl = req.url();
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:') || rawUrl.startsWith('about:')) {
      await route.continue();
      return;
    }

    let parsed;
    try {
      parsed = new URL(rawUrl);
    } catch {
      await route.abort();
      return;
    }

    const sameOrigin = parsed.origin === origin;
    const method = req.method().toUpperCase();

    if (!sameOrigin && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      reporter.state.blockedRequests.push({ context: contextLabel, reason: 'external-mutation', method, url: parsed.origin + parsed.pathname });
      await route.abort();
      return;
    }

    if (isBlockedAnalyticsOrBackend(parsed.hostname)) {
      reporter.state.blockedRequests.push({ context: contextLabel, reason: 'blocked-external-service', method, url: parsed.origin + parsed.pathname });
      await route.abort();
      return;
    }

    if (blockTiles && isTileHost(parsed.hostname)) {
      reporter.state.blockedRequests.push({ context: contextLabel, reason: 'blocked-map-tile', method, url: parsed.origin + parsed.pathname });
      await route.abort();
      return;
    }

    await route.continue();
  });

  const bindPage = (page) => {
    page.on('pageerror', (err) => {
      reporter.state.pageErrors.push({
        context: contextLabel,
        message: redactText(err?.message || String(err)),
      });
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        const text = redactText(msg.text());
        const locUrl = msg.location()?.url || '';
        const isExpectedTileOrBlocked =
          (blockTiles && (isTileHost(safeHostname(locUrl)) || /tile\.openstreetmap\.org|cartocdn/i.test(text))) ||
          isBlockedAnalyticsOrBackend(safeHostname(locUrl)) ||
          /rocketwebmetrics\.netlify\.app|router\.project-osrm\.org|nominatim\.openstreetmap\.org/i.test(text);
        reporter.state.consoleErrors.push({
          context: contextLabel,
          expectedExternal: isExpectedTileOrBlocked,
          text,
        });
      }
    });
    page.on('response', (res) => {
      const url = res.url();
      if (isLocalUrl(url, origin) && res.status() >= 400) {
        reporter.state.sameOriginHttpErrors.push({
          context: contextLabel,
          status: res.status(),
          url,
        });
      }
    });
    page.on('requestfailed', (req) => {
      const url = req.url();
      const failure = req.failure()?.errorText || 'failed';
      let host = '';
      try {
        host = new URL(url).hostname;
      } catch {
        host = '';
      }
      const expectedExternal = !isLocalUrl(url, origin) && (isTileHost(host) || isBlockedAnalyticsOrBackend(host) || failure.includes('ERR_ABORTED'));
      if (!expectedExternal) {
        reporter.state.requestFailures.push({
          context: contextLabel,
          url: redactText(url),
          reason: redactText(failure),
        });
      }
    });
  };

  return { bindPage };
}

async function navigateInApp(page, targetPath, timeoutMs) {
  const cleanTarget = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  if (cleanTarget === '/') {
    const brand = page.locator('header.topbar a.brand');
    if ((await brand.count()) > 0 && (await brand.isVisible())) {
      await brand.click();
      await page.waitForURL((u) => u.pathname === '/', { timeout: timeoutMs });
      return;
    }
  }
  if (cleanTarget === '/my-list' || cleanTarget === '/profile') {
    const switcher = page.getByRole('button', { name: 'Switch demo rider' });
    if ((await switcher.count()) > 0 && (await switcher.isVisible())) {
      await switcher.click();
      const menu = page.locator('[role="menu"]');
      await menu.waitFor({ state: 'visible', timeout: timeoutMs });
      const labelRe = cleanTarget === '/my-list' ? /^My list$/i : /^Profile & preferences$/i;
      const item = menu.getByRole('menuitem', { name: labelRe });
      if ((await item.count()) > 0) {
        await item.click();
        await page.waitForURL((u) => u.pathname === cleanTarget, { timeout: timeoutMs });
        return;
      }
      await switcher.click();
    }
  }
  const directLink = page.locator(`a[href="${cleanTarget}"]`).first();
  if ((await directLink.count()) > 0 && (await directLink.isVisible())) {
    await directLink.click();
    await page.waitForURL((u) => u.pathname + u.search === cleanTarget, { timeout: timeoutMs });
    return;
  }
  // Fallback SPA navigation via History API so in-memory demo state is preserved.
  await page.evaluate((nextPath) => {
    window.history.pushState({}, '', nextPath);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, cleanTarget);
  await page.waitForURL((u) => u.pathname + u.search === cleanTarget, { timeout: timeoutMs });
}

async function waitForAppReady(page, timeoutMs) {
  await page.locator('header.topbar').waitFor({ state: 'visible', timeout: timeoutMs });
  await page.locator('main#main-content').waitFor({ state: 'visible', timeout: timeoutMs });
}

async function detectAppMode(page) {
  const demoBtn = page.getByRole('button', { name: 'Switch demo rider' });
  if ((await demoBtn.count()) > 0) return 'demo';
  const liveBtn = page.getByRole('button', { name: 'Account' });
  if ((await liveBtn.count()) > 0) return 'live';
  return 'unknown';
}

async function switchDemoRider(page, target, timeoutMs) {
  const trigger = page.getByRole('button', { name: 'Switch demo rider' });
  await trigger.waitFor({ state: 'visible', timeout: timeoutMs });
  await trigger.click();
  const menu = page.locator('[role="menu"]');
  await menu.waitFor({ state: 'visible', timeout: timeoutMs });

  if (!target) {
    await menu.getByRole('menuitem', { name: /Browse as guest/i }).click();
    await page.waitForFunction(
      () => document.querySelector('header .rider-pill')?.textContent?.includes('Guest'),
      null,
      { timeout: timeoutMs },
    );
  } else {
    await menu.getByRole('menuitem', { name: new RegExp(target.displayName, 'i') }).click();
    await page.waitForFunction(
      (expected) => document.querySelector('header .rider-pill')?.textContent?.includes(expected),
      target.username,
      { timeout: timeoutMs },
    );
  }
  await menu.waitFor({ state: 'hidden', timeout: timeoutMs }).catch(() => {});
}

async function resetDemoIfAvailable(page, timeoutMs) {
  const trigger = page.getByRole('button', { name: 'Switch demo rider' });
  if ((await trigger.count()) === 0) return false;
  await trigger.click();
  const menu = page.locator('[role="menu"]');
  await menu.waitFor({ state: 'visible', timeout: timeoutMs });
  const resetBtn = menu.getByRole('menuitem', { name: /Reset demo data/i });
  if ((await resetBtn.count()) > 0) {
    await resetBtn.click();
    await page.waitForTimeout(150);
    return true;
  }
  await page.keyboard.press('Escape');
  return false;
}

async function assertNoHorizontalOverflow(page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert(
    dims.scrollWidth <= dims.clientWidth + 2,
    `Horizontal overflow detected: scrollWidth=${dims.scrollWidth}, clientWidth=${dims.clientWidth}`,
  );
  return `scrollWidth=${dims.scrollWidth}/${dims.clientWidth}`;
}

async function collectExploreCardRouteIds(page) {
  return page.evaluate(() => {
    const ids = [];
    const links = document.querySelectorAll('.explore-cards-grid .route-card-media[href^="/routes/"]');
    for (const a of links) {
      const href = a.getAttribute('href') || '';
      const id = href.replace(/^\/routes\//, '').split(/[?#]/)[0];
      if (id) ids.push(id);
    }
    return ids;
  });
}

async function verifyServerReachable(origin, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(origin, { method: 'GET', signal: controller.signal });
    if (!res.ok) {
      throw new Error(`Preview server returned HTTP ${res.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function exerciseGuestViewport(browser, origin, vp, reporter, timeoutMs) {
  const account = 'guest';
  const ctxLabel = `${vp.name}-${account}`;
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
  });
  const { bindPage } = await attachSafetyAndTelemetry(context, origin, reporter, ctxLabel, { blockTiles: false });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  bindPage(page);

  try {
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, timeoutMs);

    const mode = await detectAppMode(page);
    if (reporter.state.appMode === 'unknown') reporter.state.appMode = mode;

    if (mode === 'demo') {
      await switchDemoRider(page, null, timeoutMs);
    }

    await reporter.runCheck('Home loads cleanly for guest', { viewport: vp.name, account }, async () => {
      const h1 = page.locator('h1').first();
      await h1.waitFor({ state: 'visible', timeout: timeoutMs });
      const titleText = (await h1.textContent() || '').trim();
      assert(titleText.length > 0, 'Missing h1 heading on /');
      const resumeCount = await page.locator('[aria-label="Pick up where I left off"]').count();
      const recCount = await page.locator('[aria-label="Route recommendations and personalization controls"]').count();
      assert(resumeCount === 0, 'Guest should not see signed-in Pick up where I left off band');
      assert(recCount === 0, 'Guest should not see signed-in recommendations band');
      const overflow = await assertNoHorizontalOverflow(page);
      return `h1="${titleText}" ${overflow}`;
    });

    await reporter.snap(page, `${vp.name}-guest-home.png`, `${vp.name} guest home`);

    // Keyboard arrow check on hero strip if routes are loaded
    const tabCount = await page.locator('.stage-strip [role="tab"]').count();
    if (tabCount >= 2) {
      await reporter.runCheck('Home hero strip supports keyboard ArrowRight', { viewport: vp.name, account }, async () => {
        const before = (await page.locator('h1.hero-title').textContent() || '').trim();
        await page.locator('.stage-strip [role="tab"]').first().focus();
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(150);
        const after = (await page.locator('h1.hero-title').textContent() || '').trim();
        assert(after !== before, `Hero route did not advance on ArrowRight (stayed "${before}")`);
        return `"${before}" -> "${after}"`;
      });
    } else {
      reporter.skipCheck('Home hero strip supports keyboard ArrowRight', { viewport: vp.name, account }, 'No nearby origin routes shown for guest without origin');
    }

    // Explore flow (SPA navigation preserves guest mode in demo builds)
    await navigateInApp(page, '/search', timeoutMs);
    await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible', timeout: timeoutMs });

    await reporter.runCheck('Explore renders bounded list without duplicate route IDs', { viewport: vp.name, account }, async () => {
      await page.locator('.explore-cards-grid .route-card').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const ids = await collectExploreCardRouteIds(page);
      const unique = new Set(ids);
      assert(ids.length > 0, 'No route cards rendered in Explore');
      assert(unique.size === ids.length, `Duplicate route IDs found (${ids.length} cards, ${unique.size} unique)`);
      const overflow = await assertNoHorizontalOverflow(page);
      return `${ids.length} unique cards ${overflow}`;
    });

    await reporter.snap(page, `${vp.name}-guest-explore-initial.png`, `${vp.name} guest explore initial`);

    // Map / List / Split toggles
    await reporter.runCheck('Explore map/list view toggles update UI and aria-pressed', { viewport: vp.name, account }, async () => {
      const toggleGroup = page.locator('[aria-label="Explore view mode"]');
      const mapBtn = toggleGroup.getByRole('button', { name: /^Map$/ });
      const listBtn = toggleGroup.getByRole('button', { name: /^List$/ });
      const splitBtn = toggleGroup.getByRole('button', { name: /^Split$/ });

      await mapBtn.click();
      await page.locator('.explore-map-frame').waitFor({ state: 'visible', timeout: timeoutMs });
      assert((await mapBtn.getAttribute('aria-pressed')) === 'true', 'Map button aria-pressed should be true');
      assert((await page.locator('.explore-list-pane').count()) === 0, 'List pane should be hidden in Map mode');

      await reporter.snap(page, `${vp.name}-guest-explore-map.png`, `${vp.name} guest explore map mode`);

      await listBtn.click();
      await page.locator('.explore-list-pane').waitFor({ state: 'visible', timeout: timeoutMs });
      assert((await listBtn.getAttribute('aria-pressed')) === 'true', 'List button aria-pressed should be true');
      assert((await page.locator('.explore-map-frame').count()) === 0, 'Map pane should be hidden in List mode');

      if (vp.name === 'mobile') {
        // Exercise mobile sheet controls if split view is available
        if (await splitBtn.isVisible()) {
          await splitBtn.click();
          await page.locator('.explore-mobile-sheet-host').waitFor({ state: 'visible', timeout: timeoutMs });
          const sheetGroup = page.locator('[aria-label="Sheet size"]');
          await sheetGroup.getByRole('button', { name: /^Map$/ }).click();
          assert((await page.locator('.explore-list-pane.sheet-collapsed').count()) === 1, 'Mobile sheet did not collapse to Map');
          await sheetGroup.getByRole('button', { name: /^List$/ }).click();
          assert((await page.locator('.explore-list-pane.sheet-expanded').count()) === 1, 'Mobile sheet did not expand to List');
          await sheetGroup.getByRole('button', { name: /^Half$/ }).click();
          return 'map/list + mobile sheet snap toggled';
        }
        return 'map/list toggled (split hidden on mobile)';
      }

      await splitBtn.click();
      await page.locator('.explore-map-frame').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('.explore-list-pane').waitFor({ state: 'visible', timeout: timeoutMs });
      assert((await splitBtn.getAttribute('aria-pressed')) === 'true', 'Split button aria-pressed should be true');
      return 'map/list/split toggled cleanly';
    });

    // Filter + navigate to detail + Back preserves filter
    await reporter.runCheck('Explore filter survives detail navigation and Back', { viewport: vp.name, account }, async () => {
      const listBtn = page.locator('[aria-label="Explore view mode"]').getByRole('button', { name: /^List$/ });
      await listBtn.click();
      const searchInput = page.locator('#search-q');
      await searchInput.fill('Yarnell');
      const surfaceSelect = page.locator('#search-surface');
      await surfaceSelect.selectOption('paved');
      await page.waitForFunction(
        () => window.location.search.includes('q=Yarnell') && window.location.search.includes('surface=paved'),
        null,
        { timeout: timeoutMs },
      );
      await page.waitForTimeout(300);

      await page.locator('.explore-cards-grid .route-card').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const cardLink = page.locator('.explore-cards-grid .route-card-media').first();
      const href = await cardLink.getAttribute('href');
      assert(href && href.startsWith('/routes/'), `Unexpected route card href: ${href}`);

      await cardLink.click();
      await page.waitForURL(/\/routes\/[^/?#]+/, { timeout: timeoutMs });
      await page.locator('h1.hero-title').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('[aria-label="Ride briefing"]').waitFor({ state: 'visible', timeout: timeoutMs });

      await page.goBack({ waitUntil: 'domcontentloaded' });
      await page.waitForURL(/\/search/, { timeout: timeoutMs });
      await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible', timeout: timeoutMs });
      await page.waitForTimeout(300);

      const restoredQuery = await page.locator('#search-q').inputValue();
      const restoredSurface = await page.locator('#search-surface').inputValue();
      assert(restoredQuery === 'Yarnell', `Expected query "Yarnell" after Back, got "${restoredQuery}"`);
      assert(restoredSurface === 'paved', `Expected surface "paved" after Back, got "${restoredSurface}"`);
      return `navigated ${href} and restored q="${restoredQuery}" surface="${restoredSurface}"`;
    });

    // Guest Profile & My List isolation gates (stay in SPA so guest demo state persists)
    await reporter.runCheck('Guest Profile shows non-authenticated state', { viewport: vp.name, account }, async () => {
      await navigateInApp(page, '/profile', timeoutMs);
      await page.locator('h1').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const bodyText = await page.locator('main').innerText();
      if (mode === 'demo') {
        assert(/Guest mode/i.test(bodyText), 'Expected "Guest mode" heading on /profile for guest');
      } else {
        assert(/Sign in/i.test(bodyText), 'Expected sign-in form on /profile for live guest');
      }
      assert(!bodyText.includes(SYNTHETIC_NOTE_A) && !bodyText.includes(SYNTHETIC_NOTE_B), 'Private note leaked on guest profile');
      return `mode=${mode}`;
    });

    await reporter.runCheck('Guest My List shows sign-in gate with no leaked notes', { viewport: vp.name, account }, async () => {
      await navigateInApp(page, '/my-list', timeoutMs);
      await page.locator('h1').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const bodyText = await page.locator('main').innerText();
      assert(/My list|Sign in/i.test(bodyText), 'Expected My list or sign-in prompt');
      assert((await page.locator('ol.queue-list').count()) === 0, 'Guest should not see a private queue list');
      assert(!bodyText.includes(SYNTHETIC_NOTE_A) && !bodyText.includes(SYNTHETIC_NOTE_B), 'Private note leaked on guest My list');
      return 'no private queue visible';
    });

    // Detail page (separate context below also checks cold cache with blocked tiles)
    await navigateInApp(page, '/routes/yarnell-hill', timeoutMs);
    await reporter.runCheck('Detail page renders hero, briefing, map, and toolkit', { viewport: vp.name, account }, async () => {
      await page.locator('h1.hero-title').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('[aria-label="Route actions"]').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('[aria-label="Ride briefing"]').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('.map-shell').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('.re-root').waitFor({ state: 'visible', timeout: timeoutMs });

      const overviewBtn = page.locator('.map-overview-btn');
      let toggled = 'no-nearby-toggle';
      if ((await overviewBtn.count()) > 0 && (await overviewBtn.isVisible())) {
        const before = await overviewBtn.getAttribute('aria-pressed');
        await overviewBtn.click();
        const after = await overviewBtn.getAttribute('aria-pressed');
        assert(before !== after, 'Detail map nearby overview toggle did not change aria-pressed');
        toggled = `map-overview:${before}->${after}`;
      }
      const overflow = await assertNoHorizontalOverflow(page);
      return `${toggled} ${overflow}`;
    });

    await reporter.snap(page, `${vp.name}-guest-detail.png`, `${vp.name} guest detail`);
  } finally {
    await context.close();
  }
}

async function exerciseTileBlockedColdDeepLink(browser, origin, reporter, timeoutMs) {
  const account = 'guest';
  const vp = { name: 'mobile', width: 390, height: 844, hasTouch: true };
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
  });
  const { bindPage } = await attachSafetyAndTelemetry(context, origin, reporter, 'tile-blocked-cold', { blockTiles: true });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  bindPage(page);

  try {
    await reporter.runCheck('Cold deep link works with blocked map tiles', { viewport: vp.name, account }, async () => {
      await page.goto(`${origin}/routes/yarnell-hill`, { waitUntil: 'domcontentloaded' });
      await page.locator('h1.hero-title').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('[aria-label="Ride briefing"]').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('.map-shell').waitFor({ state: 'visible', timeout: timeoutMs });
      const title = (await page.locator('h1.hero-title').textContent() || '').trim();
      assert(title.length > 0, 'Route detail title missing with blocked map tiles');
      return `title="${title}"`;
    });

    await reporter.runCheck('Explore list remains usable when map tiles fail', { viewport: vp.name, account }, async () => {
      await page.goto(`${origin}/search?q=Bartlett`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('.explore-cards-grid .route-card').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const ids = await collectExploreCardRouteIds(page);
      assert(ids.length > 0, 'Explore list failed when map tiles were blocked');
      await page.waitForTimeout(400);
      await reporter.snap(page, 'mobile-guest-explore-tiles-blocked.png', 'Mobile guest explore with tiles blocked');
      return `${ids.length} card(s) usable with tiles blocked`;
    });
  } finally {
    await context.close();
  }
}

async function exerciseDemoTwoAccounts(browser, origin, vp, reporter, timeoutMs) {
  const ctxLabel = `${vp.name}-two-accounts`;
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
  });
  const { bindPage } = await attachSafetyAndTelemetry(context, origin, reporter, ctxLabel, { blockTiles: false });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  bindPage(page);

  const [acctA, acctB] = DEMO_ACCOUNTS;

  try {
    await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded' });
    await waitForAppReady(page, timeoutMs);
    await resetDemoIfAvailable(page, timeoutMs);

    // Account A: Home, Detail -> My list + private note, Profile + Garage + Passport
    // NOTE: Use SPA navigation (navigateInApp) throughout so in-memory demo state persists.
    await switchDemoRider(page, acctA, timeoutMs);

    await reporter.runCheck('Account A Home shows Pick up where I left off & recommendations', { viewport: vp.name, account: acctA.key }, async () => {
      await navigateInApp(page, '/', timeoutMs);
      await page.locator('[aria-label="Pick up where I left off"]').waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('[aria-label="Route recommendations and personalization controls"]').waitFor({ state: 'visible', timeout: timeoutMs });
      const overflow = await assertNoHorizontalOverflow(page);
      return `rider=${acctA.username} ${overflow}`;
    });
    await reporter.snap(page, `${vp.name}-account-a-home.png`, `${vp.name} Account A home`);

    await reporter.runCheck('Account A adds route to My list and saves synthetic private note', { viewport: vp.name, account: acctA.key }, async () => {
      await navigateInApp(page, `/routes/${acctA.queueRouteId}`, timeoutMs);
      await page.locator('[aria-label="Route actions"]').waitFor({ state: 'visible', timeout: timeoutMs });
      const addBtn = page.locator('[aria-label="Route actions"]').getByRole('button', { name: /Add to My list|In My list/i });
      await addBtn.waitFor({ state: 'visible', timeout: timeoutMs });
      if ((await addBtn.textContent() || '').includes('Add to My list')) {
        await addBtn.click();
      }
      await page.waitForFunction(
        () => document.body.innerText.includes('In My list'),
        null,
        { timeout: timeoutMs },
      );

      await navigateInApp(page, '/my-list', timeoutMs);
      await page.locator('ol.queue-list li.queue-item').first().waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('ol.queue-list').getByRole('button', { name: /Add note|Edit note/i }).first().click();
      const textarea = page.locator('ol.queue-list textarea').first();
      await textarea.fill(SYNTHETIC_NOTE_A);
      await page.locator('ol.queue-list').getByRole('button', { name: 'Save note' }).click();
      await page.waitForFunction(
        (marker) => document.querySelector('ol.queue-list')?.textContent?.includes(marker),
        SYNTHETIC_NOTE_A,
        { timeout: timeoutMs },
      );
      return `queued=${acctA.queueRouteId} noteSaved=true`;
    });
    await reporter.snap(page, `${vp.name}-account-a-mylist.png`, `${vp.name} Account A My list`);

    await reporter.runCheck('Account A Profile renders Garage, Digest, Passport, and unit toggle', { viewport: vp.name, account: acctA.key }, async () => {
      await navigateInApp(page, '/profile', timeoutMs);
      await page.getByRole('heading', { name: 'Rider Profile' }).waitFor({ state: 'visible', timeout: timeoutMs });
      const mainText = await page.locator('main').innerText();
      assert(mainText.includes(`@${acctA.username}`), `Profile did not show @${acctA.username}`);
      assert(/Motorcycle garage/i.test(mainText), 'Missing Motorcycle garage section');
      assert(/Saved ride updates/i.test(mainText), 'Missing Saved ride updates section');
      assert(/Riding Passport/i.test(mainText), 'Missing Riding Passport section');
      assert(!mainText.includes(SYNTHETIC_NOTE_A), 'Private My list note leaked into Profile / digest / Passport');

      // Toggle units km -> mi
      await page.getByRole('button', { name: 'Kilometers' }).click();
      const kmActive = await page.getByRole('button', { name: 'Kilometers' }).getAttribute('class');
      assert(kmActive && kmActive.includes('btn-primary'), 'Kilometers toggle did not activate');
      await page.getByRole('button', { name: 'Miles' }).click();

      // Add a synthetic garage bike to verify isolation on Account B
      const addBikeBtn = page.locator('#garage').getByRole('button', { name: 'Add bike' });
      if ((await addBikeBtn.count()) > 0) {
        await addBikeBtn.click();
        await page.locator('#garage-bike-name').fill(SYNTHETIC_BIKE_A);
        await page.locator('#garage-bike-range').fill('195');
        await page.locator('#garage').getByRole('button', { name: 'Add to garage' }).click();
        await page.locator('#garage').getByText(SYNTHETIC_BIKE_A).waitFor({ state: 'visible', timeout: timeoutMs });
      }
      const overflow = await assertNoHorizontalOverflow(page);
      return `garage+digest+passport verified ${overflow}`;
    });
    await reporter.snap(page, `${vp.name}-account-a-profile.png`, `${vp.name} Account A profile`);

    // Account A Home must NOT expose private My list note
    await reporter.runCheck('Account A Home never leaks private My list note', { viewport: vp.name, account: acctA.key }, async () => {
      await navigateInApp(page, '/', timeoutMs);
      await page.locator('[aria-label="Pick up where I left off"]').waitFor({ state: 'visible', timeout: timeoutMs });
      const text = await page.locator('main').innerText();
      assert(!text.includes(SYNTHETIC_NOTE_A), 'Private note leaked onto Home screen');
      return 'clean';
    });

    // Switch to Account B and assert complete isolation
    await switchDemoRider(page, acctB, timeoutMs);

    await reporter.runCheck('Account B is isolated from Account A My list, note, and garage', { viewport: vp.name, account: acctB.key }, async () => {
      await navigateInApp(page, '/my-list', timeoutMs);
      await page.locator('h1').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const myListText = await page.locator('main').innerText();
      assert(!myListText.includes(SYNTHETIC_NOTE_A), 'Account A private note leaked into Account B My list');
      assert(!myListText.includes(acctA.queueRouteTitle), 'Account A queued route leaked into Account B My list');

      await navigateInApp(page, '/profile', timeoutMs);
      await page.getByRole('heading', { name: 'Rider Profile' }).waitFor({ state: 'visible', timeout: timeoutMs });
      const profileText = await page.locator('main').innerText();
      assert(profileText.includes(`@${acctB.username}`), `Profile did not switch to @${acctB.username}`);
      assert(!profileText.includes(SYNTHETIC_BIKE_A), 'Account A garage bike leaked into Account B profile');
      assert(!profileText.includes(SYNTHETIC_NOTE_A), 'Account A private note leaked into Account B profile');

      await navigateInApp(page, '/', timeoutMs);
      await page.locator('[aria-label="Pick up where I left off"]').waitFor({ state: 'visible', timeout: timeoutMs });
      const homeText = await page.locator('main').innerText();
      assert(!homeText.includes(SYNTHETIC_NOTE_A), 'Account A private note leaked into Account B Home');
      assert(!homeText.includes(SYNTHETIC_BIKE_A), 'Account A garage bike leaked into Account B Home');
      return `isolated from ${acctA.username}`;
    });
    await reporter.snap(page, `${vp.name}-account-b-home.png`, `${vp.name} Account B home`);

    // Account B Explore check with Tucson filter
    await reporter.runCheck('Account B Explore filters Tucson cleanly', { viewport: vp.name, account: acctB.key }, async () => {
      await navigateInApp(page, '/search', timeoutMs);
      await page.getByRole('heading', { name: 'Explore Routes' }).waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('#search-q').fill('Lemmon');
      await page.waitForTimeout(450);
      await page.locator('.explore-cards-grid .route-card').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const ids = await collectExploreCardRouteIds(page);
      assert(ids.includes('mt-lemmon'), `Expected mt-lemmon in Account B Explore results, got [${ids.join(', ')}]`);
      return `found ${ids.length} route(s) incl. mt-lemmon`;
    });

    // Add distinct queue item + note for Account B
    await reporter.runCheck('Account B maintains independent My list queue & note', { viewport: vp.name, account: acctB.key }, async () => {
      await navigateInApp(page, `/routes/${acctB.queueRouteId}`, timeoutMs);
      const addBtn = page.locator('[aria-label="Route actions"]').getByRole('button', { name: /Add to My list|In My list/i });
      await addBtn.waitFor({ state: 'visible', timeout: timeoutMs });
      if ((await addBtn.textContent() || '').includes('Add to My list')) {
        await addBtn.click();
      }
      await page.waitForFunction(() => document.body.innerText.includes('In My list'), null, { timeout: timeoutMs });

      await navigateInApp(page, '/my-list', timeoutMs);
      await page.locator('ol.queue-list li.queue-item').first().waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('ol.queue-list').getByRole('button', { name: /Add note|Edit note/i }).first().click();
      await page.locator('ol.queue-list textarea').first().fill(SYNTHETIC_NOTE_B);
      await page.locator('ol.queue-list').getByRole('button', { name: 'Save note' }).click();
      await page.waitForFunction(
        (marker) => document.querySelector('ol.queue-list')?.textContent?.includes(marker),
        SYNTHETIC_NOTE_B,
        { timeout: timeoutMs },
      );
      return `queued=${acctB.queueRouteId} noteSaved=true`;
    });

    // Verify Account A still sees ONLY Account A's note & queue after switching back
    await switchDemoRider(page, acctA, timeoutMs);
    await reporter.runCheck('Switching back to Account A preserves Account A state without Account B leak', { viewport: vp.name, account: acctA.key }, async () => {
      await navigateInApp(page, '/my-list', timeoutMs);
      await page.locator('ol.queue-list li.queue-item').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const text = await page.locator('main').innerText();
      assert(text.includes(SYNTHETIC_NOTE_A), 'Account A note missing after switching back');
      assert(!text.includes(SYNTHETIC_NOTE_B), 'Account B note leaked into Account A My list');
      return 'Account A state intact, no Account B leak';
    });

    // Switch to Guest and verify zero leftover signed-in UI/notes
    await switchDemoRider(page, null, timeoutMs);
    await reporter.runCheck('Switching to guest clears personalized UI and private notes', { viewport: vp.name, account: 'guest' }, async () => {
      await navigateInApp(page, '/', timeoutMs);
      await page.locator('h1').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const homeText = await page.locator('main').innerText();
      assert((await page.locator('[aria-label="Pick up where I left off"]').count()) === 0, 'Resume band persisted after switching to guest');
      assert(!homeText.includes(SYNTHETIC_NOTE_A) && !homeText.includes(SYNTHETIC_NOTE_B), 'Private note persisted on guest Home');
      assert(!homeText.includes(SYNTHETIC_BIKE_A), 'Garage bike persisted on guest Home');

      const leakedInStorage = await page.evaluate(
        ([noteA, noteB]) => {
          for (let i = 0; i < window.localStorage.length; i += 1) {
            const k = window.localStorage.key(i) || '';
            const v = window.localStorage.getItem(k) || '';
            if (v.includes(noteA) || v.includes(noteB)) return k;
          }
          return null;
        },
        [SYNTHETIC_NOTE_A, SYNTHETIC_NOTE_B],
      );
      assert(!leakedInStorage, `Private note unexpectedly stored in localStorage key "${leakedInStorage}"`);
      return 'clean guest switch, zero localStorage note leak';
    });

    // Restore clean demo state before closing
    await resetDemoIfAvailable(page, timeoutMs);
  } finally {
    await context.close();
  }
}

async function exerciseOfflineAndRideMode(browser, origin, reporter, timeoutMs) {
  const vp = { name: 'mobile', width: 390, height: 844, hasTouch: true };
  const account = 'guest';
  const context = await browser.newContext({
    viewport: { width: vp.width, height: vp.height },
    hasTouch: vp.hasTouch,
  });
  const { bindPage } = await attachSafetyAndTelemetry(context, origin, reporter, 'offline-ride-mode', { blockTiles: true });
  const page = await context.newPage();
  page.setDefaultTimeout(timeoutMs);
  bindPage(page);

  try {
    await page.goto(`${origin}/routes/yarnell-hill`, { waitUntil: 'domcontentloaded' });
    await page.locator('.re-root').waitFor({ state: 'visible', timeout: timeoutMs });

    await reporter.runCheck('Download offline route package and verify clean storage', { viewport: vp.name, account }, async () => {
      await page.getByRole('tab', { name: 'Offline & Ride Mode' }).click();
      await page.getByRole('button', { name: /Download offline package|Update offline package/i }).click();
      await page.locator('.re-pack-row').first().waitFor({ state: 'visible', timeout: timeoutMs });

      const packText = await page.locator('.re-pack-row').first().innerText();
      assert(/Yarnell Hill/i.test(packText), `Expected Yarnell Hill pack row, got "${packText}"`);

      const storageCheck = await page.evaluate(
        ([noteA, noteB]) => {
          const idxRaw = window.localStorage.getItem('rocketmoto-offline-packs-index-v1');
          const packRaw = window.localStorage.getItem('rocketmoto-offline-pack-v1:yarnell-hill');
          if (!idxRaw || !packRaw) return { ok: false, reason: 'missing offline pack keys in localStorage' };
          if (packRaw.includes(noteA) || packRaw.includes(noteB)) return { ok: false, reason: 'private note leaked into offline pack' };
          if (/sb-auth-token|access_token|refresh_token/i.test(packRaw)) return { ok: false, reason: 'auth token marker found in offline pack' };
          const parsed = JSON.parse(packRaw);
          return {
            ok: parsed.schemaVersion === 1 && Array.isArray(parsed.trackPoints) && parsed.trackPoints.length >= 2 && Boolean(parsed.gpxXml),
            bytes: packRaw.length,
            pts: parsed.trackPoints?.length || 0,
          };
        },
        [SYNTHETIC_NOTE_A, SYNTHETIC_NOTE_B],
      );
      assert(storageCheck.ok, storageCheck.reason || 'invalid offline package payload');
      return `${storageCheck.pts} track pts, ${storageCheck.bytes} bytes, no private data`;
    });

    await reporter.snap(page, 'mobile-offline-pack-saved.png', 'Mobile offline package saved');

    await reporter.runCheck('Ride Mode high-contrast overlay opens vector map and exits cleanly', { viewport: vp.name, account }, async () => {
      await page.getByRole('button', { name: 'Enter Ride Mode' }).click();
      const overlay = page.locator('.rm-ride-overlay[role="dialog"]');
      await overlay.waitFor({ state: 'visible', timeout: timeoutMs });
      await overlay.locator('svg.rm-ride-map-svg').waitFor({ state: 'visible', timeout: timeoutMs });
      await reporter.snap(page, 'mobile-ride-mode.png', 'Mobile high-contrast Ride Mode');
      await overlay.getByRole('button', { name: 'Exit Ride Mode' }).click();
      await overlay.waitFor({ state: 'hidden', timeout: timeoutMs });
      return 'vector map rendered and closed';
    });

    // Check offline.html standalone rendering of saved vector package
    await reporter.runCheck('Offline fallback page renders saved vector package without network', { viewport: vp.name, account }, async () => {
      const swInfo = await page.evaluate(async () => {
        if (!('serviceWorker' in navigator)) return { supported: false, count: 0 };
        const regs = await navigator.serviceWorker.getRegistrations();
        return { supported: true, count: regs.length, active: regs.some((r) => Boolean(r.active)) };
      });

      await page.goto(`${origin}/offline.html`, { waitUntil: 'domcontentloaded' });
      await page.locator('.pack-card').first().waitFor({ state: 'visible', timeout: timeoutMs });
      await page.locator('.pack-svg').first().waitFor({ state: 'visible', timeout: timeoutMs });
      const offlineTitle = (await page.locator('h1').textContent() || '').trim();
      assert(/You are offline/i.test(offlineTitle), `Unexpected offline.html heading: "${offlineTitle}"`);

      await context.setOffline(true);
      await page.waitForTimeout(100);
      const packTextOffline = await page.locator('.pack-card').first().innerText();
      assert(/Yarnell Hill/i.test(packTextOffline), 'Saved pack missing on offline.html');
      await reporter.snap(page, 'mobile-offline-fallback.png', 'Mobile offline.html with saved pack');

      let swReloadNote = 'sw=inactive';
      if (swInfo.active) {
        try {
          await page.goto(`${origin}/`, { waitUntil: 'domcontentloaded', timeout: 5000 });
          const offlineHeading = (await page.locator('h1').textContent() || '').trim();
          assert(/You are offline/i.test(offlineHeading), `SW offline navigation did not show offline fallback (got "${offlineHeading}")`);
          swReloadNote = 'sw=active-served-offline';
        } finally {
          await context.setOffline(false);
        }
      } else {
        await context.setOffline(false);
      }
      return `offline.html rendered .pack-svg (${swReloadNote})`;
    });

    // Clean up saved offline pack and verify storage resets to 0
    await reporter.runCheck('Delete offline package clears local storage', { viewport: vp.name, account }, async () => {
      await page.goto(`${origin}/routes/yarnell-hill`, { waitUntil: 'domcontentloaded' });
      await page.getByRole('tab', { name: 'Offline & Ride Mode' }).click();
      await page.locator('.re-pack-row').first().waitFor({ state: 'visible', timeout: timeoutMs });
      await page.getByRole('button', { name: /Delete offline package for/i }).first().click();
      await page.waitForFunction(
        () => !window.localStorage.getItem('rocketmoto-offline-pack-v1:yarnell-hill'),
        null,
        { timeout: timeoutMs },
      );
      const summaryText = await page.locator('.re-root').innerText();
      assert(/0 packs/i.test(summaryText), 'Expected Offline storage (0 packs) after delete');
      return 'pack deleted cleanly';
    });
  } finally {
    await context.setOffline(false).catch(() => {});
    await context.close();
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const origin = assertLoopbackUrl(opts.url);
  const outDir = assertOutputDir(opts.outDir);
  const reporter = createReporter(outDir);
  reporter.state.baseUrl = origin;

  let browser;
  try {
    await verifyServerReachable(origin, opts.timeoutMs);

    const pw = await loadPlaywright(opts.pwPath);
    const launched = await launchBrowser(pw, opts.browser);
    browser = launched.browser;
    reporter.state.browser = launched.label;
    console.log(`RM-qa running against ${origin} with ${launched.label} -> ${outDir}`);

    // Guest flows across desktop & mobile
    for (const vp of VIEWPORTS) {
      await exerciseGuestViewport(browser, origin, vp, reporter, opts.timeoutMs);
    }

    // Cold deep link + Explore with map tiles blocked
    await exerciseTileBlockedColdDeepLink(browser, origin, reporter, opts.timeoutMs);

    // Two-account isolation flows
    if (reporter.state.appMode === 'demo') {
      for (const vp of VIEWPORTS) {
        await exerciseDemoTwoAccounts(browser, origin, vp, reporter, opts.timeoutMs);
      }
    } else if (reporter.state.appMode === 'live') {
      const hasLiveCreds = Boolean(
        process.env.RM_TEST_EMAIL_A &&
        process.env.RM_TEST_PASSWORD_A &&
        process.env.RM_TEST_EMAIL_B &&
        process.env.RM_TEST_PASSWORD_B,
      );
      reporter.skipCheck(
        'Two-account live isolation checks',
        { viewport: 'desktop+mobile', account: 'account-a+b' },
        hasLiveCreds
          ? 'Live-mode sign-in automation not executed against local preview; run demo build or Codex-approved staging flow.'
          : 'Live preview detected and no RM_TEST_EMAIL_*/RM_TEST_PASSWORD_* env vars supplied.',
      );
    } else {
      reporter.skipCheck(
        'Two-account isolation checks',
        { viewport: 'desktop+mobile', account: 'account-a+b' },
        `Unrecognized app mode: ${reporter.state.appMode}`,
      );
    }

    // Offline package download, Ride Mode vector overlay, offline.html & delete
    await exerciseOfflineAndRideMode(browser, origin, reporter, opts.timeoutMs);
  } catch (err) {
    reporter.state.pageErrors.push({
      context: 'harness',
      message: redactText(err?.message || String(err)),
    });
    console.error('Harness error:', redactText(err?.message || String(err)));
  } finally {
    if (browser) {
      await browser.close().catch(() => {});
    }
  }

  const report = reporter.finalize();
  console.log(
    `\nRM-qa finished: ${report.counts.pass} pass, ${report.counts.fail} fail, ${report.counts.skip} skip, ` +
    `${report.pageErrors.length} pageErrors, ${report.sameOriginHttpErrors.length} httpErrors -> ${path.join(outDir, 'summary.md')}`,
  );
  process.exitCode = report.ok ? 0 : 1;
}

main();
