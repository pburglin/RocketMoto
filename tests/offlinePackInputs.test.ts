import test from 'node:test';
import assert from 'node:assert/strict';
import {
  filterPublicConditionsForOfflinePack,
  resolveOfflineConditionsStatus,
  resolveOfflineTrackSource,
} from '../src/lib/offlinePackInputs.ts';
import { buildOfflineRoutePackage } from '../src/lib/offlinePacks.ts';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import type { RouteCondition } from '../src/lib/routeConditions.ts';
import type { LatLng, RouteItem } from '../src/types.ts';

const START: LatLng = { lat: 34.0, lng: -112.8 };
const END: LatLng = { lat: 34.2, lng: -112.8 };

const TRAIL_ROUTE: RouteItem = {
  id: 'fr-300-test',
  stageNumber: '09',
  title: 'FR 300 Rim Trail',
  shortTitle: 'FR 300',
  subtitle: 'Forest road',
  region: 'Coconino',
  description: 'High country dirt road.',
  roadNotes: 'Check forest service alerts.',
  surface: 'gravel',
  difficulty: 'Backcountry',
  elevationGainFt: 1800,
  peakElevationFt: 7600,
  distanceKm: 28,
  durationMinutes: 65,
  waypoints: [START, END],
  startPoint: START,
  endPoint: END,
  heroImage: '/fr300.webp',
  heroObjectPosition: '50% 50%',
  tags: ['dirt', 'scenic'],
  createdBy: 'author-1',
  createdAt: '2026-01-01T00:00:00Z',
  baseUpvotes: 5,
  baseDownvotes: 0,
  trailVerified: true,
};

function makeCondition(overrides: Partial<RouteCondition>): RouteCondition {
  return {
    id: 'cond-base',
    routeId: TRAIL_ROUTE.id,
    lat: 34.05,
    lng: -112.8,
    sourceType: 'community_observation',
    category: 'obstacle',
    severity: 'caution',
    summary: 'Loose rock near bend',
    details: 'Passable with care.',
    sourceRef: null,
    sourceUrl: null,
    photoUrls: [],
    reportedAt: '2026-12-24T10:00:00Z',
    expiresAt: '2026-12-31T10:00:00Z',
    status: 'active',
    supersedesId: null,
    moderationNote: null,
    createdBy: 'rider-99',
    createdAt: '2026-12-24T10:00:00Z',
    updatedAt: '2026-12-24T10:00:00Z',
    ...overrides,
  };
}

