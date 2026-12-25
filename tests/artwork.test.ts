import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDifficultyLabel,
  formatRouteMeta,
  formatSurfaceDifficulty,
  formatSurfaceLabel,
  isSafeImageUrl,
  normalizeDifficulty,
  normalizeDisplayText,
  normalizePhotoSource,
  pickRouteIllustration,
} from '../src/lib/artwork.ts';
import {
  getCachedCoverPhoto,
  invalidateCoverPhoto,
  loadCoverPhotoBounded,
  resetCoverPhotoCache,
} from '../src/lib/photoLoader.ts';

test('pickRouteIllustration distinguishes dirt/trail dual-sport from paved street and scenery', () => {
  // Dirt / trail / dual-sport
  assert.equal(
    pickRouteIllustration({ surface: 'gravel', tags: ['dirt'], title: 'Forest Road 300' }),
    '/gravel.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'unknown', tags: ['desert'], title: 'Dual-sport canyon wash trail' }),
    '/castle.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'mixed', tags: ['dirt', 'water'], title: 'Seven Springs creek crossing' }),
    '/gravel.webp',
  );

  // Water / canyon scenery
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['water', 'scenic'], title: 'Lake loop' }),
    '/bartlett.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['water', 'desert'], title: 'Canyon Rim Lake' }),
    '/apache.webp',
  );

  // Forest / mountain / touring / street
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['forest', 'scenic'], title: 'Ponderosa pines' }),
    '/pines.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['mountain', 'curves'], title: 'Switchback pass' }),
    '/mingus.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['mountain', 'forest'], title: 'Sky island summit' }),
    '/lemmon.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['touring', 'street'], title: 'Highway connector' }),
    '/beeline.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['curves', 'desert', 'street'], title: 'Sunset sweepers' }),
    '/yarnell.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['coastal', 'scenic'], title: 'Coast Highway 1' }),
    '/bartlett.webp',
  );
  assert.equal(
    pickRouteIllustration({ surface: 'paved', tags: ['coastal'], title: 'Ocean cliffside canyon' }),
    '/apache.webp',
  );
});

test('loadCoverPhotoBounded preserves fallback photo candidates in order', async () => {
  resetCoverPhotoCache();
  const entry = await loadCoverPhotoBounded('multi', async () => ({
    url: 'https://example.com/1.jpg',
    caption: 'First',
    candidates: [
      'https://example.com/1.jpg',
      'javascript:alert(1)',
      'https://example.com/2.jpg',
      'https://example.com/3.jpg',
    ],
  }));
  assert.deepEqual(entry?.candidates, [
    'https://example.com/1.jpg',
    'https://example.com/2.jpg',
    'https://example.com/3.jpg',
  ]);
});

test('normalizePhotoSource accepts https, blob, data URIs, and raw base64 blobs while rejecting unsafe URLs', () => {
  assert.equal(isSafeImageUrl('https://example.com/photo.jpg'), true);
  assert.equal(isSafeImageUrl('blob:https://rocketmoto.us/1234-5678'), true);
  assert.equal(isSafeImageUrl('/gravel.webp'), true);
  assert.equal(isSafeImageUrl('javascript:alert(1)'), false);
  assert.equal(isSafeImageUrl('data:text/html;base64,PGh0bWw+'), false);

  const rawJpeg = '/9j/' + 'A'.repeat(40);
  assert.equal(normalizePhotoSource(rawJpeg), `data:image/jpeg;base64,${rawJpeg}`);

  const rawPng = 'iVBOR' + 'B'.repeat(40);
  assert.equal(normalizePhotoSource(rawPng), `data:image/png;base64,${rawPng}`);

  assert.equal(normalizePhotoSource('not-an-image'), null);
});

