import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildEditorProvenancePayload,
  extractRouteProvenance,
  type EditorProvenanceInput,
  type RouteProvenanceMeta,
} from '../src/lib/routeConfidence.ts';

const ELEV_URL = 'https://data.example.org/terrain/rim-rock';
const SURF_URL = 'https://dot.example.gov/surfaces/rim-rock';
const TECH_URL = 'https://nps.example.gov/places/rim-rock';

const SAMPLE_PROFILE = [
  { distanceKm: 0, elevationFt: 4500 },
  { distanceKm: 5, elevationFt: 5200 },
  { distanceKm: 10, elevationFt: 4900 },
];

const SAMPLE_SURFACE = { paved: 80, gravel: 20 };

const SAMPLE_TECH = [
  {
    id: 'sec-1',
    label: 'North tunnel',
    milepost: 'MP 14.2',
    description: 'Unlit curved tunnel carved into sandstone.',
    difficulty: 'Moderate' as const,
  },
];

function makeLoadedMeta(overrides: Partial<RouteProvenanceMeta> = {}): RouteProvenanceMeta {
  return extractRouteProvenance({
    sources: [
      ELEV_URL,
      'http://insecure.example.org/skip',
      'https://user:pass@secret.example.org/skip',
      ELEV_URL,
      SURF_URL,
      TECH_URL,
    ],
    verifiedAt: '2026-10-01T12:00:00Z',
    verificationNote: 'Checked against official park map.',
    provenanceSource: 'NPS map',
    provenanceUrl: TECH_URL,
    importedFromGpx: true,
    importedAt: '2026-09-20T08:00:00Z',
    originalFilename: 'rim-rock.gpx',
    preservedTrack: [
      { lat: 39.0, lng: -108.6 },
      { lat: 39.05, lng: -108.65 },
    ],
    elevationProfile: SAMPLE_PROFILE,
    elevationSource: 'USGS 3DEP 10m DEM',
    elevationSourceUrl: ELEV_URL,
    surfaceBreakdown: SAMPLE_SURFACE,
    surfaceSourceUrl: SURF_URL,
    direction: 'one_way',
    technicalSections: SAMPLE_TECH,
    technicalSourceUrl: TECH_URL,
    ...overrides,
  });
}

function makeEditorInput(overrides: Partial<EditorProvenanceInput> = {}): EditorProvenanceInput {
  const loadedProvenance = overrides.loadedProvenance ?? makeLoadedMeta();
  return {
    mode: 'edit',
    existing: {
      elevationGainFt: 700,
      peakElevationFt: 5200,
      trailVerified: true,
    },
    loadedProvenance,
    pathUnchanged: true,
    manualRecalc: false,
    gpxReplaced: false,
    elevationGainFt: 700,
    peakElevationFt: 5200,
    elevationProfile: SAMPLE_PROFILE.map((p) => ({ ...p })),
    surfaceBreakdown: { ...SAMPLE_SURFACE },
    direction: 'one_way',
    technicalSections: SAMPLE_TECH.map((s) => ({ ...s })),
    provenanceSource: 'NPS map',
    provenanceUrl: TECH_URL,
    importedFromGpx: true,
    importedAt: '2026-09-20T08:00:00.000Z',
    originalFilename: 'rim-rock.gpx',
    preservedTrack: [
      { lat: 39.0, lng: -108.6 },
      { lat: 39.05, lng: -108.65 },
    ],
    ...overrides,
  };
}

test('extractRouteProvenance sanitizes and deduplicates listed HTTPS sources', () => {
  const meta = makeLoadedMeta();
  assert.deepEqual(meta.sources, [ELEV_URL, SURF_URL, TECH_URL]);
  assert.equal(meta.elevationSource, 'USGS 3DEP 10m DEM');
  assert.equal(meta.elevationSourceUrl, ELEV_URL);
  assert.equal(meta.surfaceSourceUrl, SURF_URL);
  assert.equal(meta.technicalSourceUrl, TECH_URL);

  const unlisted = extractRouteProvenance({
    sources: ['http://insecure.example.org/a', 'https://user:pass@example.org/b'],
    elevationSource: 'DEM',
    elevationSourceUrl: 'https://unlisted.example.org/dem',
    surfaceBreakdown: SAMPLE_SURFACE,
    surfaceSourceUrl: 'http://insecure.example.org/a',
    technicalSections: SAMPLE_TECH,
    technicalSourceUrl: 'https://user:pass@example.org/b',
  });
  assert.equal(unlisted.sources, null);
  assert.equal(unlisted.elevationSourceUrl, null);
  assert.equal(unlisted.surfaceSourceUrl, null);
  assert.equal(unlisted.technicalSourceUrl, null);
});

