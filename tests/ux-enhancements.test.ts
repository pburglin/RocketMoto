import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clearExploreScrollSnapshot,
  getExploreScrollKey,
  loadExploreScrollSnapshot,
  MAX_RESTORED_EXPLORE_ITEMS,
  saveExploreScrollSnapshot,
} from '../src/lib/exploreScroll.ts';
import type { StorageLike } from '../src/lib/explorePreferences.ts';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => { data.set(k, v); },
    removeItem: (k) => { data.delete(k); },
  };
}

test('index.html loads rocket-metrics.js asynchronously in head for all pages', () => {
  const html = readFileSync('index.html', 'utf8');
  const head = html.match(/<head>([\s\S]*?)<\/head>/i)?.[1] ?? '';
  assert.match(
    head,
    /<script\s+src="https:\/\/rocketwebmetrics\.netlify\.app\/rocket-metrics\.js"\s+async><\/script>/,
  );
});

test('MyList renders compact route card with 1 photo and key details', () => {
  const src = readFileSync('src/pages/MyList.tsx', 'utf8');
  assert.match(src, /<RouteImage/);
  assert.match(src, /queue-route-card/);
  assert.match(src, /formatDistance\(route\.distanceKm, distanceUnit\)/);
  assert.match(src, /formatDuration\(route\.durationMinutes\)/);
  assert.match(src, /formatElevation\(route\.elevationGainFt, distanceUnit\)/);
  assert.match(src, /formatSurfaceDifficulty\(route\.surface, route\.difficulty\)/);
  assert.match(src, /\{stats\.score\} votes/);

  const css = readFileSync('src/styles/theme.css', 'utf8');
  assert.match(css, /\.queue-route-card\s*\{/);
  assert.match(css, /\.queue-route-thumb\s*\{/);
});

test('exploreScroll persists, clamps, isolates by user, clears, and guards bad storage', () => {
  const storage = createMemoryStorage();

  saveExploreScrollSnapshot(
    'rider-1',
    { filterKey: '{"q":"lemmon"}', scrollY: 1420.6, loadedCount: 40 },
    storage,
  );
  assert.deepEqual(loadExploreScrollSnapshot('rider-1', storage), {
    filterKey: '{"q":"lemmon"}',
    scrollY: 1421,
    loadedCount: 40,
  });

  // Rider isolation
  assert.equal(loadExploreScrollSnapshot('rider-2', storage), null);
  assert.equal(loadExploreScrollSnapshot(null, storage), null);
  assert.notEqual(getExploreScrollKey('rider-1'), getExploreScrollKey(null));

  // Clamping
  saveExploreScrollSnapshot(
    'rider-1',
    { filterKey: 'k', scrollY: -50, loadedCount: 999 },
    storage,
  );
  assert.deepEqual(loadExploreScrollSnapshot('rider-1', storage), {
    filterKey: 'k',
    scrollY: 0,
    loadedCount: MAX_RESTORED_EXPLORE_ITEMS,
  });

  // Clear
  clearExploreScrollSnapshot('rider-1', storage);
  assert.equal(loadExploreScrollSnapshot('rider-1', storage), null);

  // Malformed and throwing storage
  storage.setItem(getExploreScrollKey('u'), '{bad');
  assert.equal(loadExploreScrollSnapshot('u', storage), null);
  const throwing: StorageLike = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
    removeItem() { throw new Error('blocked'); },
  };
  assert.equal(loadExploreScrollSnapshot('u', throwing), null);
  assert.doesNotThrow(() => saveExploreScrollSnapshot('u', { filterKey: 'k', scrollY: 100, loadedCount: 20 }, throwing));
  assert.doesNotThrow(() => clearExploreScrollSnapshot('u', throwing));
});

test('SearchResults restores scroll position and loaded pages on POP/Back', () => {
  const src = readFileSync('src/pages/SearchResults.tsx', 'utf8');
  assert.match(src, /useNavigationType/);
  assert.match(src, /navigationType === 'POP'/);
  assert.match(src, /loadExploreScrollSnapshot/);
  assert.match(src, /saveExploreScrollSnapshot/);
  assert.match(src, /clearExploreScrollSnapshot/);
  assert.match(src, /const handleCardClickCapture = useCallback/);
  assert.match(src, /onClickCapture=\{\(e\) => handleCardClickCapture\(route\.id, e\)\}/);
  assert.match(src, /window\.scrollTo\?\.\(\{ top: targetWindowY, behavior: 'instant' \}\)/);
  assert.match(src, /listEl\.scrollTo\?\.\(\{ top: targetListTop, behavior: 'instant' \}\)/);
  assert.match(src, /if \(Math\.abs\(listEl\.scrollTop - targetListTop\) > 1\)\s*\{\s*listEl\.scrollTop = targetListTop;\s*\}/);
});

test('backfill-road-cache script defaults to dry-run and requires service role key for apply', () => {
  const src = readFileSync('scripts/backfill-road-cache.mjs', 'utf8');
  assert.match(src, /const dryRun = !apply \|\| args\.includes\('--dry-run'\)/);
  assert.match(src, /--apply requires SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(src, /route_road_cache/);
  assert.match(src, /encodePolyline5/);
});