test('metadata formatters never emit UNKNOWN or dangling separators', () => {
  assert.equal(normalizeDifficulty('easy'), 'Easy');
  assert.equal(normalizeDifficulty('  EaSy \t\n '), 'Easy');
  assert.equal(normalizeDifficulty('EASY'), 'Easy');
  assert.equal(normalizeDifficulty('technical'), 'Technical');
  assert.equal(normalizeDifficulty('mystery'), 'Unknown');
  assert.equal(formatSurfaceLabel('unknown'), null);
  assert.equal(formatDifficultyLabel('Unknown'), null);
  assert.equal(formatDifficultyLabel('  easy '), 'Easy');
  assert.equal(formatSurfaceDifficulty('unknown', 'Unknown'), '');
  assert.equal(formatSurfaceDifficulty('paved', 'Unknown'), 'Paved');
  assert.equal(formatSurfaceDifficulty('paved', 'EASY'), 'Paved · Easy');
  assert.equal(formatSurfaceDifficulty('unknown', 'Backcountry'), 'Backcountry');
  assert.equal(formatSurfaceDifficulty('gravel', 'Technical'), 'Gravel · Technical');
  assert.equal(formatRouteMeta(['', 'Unknown', 'Paved', null, 'Moderate']), 'Paved · Moderate');
  assert.equal(formatRouteMeta(['', 'unknown', null]), '');
});

test('loadCoverPhotoBounded caps concurrency, caches results, retries transient failures, and invalidates', async () => {
  resetCoverPhotoCache();
  let inFlight = 0;
  let maxObserved = 0;

  const fetcher = async (id: string) => {
    inFlight += 1;
    maxObserved = Math.max(maxObserved, inFlight);
    await new Promise((r) => setTimeout(r, 15));
    inFlight -= 1;
    if (id === 'fail-once') throw new Error('network');
    return { url: `https://example.com/${id}.jpg`, caption: id };
  };

  await Promise.all([
    loadCoverPhotoBounded('r1', fetcher),
    loadCoverPhotoBounded('r2', fetcher),
    loadCoverPhotoBounded('r3', fetcher),
    loadCoverPhotoBounded('r4', fetcher),
    loadCoverPhotoBounded('r5', fetcher),
  ]);
  assert.ok(maxObserved <= 3, `Expected concurrency <= 3, got ${maxObserved}`);
  assert.equal(getCachedCoverPhoto('r1')?.url, 'https://example.com/r1.jpg');

  // Transient error does not poison cache
  const failed = await loadCoverPhotoBounded('fail-once', fetcher);
  assert.equal(failed, null);
  assert.equal(getCachedCoverPhoto('fail-once'), undefined);

  // Invalidate clears cache for updated route
  invalidateCoverPhoto('r1');
  assert.equal(getCachedCoverPhoto('r1'), undefined);
});

test('normalizeDisplayText converts U+00A0 nonbreaking spaces to ordinary spaces without mutating input', () => {
  const nbsp = '\u00A0';
  const rawTitle = `Death${nbsp}Valley${nbsp}National${nbsp}Park`;
  const summaryWords = [
    'Long', 'desert', 'highway', 'winding', 'past', 'colorful', 'canyons',
    'salt', 'flats', 'sand', 'dunes', 'and', 'dramatic', 'views', 'across',
    'Death', 'Valley', 'National', 'Park',
  ];
  assert.equal(summaryWords.length - 1, 18);
  const rawSummary = summaryWords.join(nbsp);
  const rawDescription = `Start${nbsp}before${nbsp}dawn${nbsp}and${nbsp}carry${nbsp}extra${nbsp}water.`;

  assert.equal(normalizeDisplayText(rawTitle), 'Death Valley National Park');
  assert.equal(normalizeDisplayText(rawSummary), summaryWords.join(' '));
  assert.equal(normalizeDisplayText(rawSummary).includes(nbsp), false);
  assert.equal(normalizeDisplayText(rawDescription), 'Start before dawn and carry extra water.');
  assert.equal(rawSummary.includes(nbsp), true);
  assert.equal(normalizeDisplayText(null), '');
  assert.equal(normalizeDisplayText(undefined), '');
});