test('buildEditorProvenancePayload preserves attributions when path and respective content are unchanged', () => {
  const result = buildEditorProvenancePayload(makeEditorInput());
  assert.equal(result.trailVerified, true);
  assert.equal(result.elevationGainFt, 700);
  assert.equal(result.peakElevationFt, 5200);
  assert.deepEqual(result.discardedInherited, []);
  assert.equal(result.details.verifiedAt, '2026-10-01T12:00:00.000Z');
  assert.equal(result.details.verificationNote, 'Checked against official park map.');
  assert.deepEqual(result.details.sources, [ELEV_URL, SURF_URL, TECH_URL]);
  assert.deepEqual(result.details.elevationProfile, SAMPLE_PROFILE);
  assert.equal(result.details.elevationSource, 'USGS 3DEP 10m DEM');
  assert.equal(result.details.elevationSourceUrl, ELEV_URL);
  assert.deepEqual(result.details.surfaceBreakdown, SAMPLE_SURFACE);
  assert.equal(result.details.surfaceSourceUrl, SURF_URL);
  assert.deepEqual(result.details.technicalSections, SAMPLE_TECH);
  assert.equal(result.details.technicalSourceUrl, TECH_URL);
  assert.equal(result.details.direction, 'one_way');
});

test('editing elevation, surface, or technical content drops only the affected attribution', () => {
  const elevEdited = buildEditorProvenancePayload(
    makeEditorInput({ elevationGainFt: 950 }),
  );
  assert.equal(elevEdited.trailVerified, true);
  assert.equal(elevEdited.elevationGainFt, 950);
  assert.equal(elevEdited.peakElevationFt, 5200);
  assert.deepEqual(elevEdited.discardedInherited, []);
  assert.equal(elevEdited.details.elevationSource, undefined);
  assert.equal(elevEdited.details.elevationSourceUrl, undefined);
  assert.equal(elevEdited.details.surfaceSourceUrl, SURF_URL);
  assert.equal(elevEdited.details.technicalSourceUrl, TECH_URL);

  const surfaceEdited = buildEditorProvenancePayload(
    makeEditorInput({ surfaceBreakdown: { paved: 60, gravel: 40 } }),
  );
  assert.equal(surfaceEdited.trailVerified, true);
  assert.deepEqual(surfaceEdited.discardedInherited, []);
  assert.equal(surfaceEdited.details.surfaceSourceUrl, undefined);
  assert.equal(surfaceEdited.details.elevationSource, 'USGS 3DEP 10m DEM');
  assert.equal(surfaceEdited.details.elevationSourceUrl, ELEV_URL);
  assert.equal(surfaceEdited.details.technicalSourceUrl, TECH_URL);

  const techEdited = buildEditorProvenancePayload(
    makeEditorInput({
      technicalSections: [{ ...SAMPLE_TECH[0], description: 'Updated caution text.' }],
    }),
  );
  assert.equal(techEdited.trailVerified, true);
  assert.deepEqual(techEdited.discardedInherited, []);
  assert.equal(techEdited.details.technicalSourceUrl, undefined);
  assert.equal(techEdited.details.elevationSource, 'USGS 3DEP 10m DEM');
  assert.equal(techEdited.details.elevationSourceUrl, ELEV_URL);
  assert.equal(techEdited.details.surfaceSourceUrl, SURF_URL);
});

test('explicit zero surface percentages match omitted zeros without dropping surface attribution', () => {
  const loaded = makeLoadedMeta({
    surfaceBreakdown: { paved: 100, dirt: 0 },
  });
  const result = buildEditorProvenancePayload(
    makeEditorInput({
      loadedProvenance: loaded,
      surfaceBreakdown: { paved: 100 },
    }),
  );
  assert.equal(result.details.surfaceSourceUrl, SURF_URL);
  assert.deepEqual(result.discardedInherited, []);
});

