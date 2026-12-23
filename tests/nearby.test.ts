import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HOME_BOARD_LIMIT,
  HOME_NEAREST_LIMIT,
  HOME_RADIUS_KM,
  HOME_RADIUS_MILES,
  buildRouteActivityMap,
  formatActivityLabel,
  resolveEffectiveOrigin,
  selectHomeRoutes,
} from '../src/lib/nearby.ts';
import { lookupLocalPlace } from '../src/lib/geo.ts';
import type { RouteItem } from '../src/types.ts';

const PHOENIX = { lat: 33.4484, lng: -112.074 };
const TUCSON = { lat: 32.2226, lng: -110.9747 }; // > 100 mi from Phoenix (~115 mi)

function makeRoute(id: string, latOffset: number, createdAt: string, updatedAt?: string): RouteItem {
  const start = { lat: PHOENIX.lat + latOffset, lng: PHOENIX.lng };
  const end = { lat: PHOENIX.lat + latOffset + 0.05, lng: PHOENIX.lng + 0.05 };
  return {
    id,
    stageNumber: '01',
    title: `Route ${id}`,
    shortTitle: `Route ${id}`,
    subtitle: '',
    region: '',
    description: '',
    roadNotes: '',
    surface: 'paved',
    difficulty: 'Moderate',
    elevationGainFt: 0,
    peakElevationFt: 0,
    distanceKm: 20,
    durationMinutes: 30,
    waypoints: [start, end],
    startPoint: start,
    endPoint: end,
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: ['scenic'],
    createdBy: 'u1',
    createdAt,
    updatedAt,
    baseUpvotes: 0,
    baseDownvotes: 0,
  };
}

test('resolveEffectiveOrigin obeys manual > GPS (when enabled) > profile coords > ZIP fallback', () => {
  const manual = { label: 'Flagstaff, AZ', coords: { lat: 35.1983, lng: -111.6513 } };
  const gps = { lat: 33.58, lng: -112.23 };
  const profile = { lat: 34.54, lng: -112.4685 };

  // Manual override wins over GPS and profile
  assert.deepEqual(
    resolveEffectiveOrigin({
      manualLocation: manual,
      gpsLocation: gps,
      useCurrentLocation: true,
      profileCoords: profile,
      profileHomeBase: '85383',
      lookupPlace: lookupLocalPlace,
    }),
    { label: manual.label, coords: manual.coords, source: 'manual' },
  );

  // GPS wins when enabled and no manual override
  assert.deepEqual(
    resolveEffectiveOrigin({
      manualLocation: null,
      gpsLocation: gps,
      useCurrentLocation: true,
      profileCoords: profile,
      profileHomeBase: 'Prescott, AZ',
      lookupPlace: lookupLocalPlace,
    }),
    { label: 'Current GPS location', coords: gps, source: 'gps' },
  );

  // Toggle OFF skips GPS and falls back to profile coords
  assert.deepEqual(
    resolveEffectiveOrigin({
      manualLocation: null,
      gpsLocation: gps,
      useCurrentLocation: false,
      profileCoords: profile,
      profileHomeBase: 'Prescott, AZ',
      lookupPlace: lookupLocalPlace,
    }),
    { label: 'Prescott, AZ', coords: profile, source: 'profile' },
  );

  // Profile ZIP fallback works when homeCoords is null
  const zipOrigin = resolveEffectiveOrigin({
    manualLocation: null,
    gpsLocation: null,
    useCurrentLocation: true,
    profileCoords: null,
    profileHomeBase: '85383',
    lookupPlace: lookupLocalPlace,
  });
  assert.equal(zipOrigin?.source, 'profile');
  assert.match(zipOrigin?.label ?? '', /Peoria/);

  // No origin available returns null
  assert.equal(
    resolveEffectiveOrigin({
      manualLocation: null,
      gpsLocation: null,
      useCurrentLocation: true,
      profileCoords: null,
      profileHomeBase: '',
      lookupPlace: lookupLocalPlace,
    }),
    null,
  );
});

