import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const routeDetailsSource = readFileSync(path.join(repoRoot, 'src/pages/RouteDetails.tsx'), 'utf8');
const themeCssSource = readFileSync(path.join(repoRoot, 'src/styles/theme.css'), 'utf8');

const DIGEST_ANCHORS = ['conditions', 'map', 'confidence', 'photos', 'notes'] as const;

function countOccurrences(source: string, pattern: RegExp): number {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  return (source.match(new RegExp(pattern.source, flags)) ?? []).length;
}

function getTagWithId(source: string, id: string): string {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = source.match(new RegExp(`<div\\b[^>]*\\bid="${escaped}"[^>]*>`));
  assert.ok(match, `Expected a <div> with id="${id}" in RouteDetails.tsx`);
  return match[0];
}

test('RouteDetails defines each digest anchor ID exactly once', () => {
  for (const id of DIGEST_ANCHORS) {
    assert.equal(
      countOccurrences(routeDetailsSource, new RegExp(`\\bid="${id}"`)),
      1,
      `Expected id="${id}" to appear exactly once in RouteDetails.tsx`,
    );
  }
  assert.equal(
    countOccurrences(routeDetailsSource, /\bid="track-error-fallback"/),
    1,
    'Expected id="track-error-fallback" to appear exactly once in RouteDetails.tsx',
  );
});

test('all digest anchor targets and track error fallback are focusable and sticky-header safe', () => {
  for (const id of [...DIGEST_ANCHORS, 'track-error-fallback']) {
    const openingTag = getTagWithId(routeDetailsSource, id);
    assert.match(openingTag, /\btabIndex=\{-1\}/, `Expected id="${id}" to have tabIndex={-1}`);
    assert.match(
      openingTag,
      /scrollMarginTop:\s*DIGEST_ANCHOR_SCROLL_MARGIN/,
      `Expected id="${id}" to apply scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN`,
    );
  }

  const fallbackTag = getTagWithId(routeDetailsSource, 'track-error-fallback');
  assert.match(fallbackTag, /\brole="alert"/, 'Expected track-error-fallback to have role="alert"');
});

test('digest anchor scroll margin clears the sticky topbar height', () => {
  const marginMatch = routeDetailsSource.match(/const DIGEST_ANCHOR_SCROLL_MARGIN = '(\d+(?:\.\d+)?)rem'/);
  assert.ok(marginMatch, 'Expected DIGEST_ANCHOR_SCROLL_MARGIN to be defined in rem');
  const scrollMarginPx = Number(marginMatch[1]) * 16;

  const topbarMatch = themeCssSource.match(/\.topbar\s*\{[^}]*height:\s*(\d+(?:\.\d+)?)px/);
  assert.ok(topbarMatch, 'Expected .topbar height in px in src/styles/theme.css');
  const topbarHeightPx = Number(topbarMatch[1]);

  assert.ok(
    scrollMarginPx > topbarHeightPx,
    `Expected scrollMarginTop (${scrollMarginPx}px) to exceed sticky .topbar height (${topbarHeightPx}px)`,
  );
});

test('scroll reset to top is guarded against POP (Back/Forward) and hash deep links', () => {
  assert.match(
    routeDetailsSource,
    /import\s*\{[^}]*\buseNavigationType\b[^}]*\}\s*from\s*'react-router-dom'/,
    'Expected RouteDetails to import useNavigationType from react-router-dom',
  );
  assert.match(
    routeDetailsSource,
    /function shouldResetScrollToTop\(navigationType:\s*string,\s*hash:\s*string\):\s*boolean\s*\{\s*return navigationType !== 'POP' && !hash;\s*\}/,
    'Expected shouldResetScrollToTop to skip scroll reset on POP or non-empty hash',
  );
  assert.match(
    routeDetailsSource,
    /if\s*\(shouldResetScrollToTop\(navigationTypeRef\.current,\s*locationHashRef\.current\)\)\s*\{\s*window\.scrollTo\?\.\(\{\s*top:\s*0,\s*behavior:\s*'auto'\s*\}\);\s*\}/,
    'Expected the route-change effect to guard window.scrollTo with shouldResetScrollToTop',
  );
});

test('anchor scroll effect waits for async data, handles confidence failure, and avoids repeated jumps', () => {
  // Tracks settled conditions per route ID instead of relying solely on !conditionsLoading.
  assert.match(routeDetailsSource, /const \[conditionsSettledKey,\s*setConditionsSettledKey\] = useState<string \| null>\(null\)/);
  assert.match(routeDetailsSource, /setConditionsSettledKey\(routeId\)/);
  assert.match(routeDetailsSource, /const conditionsSettled = Boolean\(route && !conditionsLoading && conditionsSettledKey === route\.id\)/);

  // Readiness rules by anchor type.
  assert.match(routeDetailsSource, /case 'map':\s*return true;/);
  assert.match(routeDetailsSource, /case 'confidence':\s*return trackSettled;/);
  assert.match(
    routeDetailsSource,
    /case 'conditions':\s*case 'notes':\s*case 'photos':\s*return trackSettled && status\.conditionsSettled;/,
  );

  // Confidence failure falls back to the track-error-fallback alert panel.
  assert.match(
    routeDetailsSource,
    /if\s*\(anchor === 'confidence' && !status\.trackReady && status\.hasTrackError\)\s*\{\s*return getElement\('track-error-fallback'\) \?\? getElement\(anchor\);\s*\}/,
  );

  // Deduplicates jumps per navigation key + route ID + anchor, and clears when hash is removed.
  assert.match(routeDetailsSource, /const anchorRequestKey = digestAnchor \? `\$\{navKey\}::\$\{route\?\.id \?\? id \?\? ''\}::#\$\{digestAnchor\}` : null;/);
  assert.match(routeDetailsSource, /if\s*\(!digestAnchor \|\| !anchorRequestKey\)\s*\{\s*handledAnchorKeyRef\.current = null;\s*return;\s*\}/);
  assert.match(routeDetailsSource, /if\s*\(handledAnchorKeyRef\.current === anchorRequestKey\) return;/);
  assert.match(routeDetailsSource, /handledAnchorKeyRef\.current = anchorRequestKey;/);

  // Accessible scroll + focus without fighting scroll position and respecting reduced motion.
  assert.match(routeDetailsSource, /prefers-reduced-motion:\s*reduce/);
  assert.match(routeDetailsSource, /target\.scrollIntoView\?\.\(\{\s*block:\s*'start',\s*behavior\s*\}\)/);
  assert.match(routeDetailsSource, /target\.focus\?\.\(\{\s*preventScroll:\s*true\s*\}\)/);
});

test('RouteConfidencePanel stays gated on trackReady without adding an empty wrapper box', () => {
  assert.match(
    routeDetailsSource,
    /\{trackReady && \(\s*<div id="confidence" tabIndex=\{-1\} style=\{\{ scrollMarginTop: DIGEST_ANCHOR_SCROLL_MARGIN, minWidth: 0 \}\}>\s*<RouteConfidencePanel/,
  );
});