test('path edits and manual recalculation drop verification, field attributions, and stale unchanged values while preserving sources, track, and direction', () => {
  for (const overrides of [
    { pathUnchanged: false },
    { manualRecalc: true },
  ]) {
    const result = buildEditorProvenancePayload(makeEditorInput(overrides));
    assert.equal(result.trailVerified, false);
    assert.equal(result.elevationGainFt, 0);
    assert.equal(result.peakElevationFt, 0);
    assert.deepEqual(result.discardedInherited, [
      'elevationProfile',
      'elevationGainFt',
      'peakElevationFt',
      'surfaceBreakdown',
      'technicalSections',
    ]);
    assert.equal(result.details.verifiedAt, undefined);
    assert.equal(result.details.verificationNote, undefined);
    assert.equal(result.details.elevationProfile, undefined);
    assert.equal(result.details.elevationSource, undefined);
    assert.equal(result.details.elevationSourceUrl, undefined);
    assert.equal(result.details.surfaceBreakdown, undefined);
    assert.equal(result.details.surfaceSourceUrl, undefined);
    assert.equal(result.details.technicalSections, undefined);
    assert.equal(result.details.technicalSourceUrl, undefined);
    assert.deepEqual(result.details.sources, [ELEV_URL, SURF_URL, TECH_URL]);
    assert.equal(result.details.direction, 'one_way');
    assert.deepEqual(result.details.preservedTrack, [
      { lat: 39.0, lng: -108.6 },
      { lat: 39.05, lng: -108.65 },
    ]);
  }
});

test('path edits, manual recalculation, and GPX replacement preserve explicit new values while discarding unchanged inherited values', () => {
  const updatedProfile = [
    { distanceKm: 0, elevationFt: 4600 },
    { distanceKm: 8, elevationFt: 5400 },
  ];
  const updatedSurface = { paved: 65, gravel: 35 };
  const updatedTech = [{ ...SAMPLE_TECH[0], description: 'Re-surveyed tunnel note.' }];

  const result = buildEditorProvenancePayload(
    makeEditorInput({
      pathUnchanged: false,
      elevationGainFt: 950,
      peakElevationFt: 5200, // unchanged -> zeroed
      elevationProfile: updatedProfile,
      surfaceBreakdown: updatedSurface,
      technicalSections: updatedTech,
    }),
  );
  assert.equal(result.trailVerified, false);
  assert.equal(result.elevationGainFt, 950);
  assert.equal(result.peakElevationFt, 0);
  assert.deepEqual(result.discardedInherited, ['peakElevationFt']);
  assert.deepEqual(result.details.elevationProfile, updatedProfile);
  assert.equal(result.details.elevationSource, undefined);
  assert.equal(result.details.elevationSourceUrl, undefined);
  assert.deepEqual(result.details.surfaceBreakdown, updatedSurface);
  assert.equal(result.details.surfaceSourceUrl, undefined);
  assert.deepEqual(result.details.technicalSections, updatedTech);
  assert.equal(result.details.technicalSourceUrl, undefined);
  assert.equal(result.details.direction, 'one_way');
});

test('GPX replacement without fresh elevation omits stale unchanged values and never preserves verification or attributions', () => {
  const replaced = buildEditorProvenancePayload(
    makeEditorInput({
      pathUnchanged: true,
      gpxReplaced: true,
      gpxHasElevation: false,
    }),
  );
  assert.equal(replaced.trailVerified, false);
  assert.equal(replaced.elevationGainFt, 0);
  assert.equal(replaced.peakElevationFt, 0);
  assert.deepEqual(replaced.discardedInherited, [
    'elevationProfile',
    'elevationGainFt',
    'peakElevationFt',
    'surfaceBreakdown',
    'technicalSections',
  ]);
  assert.equal(replaced.details.verifiedAt, undefined);
  assert.equal(replaced.details.verificationNote, undefined);
  assert.equal(replaced.details.elevationProfile, undefined);
  assert.equal(replaced.details.elevationSource, undefined);
  assert.equal(replaced.details.elevationSourceUrl, undefined);
  assert.equal(replaced.details.surfaceBreakdown, undefined);
  assert.equal(replaced.details.surfaceSourceUrl, undefined);
  assert.equal(replaced.details.technicalSections, undefined);
  assert.equal(replaced.details.technicalSourceUrl, undefined);
  assert.equal(replaced.details.direction, 'one_way');
  assert.deepEqual(replaced.details.preservedTrack, [
    { lat: 39.0, lng: -108.6 },
    { lat: 39.05, lng: -108.65 },
  ]);
});