test('selectHomeRoutes never dumps distant/global routes when origin is missing or empty', () => {
  const routes = [makeRoute('far', 0, '2025-01-01T00:00:00Z')];
  const noOrigin = selectHomeRoutes(routes, null, {});
  assert.equal(noOrigin.hasOrigin, false);
  assert.equal(noOrigin.inRadiusCount, 0);
  assert.deepEqual(noOrigin.nearest, []);
  assert.deepEqual(noOrigin.board, []);

  // Tucson is > 100mi from Phoenix
  const farOnly = selectHomeRoutes(routes, TUCSON, {});
  assert.equal(farOnly.hasOrigin, true);
  assert.equal(farOnly.inRadiusCount, 0);
  assert.deepEqual(farOnly.nearest, []);
  assert.deepEqual(farOnly.board, []);
});

test('HOME_RADIUS_KM matches v1 100 km (~62 mi) and excludes routes between 100 km and 100 mi', () => {
  assert.equal(HOME_RADIUS_KM, 100);
  assert.equal(HOME_RADIUS_MILES, 62);

  // 0.85 deg lat ~ 94.5 km (inside 100 km)
  const inside = makeRoute('inside', 0.85, '2025-01-01T00:00:00Z');
  // 1.05 deg lat ~ 116.8 km (outside 100 km, even though < 100 miles)
  const outside = makeRoute('outside', 1.05, '2025-12-31T00:00:00Z');

  const selection = selectHomeRoutes([inside, outside], PHOENIX, {});
  assert.equal(selection.inRadiusCount, 1);
  assert.deepEqual(selection.nearest.map((r) => r.id), ['inside']);
  assert.deepEqual(selection.board.map((r) => r.id), ['inside']);
});

test('selectHomeRoutes picks nearest 12 and Route Board 6 across ENTIRE 100 km radius by latest activity', () => {
  // 16 local routes within 100 km (0.05 deg latitude ~ 5.5 km each -> max 83 km)
  const localRoutes: RouteItem[] = Array.from({ length: 16 }, (_, i) =>
    makeRoute(`r${String(i + 1).padStart(2, '0')}`, i * 0.05, '2025-01-01T00:00:00Z'),
  );
  // 1 distant route > 100 km away (2.0 deg lat ~ 222 km > 100 km)
  const distant = makeRoute('distant', 2.0, '2025-12-31T00:00:00Z');
  const allRoutes = [...localRoutes, distant];

  // Make the 13th-16th nearest routes (OUTSIDE the nearest 12!) have the freshest community activity.
  const activityMap = buildRouteActivityMap({
    routes: allRoutes,
    comments: [{ id: 'c1', routeId: 'r16', userId: 'u2', content: 'Fresh note', createdAt: '2025-06-06T12:00:00Z' }],
    completions: [{ id: 'cp1', routeId: 'r15', userId: 'u3', completedAt: '2025-06-05T12:00:00Z' }],
    photos: [{ id: 'p1', routeId: 'r14', url: 'https://example.com/a.jpg', caption: '', uploadedBy: 'u2', createdAt: '2025-06-04T12:00:00Z' }],
    ratings: [{ routeId: 'r13', userId: 'u2', value: 1, createdAt: '2025-06-03T12:00:00Z' }],
    bookmarkTimestamps: { r01: '2025-06-02T12:00:00Z' },
    serverActivity: {
      r02: { lastActivityAt: '2025-06-01T12:00:00Z', kind: 'updated' },
      distant: { lastActivityAt: '2026-01-01T00:00:00Z', kind: 'comment' },
    },
  });

  const selection = selectHomeRoutes(allRoutes, PHOENIX, activityMap, { radiusKm: HOME_RADIUS_KM });
  assert.equal(selection.inRadiusCount, 16);
  assert.equal(selection.nearest.length, HOME_NEAREST_LIMIT);
  assert.equal(selection.nearest[0].id, 'r01');
  assert.equal(selection.nearest[11].id, 'r12');

  // Route Board pulls from entire 100mi radius, NOT just nearest 12, and excludes distant routes.
  assert.equal(selection.board.length, HOME_BOARD_LIMIT);
  assert.deepEqual(
    selection.board.map((r) => r.id),
    ['r16', 'r15', 'r14', 'r13', 'r01', 'r02'],
  );

  assert.match(formatActivityLabel(activityMap.r16) ?? '', /^Note · /);
  assert.match(formatActivityLabel(activityMap.r15) ?? '', /^Ridden · /);
  assert.match(formatActivityLabel(activityMap.r14) ?? '', /^Photo · /);
  assert.match(formatActivityLabel(activityMap.r13) ?? '', /^Voted · /);
  assert.match(formatActivityLabel(activityMap.r01) ?? '', /^Saved · /);
});
