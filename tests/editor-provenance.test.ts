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
  assert.equal(result.details.verifiedAt, '2026-10-01T12:00:00.000Z');
  assert.equal(result.details.verificationNote, 'Checked against official park map.');
  assert.deepEqual(result.details.sources, [ELEV_URL, SURF_URL, TECH_URL]);
  assert.equal(result.details.elevationSource, 'USGS 3DEP 10m DEM');
  assert.equal(result.details.elevationSourceUrl, ELEV_URL);
  assert.equal(result.details.surfaceSourceUrl, SURF_URL);
  assert.equal(result.details.technicalSourceUrl, TECH_URL);
  assert.equal(result.details.direction, 'one_way');
});

test('editing elevation, surface, or technical content drops only the affected attribution', () => {
  const elevEdited = buildEditorProvenancePayload(
    makeEditorInput({ elevationGainFt: 950 }),
  );
  assert.equal(elevEdited.trailVerified, true);
  assert.equal(elevEdited.details.elevationSource, undefined);
  assert.equal(elevEdited.details.elevationSourceUrl, undefined);
  assert.equal(elevEdited.details.surfaceSourceUrl, SURF_URL);
  assert.equal(elevEdited.details.technicalSourceUrl, TECH_URL);

  const surfaceEdited = buildEditorProvenancePayload(
    makeEditorInput({ surfaceBreakdown: { paved: 60, gravel: 40 } }),
  );
  assert.equal(surfaceEdited.trailVerified, true);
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
});

test('path edits and manual recalculation drop verification and field attributions while keeping sanitized sources', () => {
  for (const overrides of [
    { pathUnchanged: false },
    { manualRecalc: true },
  ]) {
    const result = buildEditorProvenancePayload(makeEditorInput(overrides));
    assert.equal(result.trailVerified, false);
    assert.equal(result.details.verifiedAt, undefined);
    assert.equal(result.details.verificationNote, undefined);
    assert.equal(result.details.elevationSource, undefined);
    assert.equal(result.details.elevationSourceUrl, undefined);
    assert.equal(result.details.surfaceSourceUrl, undefined);
    assert.equal(result.details.technicalSourceUrl, undefined);
    assert.deepEqual(result.details.sources, [ELEV_URL, SURF_URL, TECH_URL]);
  }
});

test('GPX replacement never preserves trailVerified or attributions even with identical waypoints', () => {
  const replaced = buildEditorProvenancePayload(
    makeEditorInput({
      pathUnchanged: true,
      gpxReplaced: true,
      elevationProfile: null,
      elevationGainFt: 0,
      peakElevationFt: 0,
    }),
  );
  assert.equal(replaced.trailVerified, false);
  assert.equal(replaced.details.verifiedAt, undefined);
  assert.equal(replaced.details.verificationNote, undefined);
  assert.equal(replaced.details.elevationProfile, undefined);
  assert.equal(replaced.details.elevationSource, undefined);
  assert.equal(replaced.details.elevationSourceUrl, undefined);
  assert.equal(replaced.details.surfaceSourceUrl, undefined);
  assert.equal(replaced.details.technicalSourceUrl, undefined);
});

test('create mode and legacy routes with missing provenance stay clean and compatible', () => {
  const created = buildEditorProvenancePayload(
    makeEditorInput({
      mode: 'create',
      existing: undefined,
    }),
  );
  assert.equal(created.trailVerified, false);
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
  assert.match(editorSrc, /buildEditorProvenancePayload\(/);
  assert.match(editorSrc, /!gpxReplaced/);
});