test('GPX replacement preserves fresh GPX elevations even when matching old values while still discarding stale surface and technical details', () => {
  const replacedWithElevation = buildEditorProvenancePayload(
    makeEditorInput({
      pathUnchanged: true,
      gpxReplaced: true,
      gpxHasElevation: true,
    }),
  );
  assert.equal(replacedWithElevation.trailVerified, false);
  assert.equal(replacedWithElevation.elevationGainFt, 700);
  assert.equal(replacedWithElevation.peakElevationFt, 5200);
  assert.deepEqual(replacedWithElevation.details.elevationProfile, SAMPLE_PROFILE);
  assert.equal(replacedWithElevation.details.elevationSource, undefined);
  assert.equal(replacedWithElevation.details.elevationSourceUrl, undefined);
  assert.equal(replacedWithElevation.details.surfaceBreakdown, undefined);
  assert.equal(replacedWithElevation.details.surfaceSourceUrl, undefined);
  assert.equal(replacedWithElevation.details.technicalSections, undefined);
  assert.equal(replacedWithElevation.details.technicalSourceUrl, undefined);
  assert.deepEqual(replacedWithElevation.discardedInherited, [
    'surfaceBreakdown',
    'technicalSections',
  ]);
  assert.equal(replacedWithElevation.details.direction, 'one_way');
  assert.deepEqual(replacedWithElevation.details.preservedTrack, [
    { lat: 39.0, lng: -108.6 },
    { lat: 39.05, lng: -108.65 },
  ]);
});

test('create mode and legacy routes with missing provenance stay clean and compatible', () => {
  const created = buildEditorProvenancePayload(
    makeEditorInput({
      mode: 'create',
      existing: undefined,
    }),
  );
  assert.equal(created.trailVerified, false);
  assert.equal(created.elevationGainFt, 700);
  assert.equal(created.peakElevationFt, 5200);
  assert.deepEqual(created.discardedInherited, []);
  assert.deepEqual(created.details.elevationProfile, SAMPLE_PROFILE);
  assert.deepEqual(created.details.surfaceBreakdown, SAMPLE_SURFACE);
  assert.deepEqual(created.details.technicalSections, SAMPLE_TECH);
  assert.equal(created.details.sources, undefined);
  assert.equal(created.details.verifiedAt, undefined);
  assert.equal(created.details.elevationSource, undefined);
  assert.equal(created.details.elevationSourceUrl, undefined);
  assert.equal(created.details.surfaceSourceUrl, undefined);
  assert.equal(created.details.technicalSourceUrl, undefined);

  const legacy = buildEditorProvenancePayload(
    makeEditorInput({
      loadedProvenance: extractRouteProvenance({}),
      existing: { elevationGainFt: 1200, peakElevationFt: 6100, trailVerified: false },
      elevationGainFt: 1200,
      peakElevationFt: 6100,
      elevationProfile: null,
      surfaceBreakdown: null,
      direction: '',
      technicalSections: [],
      provenanceSource: '',
      provenanceUrl: null,
      importedFromGpx: false,
      importedAt: null,
      originalFilename: null,
      preservedTrack: null,
    }),
  );
  assert.equal(legacy.trailVerified, false);
  assert.equal(legacy.elevationGainFt, 1200);
  assert.equal(legacy.peakElevationFt, 6100);
  assert.deepEqual(legacy.discardedInherited, []);
  assert.deepEqual(legacy.details, {});
});

test('routeExtrasLoader strict option and RouteEditor provenance gating are wired', () => {
  const loaderSrc = readFileSync(new URL('../src/lib/routeExtrasLoader.ts', import.meta.url), 'utf8');
  assert.match(loaderSrc, /throwOnError\?:\s*boolean/);
  assert.match(loaderSrc, /if\s*\(\s*!data\s*\)\s*\{\s*return extractRouteProvenance\(options\.localFallback\);/);

  const editorSrc = readFileSync(new URL('../src/pages/RouteEditor.tsx', import.meta.url), 'utf8');
  assert.match(editorSrc, /const provenanceAbortRef = useRef<AbortController \| null>\(null\);/);
  assert.match(editorSrc, /throwOnError:\s*true/);
  assert.match(editorSrc, /if\s*\(mode === 'edit' && existing && !provenanceReady\)/);
  assert.match(editorSrc, /if\s*\(mode === 'edit' && !provenanceReady\)/);
  assert.match(editorSrc, /setElevationProfile\(null\);/);
  assert.match(editorSrc, /setGpxHasElevation\(parsed\.hasElevationData\);/);
  assert.match(editorSrc, /elevationGainFt:\s*provenancePayload\.elevationGainFt/);
  assert.match(editorSrc, /peakElevationFt:\s*provenancePayload\.peakElevationFt/);
  assert.match(editorSrc, /Saving will discard inherited/);
  assert.match(editorSrc, /buildEditorProvenancePayload\(/);
  assert.match(editorSrc, /!gpxReplaced/);
});
