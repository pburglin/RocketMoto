import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const currentDir = dirname(fileURLToPath(import.meta.url));
const routeDetailsPath = resolve(currentDir, '../src/pages/RouteDetails.tsx');
const source = readFileSync(routeDetailsPath, 'utf8');

test('RouteDetails loads provenance with throwOnError and preserves v1 missing-table fallback', () => {
  assert.match(
    source,
    /loadRouteProvenanceMeta\(\s*current\.id,\s*\{[\s\S]*?localFallback:\s*current,[\s\S]*?throwOnError:\s*true,[\s\S]*?\}\s*\)/,
  );
  assert.doesNotMatch(source, /loadRouteProvenanceMeta[\s\S]{0,160}\.catch\(\(\)\s*=>\s*\(\{\s*\}\)\)/);
  assert.match(source, /MISSING_STAGE_TABLE_CODES\s*=\s*new Set\(\['42P01',\s*'PGRST205'\]\)/);
  assert.match(source, /if\s*\(isMissingStageTableError\(err\)\)\s*\{\s*return\s*\{\s*ok:\s*true as const,\s*provenance:\s*extractRouteProvenance\(current\)\s*\};/);
});

test('RouteDetails guards against stale responses and route changes', () => {
  assert.match(source, /const reqId = \+\+trackReqIdRef\.current;/);
  assert.match(source, /const keyForRun = trackKey;/);
  assert.match(source, /if\s*\(signal\.aborted \|\| trackReqIdRef\.current !== reqId\)\s*return;/);
  assert.match(source, /if\s*\(trackReqIdRef\.current === reqId\)\s*\{\s*trackReqIdRef\.current \+= 1;\s*\}/);
  assert.match(source, /const trackReady = loadedTrack\?\.key === trackKey;/);
  assert.match(source, /const activeTrackError = !trackReady && trackLoadError\?\.key === trackKey \? trackLoadError\.message : null;/);
});

test('RouteDetails blocks exports and ride planner on true failure with accessible retry', () => {
  assert.match(source, /if\s*\(!provenanceResult\.ok\)\s*\{\s*setLoadedTrack\(null\);\s*setTrackLoadError\(/);
  assert.match(source, /const handleDownloadGpx = \(\) => \{\s*if \(!trackReady\) return;/);

  const alertMatches = source.match(/role="alert"/g) ?? [];
  assert.ok(alertMatches.length >= 3, 'Expected role="alert" for missing-route, planner, and briefing track errors');

  assert.match(source, /aria-label="Retry loading saved track details"/);
  assert.match(source, /aria-label="Retry loading saved track details for ride planner"/);
  assert.match(source, /onClick=\{handleRetryTrackLoad\}/);
  assert.match(source, /trackRetryCount/);

  // Ensure RideBriefingPanel and RideExtras remain gated behind trackReady
  assert.match(source, /\{trackReady \? \(\s*<RideBriefingPanel/);
  assert.match(source, /\{trackReady \? \(\s*<RideExtras/);
  assert.match(source, /<p className="panel" role="status">Loading ride tools…<\/p>/);
  assert.match(source, /<p className="panel" role="status">Loading saved track…<\/p>/);
});

test('RouteDetails memoizes assessRouteConfidence above the early !route return', () => {
  const memoIndex = source.indexOf('const memoizedConfidence = useMemo(');
  const earlyReturnIndex = source.indexOf('if (!route) {');
  assert.ok(memoIndex > -1, 'Expected memoizedConfidence useMemo');
  assert.ok(earlyReturnIndex > -1, 'Expected early if (!route) return');
  assert.ok(memoIndex < earlyReturnIndex, 'memoizedConfidence must be declared above early return');

  assert.match(
    source,
    /const memoizedConfidence = useMemo\(\s*\(\) => \(route \? assessRouteConfidence\(route, calculatedRoad\?\.geometry, provenance, distanceUnit\) : null\),\s*\[route, calculatedRoad\?\.geometry, provenance, distanceUnit\],\s*\);/,
  );
  assert.match(source, /const confidenceAssessment = memoizedConfidence!;/);
});
