import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyReviewedBriefingFallbacks,
  computeRm107CoverageSummary,
  loadBundledTerrainData,
} from '../scripts/catalog-reconcile.mjs';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { TECHNICAL_SOURCE_URL } from '../src/lib/technicalFallback.ts';
import type { LatLng } from '../src/types.ts';

async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

const SAMPLE_GEOMETRY: LatLng[] = [
  { lat: 33.4484, lng: -112.074 },
  { lat: 33.4501, lng: -112.071 },
  { lat: 33.452, lng: -112.068 },
];

const STALE_GEOMETRY: LatLng[] = [
  { lat: 33.4484, lng: -112.074 },
  { lat: 33.4501, lng: -112.071 },
  { lat: 33.455, lng: -112.065 },
];

const SAMPLE_TERRAIN = [1000, 1050, 1100, 1120, 1100];

function makeBaseRoute(overrides: Record<string, unknown> = {}) {
  return {
    id: 'route-valid',
    title: 'Sample Canyon Road',
    state: 'AZ',
    surface: 'paved',
    difficulty: 'Moderate',
    distanceKm: 1.0,
    durationMinutes: 5,
    elevationGainFt: 0,
    peakElevationFt: 0,
    elevationProfile: null,
    surfaceBreakdown: null,
    direction: null,
    technicalSections: null,
    importedFromGpx: false,
    hasPreservedTrack: false,
    cacheAligned: true,
    cacheDistanceKm: 1.0,
    cacheDurationMinutes: 5,
    decodedPoints: SAMPLE_GEOMETRY.length,
    decodedGeometry: SAMPLE_GEOMETRY,
    effectiveWaypoints: SAMPLE_GEOMETRY,
    ...overrides,
  };
}

async function makeFallbackFixtures(routeId = 'route-valid') {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  return {
    terrainData: {
      [routeId]: [hash, SAMPLE_TERRAIN] as const,
    },
    technicalData: {
      [routeId]: {
        hash,
        reviewedDistanceKm: 1.0,
        sourceUrl: TECHNICAL_SOURCE_URL,
        sections: [
          {
            id: 's1',
            label: 'Tight bend series',
            description: 'Two tight bends.',
            startKm: 0.2,
            endKm: 0.6,
          },
        ],
      },
    },
  };
}

test('loadBundledTerrainData reads src/data/terrain.json explicitly as a plain object map', () => {
  const data = loadBundledTerrainData();
  assert.ok(data && typeof data === 'object' && !Array.isArray(data));
  assert.ok(Object.keys(data).length > 0);
});

test('applyReviewedBriefingFallbacks applies valid terrain and technical bundles without mutating raw coverage', async () => {
  const route = makeBaseRoute();
  const { terrainData, technicalData } = await makeFallbackFixtures(route.id);

  const rawSummary = computeRm107CoverageSummary([route]);
  const reviewedRoutes = await applyReviewedBriefingFallbacks([route], {
    terrainData,
    technicalData,
  });
  const reviewedSummary = computeRm107CoverageSummary(reviewedRoutes);

  // Raw route and raw summary remain untouched.
  assert.equal(route.elevationProfile, null);
  assert.equal(route.technicalSections, null);
  assert.equal(rawSummary.fields.elevationProfile.presentCount, 0);
  assert.equal(rawSummary.fields.elevationGain.presentCount, 0);
  assert.equal(rawSummary.fields.peakElevation.presentCount, 0);
  assert.equal(rawSummary.fields.technicalSections.presentCount, 0);

  // Reviewed summary gains terrain and technical coverage.
  assert.equal(reviewedSummary.fields.elevationProfile.presentCount, 1);
  assert.equal(reviewedSummary.fields.elevationGain.presentCount, 1);
  assert.equal(reviewedSummary.fields.peakElevation.presentCount, 1);
  assert.equal(reviewedSummary.fields.technicalSections.presentCount, 1);
  assert.equal(reviewedRoutes[0].elevationProfile?.length, SAMPLE_TERRAIN.length);
  assert.equal(reviewedRoutes[0].technicalSections?.[0]?.label, 'Tight bend series');
});

test('applyReviewedBriefingFallbacks fails closed on stale geometry or unaligned cache', async () => {
  const { terrainData, technicalData } = await makeFallbackFixtures('route-valid');
  const staleRoute = makeBaseRoute({ decodedGeometry: STALE_GEOMETRY });
  const unalignedRoute = makeBaseRoute({ cacheAligned: false });
  const badDistanceRoute = makeBaseRoute({ cacheDistanceKm: 0 });

  const reviewed = await applyReviewedBriefingFallbacks(
    [staleRoute, unalignedRoute, badDistanceRoute],
    { terrainData, technicalData },
  );

  for (const r of reviewed) {
    assert.equal(r.elevationProfile, null);
    assert.equal(r.technicalSections, null);
  }
});

test('applyReviewedBriefingFallbacks skips GPX imports, preserved tracks, and never replaces existing data', async () => {
  const { terrainData, technicalData } = await makeFallbackFixtures('route-valid');
  const existingProfile = [
    { distanceKm: 0, elevationFt: 500 },
    { distanceKm: 1.0, elevationFt: 600 },
  ];
  const existingSections = [{ id: 'orig', label: 'Existing section' }];

  const gpxImportRoute = makeBaseRoute({ importedFromGpx: true });
  const preservedBoolRoute = makeBaseRoute({ hasPreservedTrack: true });
  const preservedArrayRoute = makeBaseRoute({ preservedTrack: SAMPLE_GEOMETRY });
  const existingDataRoute = makeBaseRoute({
    elevationProfile: existingProfile,
    technicalSections: existingSections,
  });
  const existingProfileOnlyRoute = makeBaseRoute({
    elevationProfile: existingProfile,
  });

  const reviewed = await applyReviewedBriefingFallbacks(
    [
      gpxImportRoute,
      preservedBoolRoute,
      preservedArrayRoute,
      existingDataRoute,
      existingProfileOnlyRoute,
    ],
    { terrainData, technicalData },
  );

  assert.equal(reviewed[0].elevationProfile, null);
  assert.equal(reviewed[0].technicalSections, null);
  assert.equal(reviewed[1].elevationProfile, null);
  assert.equal(reviewed[1].technicalSections, null);
  assert.equal(reviewed[2].elevationProfile, null);
  assert.equal(reviewed[2].technicalSections, null);
  assert.equal(reviewed[3].elevationProfile, existingProfile);
  assert.equal(reviewed[3].technicalSections, existingSections);
  assert.equal(reviewed[4].elevationProfile, existingProfile);
  assert.equal(reviewed[4].technicalSections?.[0]?.label, 'Tight bend series');
});