test('RM-101/301: preserved imported GPX takes priority over calculated road bypass and stays exact', () => {
  const importedGpx: LatLng[] = [
    START,
    { lat: 34.05, lng: -112.78 }, // off-road trail line
    { lat: 34.12, lng: -112.77 },
    END,
  ];
  const calculatedBypass: LatLng[] = [
    START,
    { lat: 34.05, lng: -112.85 }, // highway bypass
    { lat: 34.12, lng: -112.85 },
    END,
  ];

  const resolved = resolveOfflineTrackSource({
    route: TRAIL_ROUTE,
    provenance: { preservedTrack: importedGpx },
    calculatedRoad: { geometry: calculatedBypass },
  });

  assert.equal(resolved.source, 'preserved_gpx');
  assert.equal(resolved.isPreservedGpx, true);
  assert.equal(resolved.isFallback, false);
  assert.deepEqual(resolved.trackPoints, importedGpx);

  const pack = buildOfflineRoutePackage({
    route: TRAIL_ROUTE,
    trackPoints: resolved.trackPoints,
    trackSource: resolved.source,
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(pack.trackSource, 'preserved_gpx');
  assert.equal(pack.pathStatus, 'approximate_corridor');
  assert.match(pack.gpxXml, /Imported GPX — unverified path/);
  assert.equal(pack.gpxXml.includes('Estimated trail corridor'), false);
  assert.ok(pack.gpxXml.includes('-112.780000'));
  assert.equal(pack.gpxXml.includes('-112.850000'), false);
});

test('RM-101/301: unverified imported GPX is preserved exactly without claiming verified_track', () => {
  const importedGpx: LatLng[] = [
    START,
    { lat: 34.07, lng: -112.76 },
    END,
  ];
  const unverifiedTrail: RouteItem = { ...TRAIL_ROUTE, trailVerified: false };
  const resolved = resolveOfflineTrackSource({
    route: unverifiedTrail,
    provenance: { preservedTrack: importedGpx },
  });
  const pack = buildOfflineRoutePackage({
    route: unverifiedTrail,
    trackPoints: resolved.trackPoints,
    trackSource: resolved.source,
    downloadedAt: '2026-12-24T16:00:00Z',
  });

  assert.equal(pack.trackSource, 'preserved_gpx');
  assert.equal(pack.pathStatus, 'approximate_corridor');
  assert.equal(pack.gpxXml.includes('Estimated trail corridor'), false);
  assert.match(pack.gpxXml, /Imported GPX — unverified path/);
  assert.deepEqual(pack.trackPoints, importedGpx);
  assert.ok(pack.gpxXml.includes('-112.760000'));
});

test('RM-101/301: stale roadCache (mismatched waypoints) is ignored and falls back as unverified', () => {
  const oldWaypoints: LatLng[] = [START, { lat: 34.15, lng: -112.8 }];
  const staleRoute: RouteItem = {
    ...TRAIL_ROUTE,
    waypoints: [START, END],
    roadCache: {
      waypoints: oldWaypoints,
      polyline: encodePolyline5([START, { lat: 34.08, lng: -112.79 }, { lat: 34.15, lng: -112.8 }]),
      distanceKm: 18,
      durationMinutes: 40,
      cachedAt: '2026-11-01T00:00:00Z',
    },
  };

  const resolved = resolveOfflineTrackSource({ route: staleRoute });
  assert.equal(resolved.source, 'waypoints_fallback');
  assert.equal(resolved.isFallback, true);

  const pack = buildOfflineRoutePackage({
    route: staleRoute,
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(pack.trackSource, 'waypoints_fallback');
  assert.equal(pack.pathStatus, 'approximate_corridor');
  assert.ok(pack.gpxXml.includes('Estimated trail corridor'));
  assert.equal(pack.gpxXml.includes('-112.790000'), false);
});

test('RM-101/301: validated saved road geometry is used when preserved GPX is absent', () => {
  const savedRoad: LatLng[] = [
    START,
    { lat: 34.06, lng: -112.81 },
    { lat: 34.14, lng: -112.79 },
    END,
  ];
  const resolved = resolveOfflineTrackSource({
    route: TRAIL_ROUTE,
    calculatedRoad: { geometry: savedRoad },
  });
  assert.equal(resolved.source, 'saved_road');
  assert.equal(resolved.isValidatedSavedRoad, true);

  const pack = buildOfflineRoutePackage({
    route: { ...TRAIL_ROUTE, verifiedAt: '2026-12-20T00:00:00Z' },
    trackPoints: resolved.trackPoints,
    trackSource: resolved.source,
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(pack.pathStatus, 'verified_track');
  assert.equal(pack.gpxXml.includes('Estimated trail corridor'), false);
});

test('RM-108/301: filterPublicConditionsForOfflinePack keeps only approved active dated public reports', () => {
  const nowMs = Date.parse('2026-12-24T16:00:00Z');
  const conditions: RouteCondition[] = [
    makeCondition({
      id: 'official-active',
      sourceType: 'official_restriction',
      severity: 'closure',
      summary: 'USFS seasonal gate closure',
      details: 'Closed through March.',
      moderationNote: 'PRIVATE_MOD_NOTE_1',
      createdBy: 'admin-secret-id',
    }),
    makeCondition({
      id: 'community-active',
      sourceType: 'community_observation',
      summary: 'Downed pine branch',
      details: 'Half lane blocked.',
      moderationNote: 'PRIVATE_MOD_NOTE_2',
      createdBy: 'user-secret-id',
    }),
    makeCondition({
      id: 'pending-private',
      status: 'pending_review',
      summary: 'Unreviewed report',
      moderationNote: 'PENDING_SECRET',
    }),
    makeCondition({
      id: 'rejected-private',
      status: 'rejected',
      summary: 'Rejected spam report',
      moderationNote: 'REJECTED_SECRET',
    }),
    makeCondition({
      id: 'expired-old',
      summary: 'Old washout',
      reportedAt: '2026-11-01T00:00:00Z',
      expiresAt: '2026-11-15T00:00:00Z',
    }),
    makeCondition({
      id: 'resolved-old',
      status: 'resolved',
      summary: 'Cleared tree',
    }),
    makeCondition({
      id: 'superseded-orig',
      reportedAt: '2026-12-24T09:00:00Z',
      summary: 'Initial closure report',
    }),
    makeCondition({
      id: 'superseding-correction',
      supersedesId: 'superseded-orig',
      summary: 'Reopened east lane',
      details: 'Single lane open.',
    }),
  ];

  const filtered = filterPublicConditionsForOfflinePack(conditions, nowMs);
  const ids = filtered.map((c) => c.id);

  assert.deepEqual(ids, ['official-active', 'community-active', 'superseding-correction']);
  assert.equal(filtered[0].source, 'official');
  assert.equal(filtered[1].source, 'community');

  const serialized = JSON.stringify(filtered);
  assert.equal(serialized.includes('PRIVATE_MOD_NOTE'), false);
  assert.equal(serialized.includes('PENDING_SECRET'), false);
  assert.equal(serialized.includes('REJECTED_SECRET'), false);
  assert.equal(serialized.includes('admin-secret-id'), false);
  assert.equal(serialized.includes('user-secret-id'), false);
});

test('RM-108/301: resolveOfflineConditionsStatus labels unavailable, loading, not_provided and loaded honestly', () => {
  assert.equal(resolveOfflineConditionsStatus({ supported: false }).status, 'unavailable');
  assert.equal(resolveOfflineConditionsStatus({ supported: true, error: 'boom' }).status, 'unavailable');
  assert.equal(resolveOfflineConditionsStatus({ supported: true, loading: true }).status, 'loading');
  assert.equal(resolveOfflineConditionsStatus({ supported: true }).status, 'not_provided');
  assert.equal(resolveOfflineConditionsStatus({ supported: true, conditions: [] }).status, 'loaded');
});

test('RM-101/301: a bad interior point invalidates the entire track at each input', () => {
  const broken = [START, { lat: 91, lng: -112.77 }, END];
  const route = {
    ...TRAIL_ROUTE,
    roadCache: {
      waypoints: TRAIL_ROUTE.waypoints,
      polyline: encodePolyline5(broken),
      distanceKm: 22,
      durationMinutes: 35,
      cachedAt: '2026-12-24T16:00:00Z',
    },
  };
  const resolved = resolveOfflineTrackSource({
    route,
    provenance: { preservedTrack: broken },
    calculatedRoad: { geometry: broken },
    cachedGeometry: broken,
  });
  assert.equal(resolved.source, 'waypoints_fallback');
  for (const trackSource of ['saved_road', 'preserved_gpx'] as const) {
    const pack = buildOfflineRoutePackage({ route, trackPoints: broken, trackSource });
    assert.equal(pack.trackSource, 'waypoints_fallback');
    assert.equal(pack.pathStatus, 'approximate_corridor');
  }
});

test('RM-101/301: dense arrays without road provenance cannot verify a trail', () => {
  const trackPoints = [START, { lat: 34.07, lng: -112.76 }, END];
  for (const trackSource of [undefined, 'waypoints_fallback'] as const) {
    const pack = buildOfflineRoutePackage({ route: TRAIL_ROUTE, trackPoints, trackSource });
    assert.equal(pack.trackSource, 'waypoints_fallback');
    assert.equal(pack.pathStatus, 'approximate_corridor');
    assert.deepEqual(pack.trackPoints, TRAIL_ROUTE.waypoints);
  }
});

test('RM-003/301: retain a saved bypass only for comparison, including the original offset endpoints', () => {
  const waypoints = [START, { lat: 34.1, lng: -112.7 }, END];
  const track = [{ lat: 34.003, lng: START.lng }, { lat: 34.1, lng: -112.81 }, END];
  const route = {
    ...TRAIL_ROUTE,
    waypoints,
    roadCache: { waypoints, polyline: encodePolyline5(track), distanceKm: 25, durationMinutes: 40 },
  };
  for (const input of [{}, { cachedGeometry: track }, { calculatedRoad: { geometry: track } }]) {
    const resolved = resolveOfflineTrackSource({ route, ...input });
    assert.equal(resolved.isValidatedSavedRoad, false);
    assert.equal(resolved.isFallback, false);
    assert.deepEqual(resolved.trackPoints, track);
    assert.match(resolved.trackWarning!, /Waypoint mismatch/);
    const pack = buildOfflineRoutePackage({ route, trackSource: resolved.source, trackPoints: resolved.trackPoints });
    assert.equal(pack.pathStatus, 'approximate_corridor');
    assert.equal(pack.trackWarning, resolved.trackWarning);
    assert.ok(pack.gpxXml.includes(resolved.trackWarning!));
    assert.match(pack.gpxXml, /<trkpt lat="34.003000"/);
    assert.deepEqual(pack.trackPoints, track);
  }
  const original = resolveOfflineTrackSource({ route, provenance: { preservedTrack: waypoints } });
  assert.equal(original.source, 'preserved_gpx');
  assert.equal(original.trackWarning, undefined);
  assert.deepEqual(original.trackPoints, waypoints);
});

test('RM-003/301: a missed interior waypoint alone blocks verification without dropping the road', () => {
  const waypoints = [START, { lat: 34.1, lng: -112.7 }, END];
  const road = [START, { lat: 34.1, lng: -112.81 }, END];
  const pack = buildOfflineRoutePackage({
    route: { ...TRAIL_ROUTE, waypoints, roadCache: { waypoints, polyline: encodePolyline5(road), distanceKm: 25, durationMinutes: 40 } },
  });
  assert.equal(pack.pathStatus, 'approximate_corridor');
  assert.match(pack.gpxXml, /Waypoint mismatch/);
  assert.deepEqual(pack.trackPoints, road);
});
