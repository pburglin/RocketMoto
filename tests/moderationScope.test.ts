import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const moderationSrc = readFileSync(new URL('../src/pages/Moderation.tsx', import.meta.url), 'utf8');

test('Moderation uses strictly bounded public column projections for author and route labels', () => {
  assert.match(moderationSrc, /const MODERATION_META_CHUNK_SIZE = 50;/);
  assert.match(moderationSrc, /const MODERATION_META_MAX_IDS = 200;/);
  assert.match(moderationSrc, /const PUBLIC_USER_LABEL_COLUMNS = 'id,username';/);
  assert.match(moderationSrc, /const PUBLIC_ROUTE_LABEL_COLUMNS = 'id,title';/);
  assert.match(
    moderationSrc,
    /const PUBLIC_STAGE_LABEL_COLUMNS = 'route_id,short_title:details->shortTitle';/,
  );

  // Never query private user columns or heavy stage details payloads.
  assert.doesNotMatch(moderationSrc, /\.from\('users'\)\s*\.select\(\s*'\*'/);
  assert.doesNotMatch(moderationSrc, /\.from\('route_stages'\)\s*\.select\(\s*'details'/);
  assert.doesNotMatch(moderationSrc.slice(moderationSrc.indexOf('const MODERATION_META_CHUNK_SIZE'), moderationSrc.indexOf('export function Moderation')), /preservedTrack|elevationProfile|roadGeometry/);
});

test('Moderation resolves only relevant IDs via chunked .in() queries in admin mode', () => {
  assert.match(
    moderationSrc,
    /\.from\('users'\)\s*\.select\(PUBLIC_USER_LABEL_COLUMNS\)\s*\.in\('id', chunk\)/,
  );
  assert.match(
    moderationSrc,
    /\.from\('routes'\)\s*\.select\(PUBLIC_ROUTE_LABEL_COLUMNS\)\s*\.in\('id', chunk\)/,
  );
  assert.match(
    moderationSrc,
    /\.from\('route_stages'\)\s*\.select\(PUBLIC_STAGE_LABEL_COLUMNS\)\s*\.in\('route_id', chunk\)/,
  );

  // Skip querying the signed-in admin's own profile ID.
  assert.match(moderationSrc, /\.filter\(\(id\) => id && id !== expectedUserId\)/);
  // Skip metadata queries entirely when there are no IDs to resolve.
  assert.match(moderationSrc, /if \(authorIdsToResolve\.length > 0 \|\| routeIdsToResolve\.length > 0\)/);
  assert.match(moderationSrc, /if \(ids\.length === 0\) return \{ labels: \{\}, failed: false \};/);
});

test('Moderation uses resolved labels with account-only and demo fallbacks', () => {
  assert.match(
    moderationSrc,
    /authorLabels\[item\.authorId\]\s*\?\?\s*\(item\.authorId === activeUser\?\.id \? activeUser\.displayName : undefined\)\s*\?\?\s*state\.users\.find\(\(u\) => u\.id === item\.authorId\)\?\.displayName\s*\?\?\s*item\.authorId\.slice\(0, 8\)/,
  );
  assert.match(
    moderationSrc,
    /routeLabels\[cond\.routeId\]\s*\?\?\s*\(routeRef \? routeRef\.shortTitle \|\| routeRef\.title : undefined\)\s*\?\?\s*`Route \$\{cond\.routeId\.slice\(0, 8\)\}`/,
  );
});

test('Moderation preserves demo gating and handles partial queue/metadata failures', () => {
  assert.match(moderationSrc, /if \(!live \|\| !db \|\| !activeUserId\)/);
  assert.match(moderationSrc, /if \(!live \|\| !moderation\.supported\)/);
  assert.match(moderationSrc, /Promise\.allSettled\(\[/);
  assert.match(moderationSrc, /\['42P01', 'PGRST205'\]\.includes\(error\.code \?\? ''\)/);
  assert.match(moderationSrc, /setMetadataWarning\(/);
  assert.match(
    moderationSrc,
    /Some author or route labels could not be loaded\. Showing short IDs where unavailable\./,
  );
});

test('Moderation guards loads and mutations against stale sessions and unmounts', () => {
  assert.match(moderationSrc, /const mountedRef = useRef\(true\);/);
  assert.match(moderationSrc, /const loadTokenRef = useRef\(0\);/);
  assert.match(moderationSrc, /const clearQueueState = useCallback\(/);

  // Every async boundary checks auth.getSession() against expectedUserId.
  const sessionChecks = moderationSrc.match(/client\.auth\.getSession\(\)/g) ?? [];
  assert.ok(
    sessionChecks.length >= 7,
    `expected >= 7 session guards across load and moderation actions, got ${sessionChecks.length}`,
  );

  // Cleanup invalidates in-flight loads when mode, user, admin flag, or mount changes.
  assert.match(
    moderationSrc,
    /useEffect\(\(\) => \{\s*void load\(\);\s*return \(\) => \{\s*loadTokenRef\.current \+= 1;\s*\};\s*\}, \[load\]\);/,
  );
  assert.match(
    moderationSrc,
    /Your session changed or expired\. Sign in again to continue\./,
  );
});
