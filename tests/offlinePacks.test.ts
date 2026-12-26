import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { runInNewContext } from 'node:vm';
import {
  buildOfflineRoutePackage,
  clearAllOfflinePacks,
  deleteOfflinePack,
  evaluateRideProgress,
  flagReversedOneWayPack,
  getOfflinePack,
  getOfflineStorageSummary,
  listOfflinePacks,
  saveOfflinePack,
} from '../src/lib/offlinePacks.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import { ONE_WAY_ROUTE_WARNING } from '../src/lib/trailFidelity.ts';
import type { StorageLike } from '../src/lib/ridePlanner.ts';
import type { RouteItem } from '../src/types.ts';

function makeMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

const SAMPLE_ROUTE: RouteItem = {
  id: 'yarnell-hill',
  stageNumber: '01',
  title: 'Yarnell Hill (AZ-89)',
  shortTitle: 'Yarnell Hill',
  subtitle: 'Desert climb',
  region: 'Yavapai County',
  description: 'Sweeping granite switchbacks.',
  roadNotes: 'Watch for gravel on pullouts.',
  surface: 'paved',
  difficulty: 'Technical',
  elevationGainFt: 2450,
  peakElevationFt: 4870,
  distanceKm: 44.2,
  durationMinutes: 46,
  waypoints: [
    { lat: 34.0, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
    { lat: 34.2, lng: -112.8 },
  ],
  startPoint: { lat: 34.0, lng: -112.8 },
  endPoint: { lat: 34.2, lng: -112.8 },
  heroImage: '/yarnell.webp',
  heroObjectPosition: '50% 50%',
  tags: ['curves', 'mountain'],
  createdBy: 'public-author',
  createdAt: '2026-01-01T00:00:00Z',
  baseUpvotes: 12,
  baseDownvotes: 0,
};

test('RM-301: offline package contains licensed track, GPX, dated conditions and no unlicensed tiles or private data', () => {
  const pack = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE,
    conditions: [
      {
        id: 'cond-1',
        label: 'Construction delay',
        details: 'Single-lane flagger near mile 12.',
        source: 'official',
        reportedAt: '2026-12-24T12:00:00Z',
      },
    ],
    downloadedAt: '2026-12-24T16:00:00Z',
  });

  assert.equal(pack.schemaVersion, 1);
  assert.equal(pack.routeId, SAMPLE_ROUTE.id);
  assert.ok(pack.gpxXml.includes('<gpx version="1.1"'));
  assert.ok(pack.conditions.length === 2);
  assert.ok(pack.licenseNotice.includes('OpenStreetMap'));
  assert.ok(pack.licenseNotice.toLowerCase().includes('disabled'));

  const json = JSON.stringify(pack);
  assert.equal(json.includes('tile.openstreetmap.org/{z}'), false);
  assert.equal(json.includes('sb-auth-token'), false);
  assert.equal(json.includes('password'), false);
});

test('RM-301: storage controls save, list, retrieve, summarize, delete and clear packs', () => {
  const storage = makeMemoryStorage();
  const pack = buildOfflineRoutePackage({ route: SAMPLE_ROUTE, downloadedAt: '2026-12-24T16:00:00Z' });

  const saved = saveOfflinePack(pack, storage);
  assert.equal(saved.ok, true);
  assert.equal(saved.summary.count, 1);
  assert.ok(saved.summary.totalBytes > 0);
  assert.equal(listOfflinePacks(storage).length, 1);
  assert.equal(getOfflinePack(SAMPLE_ROUTE.id, storage)?.title, SAMPLE_ROUTE.title);

  const afterDel = deleteOfflinePack(SAMPLE_ROUTE.id, storage);
  assert.equal(afterDel.count, 0);
  assert.equal(getOfflinePack(SAMPLE_ROUTE.id, storage), null);

  saveOfflinePack(pack, storage);
  const afterClear = clearAllOfflinePacks(storage);
  assert.equal(afterClear.count, 0);
  assert.equal(getOfflineStorageSummary(storage).totalBytes, 0);
});

test('RM-301: Ride Mode detects on-course, off-course bearing, stale GPS and GPS loss cleanly', () => {
  const track = SAMPLE_ROUTE.waypoints;
  const now = 1_700_000_000_000;

  // Directly on track
  const onCourse = evaluateRideProgress({
    position: { lat: 34.05, lng: -112.8 },
    accuracyMeters: 8,
    fixTimestampMs: now - 1000,
    nowMs: now,
    trackPoints: track,
    waypoints: track,
  });
  assert.equal(onCourse.gpsStatus, 'ok');
  assert.equal(onCourse.isOffCourse, false);
  assert.ok((onCourse.crossTrackMeters ?? 999) < 20);

  // Shifted east (~460 m off track) -> return bearing should point West
  const offCourse = evaluateRideProgress({
    position: { lat: 34.05, lng: -112.795 },
    accuracyMeters: 10,
    fixTimestampMs: now - 1000,
    nowMs: now,
    trackPoints: track,
    waypoints: track,
  });
  assert.equal(offCourse.isOffCourse, true);
  assert.equal(offCourse.cardinalDirection, 'W');
  assert.ok((offCourse.crossTrackMeters ?? 0) > 300);

  // Stale GPS fix (>30s old) must not scream off-course
  const stale = evaluateRideProgress({
    position: { lat: 34.05, lng: -112.795 },
    accuracyMeters: 10,
    fixTimestampMs: now - 60_000,
    nowMs: now,
    trackPoints: track,
    waypoints: track,
  });
  assert.equal(stale.gpsStatus, 'stale');
  assert.equal(stale.isOffCourse, false);
  assert.ok(stale.recoveryHint && stale.recoveryHint.toLowerCase().includes('retry gps'));

  // Weak accuracy warning
  const weak = evaluateRideProgress({
    position: { lat: 34.05, lng: -112.795 },
    accuracyMeters: 220,
    fixTimestampMs: now - 1000,
    nowMs: now,
    trackPoints: track,
    waypoints: track,
  });
  assert.equal(weak.gpsStatus, 'weak_accuracy');
  assert.equal(weak.isOffCourse, false);
  assert.ok(weak.recoveryHint);

  // Lost GPS
  const lost = evaluateRideProgress({
    position: null,
    trackPoints: track,
    waypoints: track,
  });
  assert.equal(lost.gpsStatus, 'lost');
  assert.equal(lost.isOffCourse, false);
  assert.ok(lost.recoveryHint && lost.recoveryHint.toLowerCase().includes('safe'));
});

test('RM-301: offline.html supports airplane-mode packs and sw.js handles controlled pack cache clear', async () => {
  const offlineHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/offline.html'), 'utf8');
  assert.ok(offlineHtml.includes('You are offline'));
  assert.ok(offlineHtml.includes('Try again'));
  assert.ok(offlineHtml.includes('window.location.reload()'));
  assert.ok(offlineHtml.includes('rocketmoto-offline-packs-index-v1'));
  assert.ok(offlineHtml.includes('Download GPX'));
  assert.equal(offlineHtml.includes('innerHTML'), false);

  const handlers: Record<string, (e: unknown) => void> = {};
  const deletedCaches: string[] = [];
  const postedMessages: unknown[] = [];

  runInNewContext(fs.readFileSync(path.resolve(process.cwd(), 'public/sw.js'), 'utf8'), {
    self: {
      location: { origin: 'https://rocketmoto.us' },
      addEventListener: (name: string, fn: (e: unknown) => void) => { handlers[name] = fn; },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
    caches: {
      open: async () => ({ put: async () => {}, match: async () => undefined }),
      keys: async () => ['rocketmoto-offline-v2', 'rocketmoto-pack-yarnell', 'rocketmoto-static-v1'],
      delete: async (name: string) => { deletedCaches.push(name); return true; },
    },
    fetch: async () => ({ ok: true, redirected: false }),
    URL,
    Response,
  });

  let pending: Promise<void> | undefined;
  handlers.message({
    data: { type: 'CLEAR_OFFLINE_PACKS' },
    source: { postMessage: (msg: unknown) => postedMessages.push(structuredClone(msg)) },
    waitUntil: (p: Promise<void>) => { pending = p; },
  });
  await pending;

  assert.deepEqual(deletedCaches, ['rocketmoto-pack-yarnell']);
  assert.deepEqual(postedMessages, [{ type: 'OFFLINE_PACKS_CLEARED' }]);
});

test('RM-101/301: sparse fallback is never marked verified and GPX warning matches geometry', () => {
  const trailRoute: RouteItem = {
    ...SAMPLE_ROUTE,
    id: 'trail-fallback-test',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
    waypoints: [
      { lat: 34.0, lng: -112.8 },
      { lat: 34.2, lng: -112.8 },
    ],
    startPoint: { lat: 34.0, lng: -112.8 },
    endPoint: { lat: 34.2, lng: -112.8 },
  };

  const fallbackPack = buildOfflineRoutePackage({
    route: trailRoute,
    trackPoints: trailRoute.waypoints,
    trackSource: 'waypoints_fallback',
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(fallbackPack.trackSource, 'waypoints_fallback');
  assert.equal(fallbackPack.pathStatus, 'approximate_corridor');
  assert.ok(fallbackPack.gpxXml.includes('Estimated trail corridor'));

  // Even without explicit trackSource, passing the sparse waypoint array without a roadCache must never verify.
  const implicitFallbackPack = buildOfflineRoutePackage({
    route: trailRoute,
    trackPoints: trailRoute.waypoints,
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(implicitFallbackPack.trackSource, 'waypoints_fallback');
  assert.equal(implicitFallbackPack.pathStatus, 'approximate_corridor');
  assert.ok(implicitFallbackPack.gpxXml.includes('Estimated trail corridor'));
});

test('RM-108/301: buildOfflineRoutePackage filters invalid/expired conditions and strips extra fields', () => {
  const pack = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE,
    downloadedAt: '2026-12-24T16:00:00Z',
    conditionsStatus: 'loaded',
    conditionsNote: 'Includes only approved, active, dated public conditions.',
    conditions: [
      {
        id: 'cond-ok',
        label: 'Official restriction',
        details: 'Closed gate at mile 4.',
        source: 'official',
        reportedAt: '2026-12-24T12:00:00Z',
        expiresAt: '2026-12-30T12:00:00Z',
        // Inject unexpected private field via cast
        ...({ moderationNote: 'SECRET_REVIEWER_NOTE', reviewedBy: 'admin-123' } as Record<string, unknown>),
      },
      {
        id: 'cond-expired',
        label: 'Old washout',
        details: 'Already expired.',
        source: 'community',
        reportedAt: '2026-12-01T12:00:00Z',
        expiresAt: '2026-12-10T12:00:00Z',
      },
      {
        id: 'cond-bad-date',
        label: 'Invalid date',
        details: 'Should be dropped.',
        source: 'community',
        reportedAt: 'not-a-date',
      },
    ],
  });

  // route_note + cond-ok only
  assert.equal(pack.conditions.length, 2);
  assert.equal(pack.conditions.some((c) => c.id === 'cond-ok'), true);
  assert.equal(pack.conditions.some((c) => c.id === 'cond-expired'), false);
  assert.equal(pack.conditions.some((c) => c.id === 'cond-bad-date'), false);
  assert.equal(pack.conditionsStatus, 'loaded');

  const json = JSON.stringify(pack);
  assert.equal(json.includes('SECRET_REVIEWER_NOTE'), false);
  assert.equal(json.includes('reviewedBy'), false);
  assert.equal(json.includes('admin-123'), false);
});

test('RM-301: paved waypoint GPX warns about the estimate', () => {
  const pack = buildOfflineRoutePackage({ route: SAMPLE_ROUTE, trackSource: 'waypoints_fallback' });
  assert.match(pack.gpxXml, /<desc>.*Waypoint estimate — unverified path.*<\/desc>/);
  assert.doesNotMatch(pack.gpxXml, /Estimated trail corridor/);
});

test('RM-003/301: legacy verified downloads are rechecked in memory before display and export', () => {
  const storage = makeMemoryStorage();
  const route = {
    ...SAMPLE_ROUTE,
    waypoints: [SAMPLE_ROUTE.startPoint, { lat: 34.1, lng: -112.7 }, SAMPLE_ROUTE.endPoint],
  };
  const legacy = buildOfflineRoutePackage({ route, trackPoints: SAMPLE_ROUTE.waypoints, trackSource: 'saved_road' });
  delete legacy.trackWarning;
  delete legacy.alignmentChecked;
  legacy.pathStatus = 'verified_track';
  legacy.gpxXml = '<gpx/>';
  assert.equal(saveOfflinePack(legacy, storage).ok, true);
  const loaded = getOfflinePack(route.id, storage)!;
  assert.equal(loaded.pathStatus, 'approximate_corridor');
  assert.deepEqual(loaded.trackPoints, SAMPLE_ROUTE.waypoints);
  assert.match(loaded.gpxXml, /Waypoint mismatch/);
  assert.equal(legacy.gpxXml, '<gpx/>');
});

test('RM-003/107/301: Moki Dugway guidance requires both identifiers and keeps original notes and links separate', () => {
  const route = Object.freeze({
    ...SAMPLE_ROUTE,
    id: 'ed55d92b-6c39-4930-9d28-e45805a50836',
    title: 'Moki Dugway',
    roadNotes: 'Gravel switchbacks. Watch for traffic.',
  });
  for (const other of [{ ...route, id: 'copy' }, { ...route, title: 'Moki Dugway detour' }]) {
    assert.equal(reviewedRoadGuidance(other), null);
    const plain = buildOfflineRoutePackage({ route: other });
    assert.equal(plain.roadNotes, route.roadNotes);
    assert.equal(plain.conditions.length, 1);
  }

  const guidance = reviewedRoadGuidance(route);
  assert.ok(guidance);
  assert.deepEqual(guidance.sources.map(source => source.url), [
    'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0',
    'https://connect.udot.utah.gov/wp-content/uploads/2019/11/Secondary-Highway-Restriction-map-NEW-1-1.pdf#page=2',
    'https://www.blm.gov/sites/blm.gov/files/Utah_Cedar_Mesa_Trip_Planner.pdf',
  ]);
  const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
  assert.ok(pack.roadNotes.startsWith(route.roadNotes));
  assert.ok(pack.roadNotes.includes(guidance.text));
  assert.equal(pack.conditions[0].details, route.roadNotes);
  const note = pack.conditions[1];
  assert.equal(note.source, 'route_note');
  assert.equal(note.reportedAt, guidance.reviewedAt);
  assert.equal(note.details, guidance.text);
  assert.match(note.details, /paved.*improved.*6\.97 to 9\.68/);
  assert.match(note.details, /UDOT prohibits oversize or overweight vehicles or loads between reference posts 7 and 10/);
  assert.match(note.details, /Check current restrictions/);
  assert.match(note.details, /Visit with Respect.*designated roads/);
  assert.doesNotMatch(note.details, /https?:|grade|%/i);
});

test('RM-003/107/301: Arizona winter guidance is dated, route-specific and preserved in new offline packs', () => {
  const north = { id: '4f2af487-c445-41b5-9c79-90ba19aa19e1', title: 'Grand Canyon North Rim (AZ-67)' };
  const swift = { id: '2045e686-04fb-4856-97f2-3c8fb12c82ac', title: 'Swift Trail (Mount Graham)' };
  const stateUrls = [
    'https://azdot.gov/news/seasonal-closures-arizona-high-country-highways-begin-soon',
    'https://www.az511.gov/',
  ];
  for (const identity of [north, swift]) {
    const route = Object.freeze({ ...SAMPLE_ROUTE, ...identity });
    assert.equal(reviewedRoadGuidance({ ...identity, id: 'copy' }), null);
    assert.equal(reviewedRoadGuidance({ ...identity, title: 'Alternate ride' }), null);
    const guidance = reviewedRoadGuidance(route);
    assert.ok(guidance);
    const pack = buildOfflineRoutePackage({ route, downloadedAt: '2027-01-05T16:00:00Z' });
    assert.equal(pack.conditions[0].details, route.roadNotes);
    const note = pack.conditions[1];
    assert.equal(note.source, 'route_note');
    assert.equal(note.reportedAt, guidance.reviewedAt);
    assert.match(note.reportedAt, /^2026-12-25T/);
    assert.equal(note.details, guidance.text);
    assert.ok(pack.roadNotes.includes(guidance.text));
    assert.match(note.details, /Reviewed December 25, 2026.*Recheck.*AZ511.*before travel/);
    assert.doesNotMatch(note.details, /https?:/);
    const urls = guidance.sources.map(source => source.url);
    if (identity === north) {
      assert.deepEqual(urls, ['https://www.nps.gov/grca/planyourvisit/directions_n_rim.htm', ...stateUrls]);
      assert.match(note.details, /North Rim closed to vehicles for winter 2026–27.*no visitor services/);
      assert.match(note.details, /SR 67 closure south of US 89A for December 7, 2026/);
      assert.match(note.details, /tentative May 15, 2027 reopening depends on weather and infrastructure/);
    } else {
      assert.deepEqual(urls, stateUrls);
      assert.match(note.details, /SR 366 for November 15, 2026/);
      assert.match(note.details, /only the unpaved section beyond the end of pavement past Shannon Campground/);
      assert.doesNotMatch(note.details, /North Rim|May 15/);
    }
  }
});

test('RM-003: Peak to Peak Highway guidance requires exact id and title and warns about start location', () => {
  const route = Object.freeze({
    ...SAMPLE_ROUTE,
    id: '21d06f60-6266-42ab-b9a7-8e223efc6568',
    title: 'Peak to Peak Highway',
  });
  for (const other of [
    { ...route, id: 'different-id' },
    { ...route, title: 'Peak to Peak Highway (copy)' },
  ]) {
    assert.equal(reviewedRoadGuidance(other), null);
    const plain = buildOfflineRoutePackage({ route: other });
    assert.equal(plain.roadNotes, route.roadNotes);
    assert.equal(plain.conditions.length, 1);
  }

  const guidance = reviewedRoadGuidance(route);
  assert.ok(guidance);
  assert.equal(guidance.reviewedAt, '2026-12-25T07:37:09Z');
  assert.deepEqual(guidance.sources, [
    {
      label: 'Colorado DOT Peak to Peak',
      url: 'https://www.codot.gov/travel/coloradobyways/north-central/peak-to-peak/peak-to-peak',
    },
  ]);

  const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
  assert.ok(pack.roadNotes.startsWith(route.roadNotes));
  assert.ok(pack.roadNotes.includes(guidance.text));
  assert.equal(pack.conditions[0].details, route.roadNotes);
  const note = pack.conditions[1];
  assert.equal(note.source, 'route_note');
  assert.equal(note.reportedAt, guidance.reviewedAt);
  assert.equal(note.details, guidance.text);
  assert.match(note.details, /southern Colorado \(37\.6781, -106\.5861\)/);
  assert.match(note.details, /Peak to Peak Highway scenic byway corridor/);
  assert.match(note.details, /Check the start point and full track before navigating or downloading offline maps/);
  assert.doesNotMatch(note.details, /https?:/);
});

test('RM-003/301: Wheeler Peak Scenic Drive guidance requires exact id and title and is preserved in offline packs', () => {
  const route = Object.freeze({
    ...SAMPLE_ROUTE,
    id: '7ff8e544-a103-467c-89b8-60b2852fe3ae',
    title: 'Wheeler Peak Scenic Drive',
  });
  for (const other of [
    { ...route, id: 'different-id' },
    { ...route, title: 'Wheeler Peak Scenic Drive (copy)' },
  ]) {
    assert.equal(reviewedRoadGuidance(other), null);
    const plain = buildOfflineRoutePackage({ route: other });
    assert.equal(plain.roadNotes, route.roadNotes);
    assert.equal(plain.conditions.length, 1);
  }

  const guidance = reviewedRoadGuidance(route);
  assert.ok(guidance);
  assert.equal(guidance.reviewedAt, '2026-12-25T08:10:45Z');
  assert.deepEqual(guidance.sources, [
    {
      label: 'National Park Service road conditions',
      url: 'https://www.nps.gov/grba/planyourvisit/conditions.htm?fullweb=1',
    },
  ]);

  const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
  assert.ok(pack.roadNotes.startsWith(route.roadNotes));
  assert.ok(pack.roadNotes.includes(guidance.text));
  assert.equal(pack.conditions[0].details, route.roadNotes);
  const note = pack.conditions[1];
  assert.equal(note.source, 'route_note');
  assert.equal(note.reportedAt, guidance.reviewedAt);
  assert.equal(note.details, guidance.text);
  assert.match(note.details, /October 8, 2026.*winter closure at Upper Lehman Creek Campground/);
  assert.match(note.details, /Recheck.*before riding/);
  assert.match(note.details, /middle waypoint is off track.*verify it before starting external navigation/);
  assert.doesNotMatch(note.details, /https?:|\b\d+(?:\.\d+)?\s*(?:km|mi|m|ft|miles?|meters?|feet)\b/i);
});

test('RM-003/301: Trail Ridge Road and Angeles Crest Highway guidance is scoped by id and title and saved in offline packs', () => {
  const cases = [
    {
      id: 'c05f9639-5b52-41e2-950d-e4f54573359a',
      title: 'Trail Ridge Road',
      source: {
        label: 'NPS Rocky Mountain road status',
        url: 'https://www.nps.gov/romo/planyourvisit/road_status.htm',
      },
      detailPattern: /NPS reports a seasonal closure to through travel between Many Parks Curve and Colorado River Trailhead/,
      forbiddenPattern: /Caltrans|Islip Saddle|Newcomb/,
    },
    {
      id: '5ccc3c8a-aabe-486f-b328-c85568d77df2',
      title: 'Angeles Crest Highway',
      source: {
        label: 'Caltrans SR 2 road conditions',
        url: 'https://roads.dot.ca.gov/roadscell.php?roadnumber=SR-2',
      },
      detailPattern: /Caltrans reported on December 23, 2026 an SR 2 emergency repair closure east of Newcomb’s Ranch to Islip Saddle/,
      forbiddenPattern: /Many Parks Curve|Colorado River Trailhead/,
    },
  ];

  const storage = makeMemoryStorage();
  for (const tc of cases) {
    const route = Object.freeze({ ...SAMPLE_ROUTE, id: tc.id, title: tc.title });
    for (const other of [
      { ...route, id: 'different-id' },
      { ...route, title: `${tc.title} (copy)` },
    ]) {
      assert.equal(reviewedRoadGuidance(other), null);
      const plain = buildOfflineRoutePackage({ route: other });
      assert.equal(plain.roadNotes, route.roadNotes);
      assert.equal(plain.conditions.length, 1);
    }

    const guidance = reviewedRoadGuidance(route);
    assert.ok(guidance);
    assert.equal(guidance.reviewedAt, '2026-12-25T08:12:27Z');
    assert.deepEqual(guidance.sources, [tc.source]);

    const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
    assert.equal(saveOfflinePack(pack, storage).ok, true);
    const saved = getOfflinePack(route.id, storage);
    assert.ok(saved);
    assert.ok(saved.roadNotes.startsWith(route.roadNotes));
    assert.ok(saved.roadNotes.includes(guidance.text));
    assert.equal(saved.conditions[0].details, route.roadNotes);
    const note = saved.conditions[1];
    assert.equal(note.source, 'route_note');
    assert.equal(note.reportedAt, guidance.reviewedAt);
    assert.equal(note.details, guidance.text);
    assert.match(note.details, /^Reviewed December 25, 2026 \(UTC\)\./);
    assert.match(note.details, tc.detailPattern);
    assert.match(saved.gpxXml, tc.detailPattern);
    assert.match(note.details, /Please confirm distance, fuel, and current access before riding\./);
    assert.doesNotMatch(note.details, /The stored route distance differs from the saved track by over 20%\.|over 20%/i);
    assert.doesNotMatch(note.details, tc.forbiddenPattern);
    assert.doesNotMatch(note.details, /https?:|\b\d+(?:\.\d+)?\s*(?:km|mi|m|ft|miles?|meters?|feet)\b/i);
  }
});

test('RM-003/301: Geiger Grade and Carroll Summit guidance is scoped by id and title, supports reversal, and avoids closure claims', () => {
  const ndotSource = {
    label: 'Nevada DOT route layer',
    url: 'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1',
  };
  const cases = [
    {
      id: '6061844f-82e1-4ad3-b67b-af32f10c3855',
      title: 'Geiger Grade',
      waypoints: [
        { lat: 39.40631, lng: -119.7402 },
        { lat: 39.3571, lng: -119.6694 },
        { lat: 39.30971, lng: -119.64992 },
      ],
      detailPattern: /Toll Road and Bain Springs Road off SR 341/,
      forbiddenPattern: /Smith Creek|SR 722/,
    },
    {
      id: '8edec430-a892-460b-abbe-6ddacf19a1c8',
      title: 'Carroll Summit (NV-722)',
      waypoints: [
        { lat: 39.2994, lng: -117.8781 },
        { lat: 39.2564, lng: -117.6197 },
        { lat: 39.4933, lng: -117.0695 },
      ],
      detailPattern: /Smith Creek Road off SR 722/,
      forbiddenPattern: /Toll Road|Bain Springs|SR 341/,
    },
  ];

  const storage = makeMemoryStorage();
  for (const tc of cases) {
    const route = Object.freeze({
      ...SAMPLE_ROUTE,
      id: tc.id,
      title: tc.title,
      waypoints: tc.waypoints,
      startPoint: tc.waypoints[0],
      endPoint: tc.waypoints[tc.waypoints.length - 1],
    });
    const changedMiddleWaypoints = [
      tc.waypoints[0],
      { lat: tc.waypoints[1].lat + 0.01, lng: tc.waypoints[1].lng },
      tc.waypoints[2],
    ];
    assert.equal(reviewedRoadGuidance({ id: tc.id, title: tc.title }), null);
    for (const other of [
      { ...route, id: 'different-id' },
      { ...route, title: `${tc.title} (copy)` },
      { ...route, waypoints: changedMiddleWaypoints },
    ]) {
      assert.equal(reviewedRoadGuidance(other), null);
      const plain = buildOfflineRoutePackage({ route: other });
      assert.equal(plain.roadNotes, route.roadNotes);
      assert.equal(plain.conditions.length, 1);
    }

    const guidance = reviewedRoadGuidance(route);
    assert.ok(guidance);
    assert.equal(guidance.reviewedAt, '2026-12-25T08:30:00Z');
    assert.deepEqual(guidance.sources, [ndotSource]);

    const reversedRoute = Object.freeze({
      ...route,
      waypoints: [...route.waypoints].reverse(),
      startPoint: route.endPoint,
      endPoint: route.startPoint,
    });
    assert.deepEqual(reviewedRoadGuidance(reversedRoute), guidance);

    const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
    assert.equal(saveOfflinePack(pack, storage).ok, true);
    const saved = getOfflinePack(route.id, storage);
    assert.ok(saved);
    assert.ok(saved.roadNotes.startsWith(route.roadNotes));
    assert.ok(saved.roadNotes.includes(guidance.text));
    assert.equal(saved.conditions[0].details, route.roadNotes);
    const note = saved.conditions[1];
    assert.equal(note.source, 'route_note');
    assert.equal(note.reportedAt, guidance.reviewedAt);
    assert.equal(note.details, guidance.text);
    assert.match(note.details, /^Reviewed December 25, 2026 \(UTC\)\./);
    assert.match(note.details, tc.detailPattern);
    assert.match(saved.gpxXml, tc.detailPattern);
    assert.match(note.details, /Verify the intended road, surface, and current access before following the map or GPX\./);
    assert.doesNotMatch(note.details, tc.forbiddenPattern);
    assert.doesNotMatch(note.details, /clos(?:e|ed|ure|ures|ing)\b/i);
    assert.doesNotMatch(note.details, /https?:/);
  }
});

test('RM-003/301: The Tamiami Trail guidance requires exact id, title, and two pins in either direction and warns in offline packs', () => {
  const waypoints = [
    { lat: 25.7741728, lng: -80.19362 },
    { lat: 27.9477595, lng: -82.458444 },
  ];
  const route = Object.freeze({
    ...SAMPLE_ROUTE,
    id: 'c1f286df-c67b-4397-9029-55e8361d6580',
    title: 'The Tamiami Trail',
    waypoints,
    startPoint: waypoints[0],
    endPoint: waypoints[1],
  });
  const changedWaypoints = [
    waypoints[0],
    { lat: waypoints[1].lat + 0.01, lng: waypoints[1].lng },
  ];
  const extraPinWaypoints = [
    waypoints[0],
    { lat: 25.76, lng: -80.89 },
    waypoints[1],
  ];

  assert.equal(reviewedRoadGuidance({ id: route.id, title: route.title }), null);
  for (const other of [
    { ...route, id: 'different-id' },
    { ...route, title: 'The Tamiami Trail (copy)' },
    { ...route, waypoints: changedWaypoints },
    { ...route, waypoints: extraPinWaypoints },
  ]) {
    assert.equal(reviewedRoadGuidance(other), null);
    const plain = buildOfflineRoutePackage({ route: other });
    assert.equal(plain.roadNotes, route.roadNotes);
    assert.equal(plain.conditions.length, 1);
  }

  const guidance = reviewedRoadGuidance(route);
  assert.ok(guidance);
  assert.equal(guidance.reviewedAt, '2026-12-25T15:38:00Z');
  assert.deepEqual(guidance.sources, [
    {
      label: 'National Park Service Big Cypress directions',
      url: 'https://www.nps.gov/bicy/planyourvisit/directions.htm',
    },
  ]);

  const reversedRoute = Object.freeze({
    ...route,
    waypoints: [...route.waypoints].reverse(),
    startPoint: route.endPoint,
    endPoint: route.startPoint,
  });
  assert.deepEqual(reviewedRoadGuidance(reversedRoute), guidance);

  const storage = makeMemoryStorage();
  const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
  assert.equal(saveOfflinePack(pack, storage).ok, true);
  const saved = getOfflinePack(route.id, storage);
  assert.ok(saved);
  assert.ok(saved.roadNotes.startsWith(route.roadNotes));
  assert.ok(saved.roadNotes.includes(guidance.text));
  assert.equal(saved.conditions[0].details, route.roadNotes);
  const note = saved.conditions[1];
  assert.equal(note.source, 'route_note');
  assert.equal(note.reportedAt, guidance.reviewedAt);
  assert.equal(note.details, guidance.text);
  assert.match(note.details, /^Reviewed December 25, 2026 \(UTC\)\./);
  assert.match(note.details, /The saved route takes.*I-75 across the Everglades.*toll roads.*historic US 41/);
  assert.match(note.details, /Check the map and GPX before riding.*verify tolls/);
  assert.match(saved.gpxXml, /I-75 across the Everglades.*toll roads.*historic US 41/);
  assert.doesNotMatch(note.details, /https?:|\b\d+(?:\.\d+)?\s*(?:km|mi|m|ft|miles?|meters?|feet)\b/i);
});

test('RM-003/301: Rucker Canyon, Walker Lake, and New Castle-Buford guidance requires exact id, title, and pins in either direction', () => {
  const cases = [
    {
      id: 'faefa0a0-4de3-4d1a-875a-3e5e5652add2',
      title: 'Rucker Canyon & Leslie Canyon (FR 74)',
      waypoints: [
        { lat: 31.5998, lng: -109.6648 },
        { lat: 31.589, lng: -109.512 },
        { lat: 31.751, lng: -109.409 },
        { lat: 31.766, lng: -109.26 },
      ],
      sources: [
        {
          label: 'Forest Service MVUM road layer',
          url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_MVUM_01/MapServer/1',
        },
        {
          label: 'ADOT 2025 All Roads Network',
          url: 'https://services6.arcgis.com/clPWQMwZfdWn4MQZ/arcgis/rest/services/ADOT_2025_All_Roads_Network/FeatureServer/6',
        },
      ],
      detailPattern: /East Rucker Canyon Road, FR 74 Tex Canyon, AZ 80, and FR 317 Price Canyon.*skipping most of FR 74 E.*Price Canyon endpoint pin misses the saved track.*Confirm the intended destination and access before riding\./,
      forbiddenPattern: /US 95|245\.1|county approaches/,
    },
    {
      id: '5b6ee717-b444-4fa3-8f52-ac7cc63f9fa0',
      title: 'Walker Lake Highway',
      waypoints: [
        { lat: 38.9503, lng: -118.80803 },
        { lat: 38.716, lng: -118.738 },
        { lat: 38.5247, lng: -118.62462 },
      ],
      sources: [
        {
          label: 'Nevada DOT route layer',
          url: 'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1',
        },
      ],
      detailPattern: /middle pin is off US 95 and the saved track.*Verify the intended stop and access before following the map or GPX\./,
      forbiddenPattern: /Rucker|Price Canyon|245\.1|county approaches/,
    },
    {
      id: 'f6ffc1a9-918d-4cfa-8b84-70430e39105e',
      title: 'New Castle-Buford Road',
      waypoints: [
        { lat: 39.5728, lng: -107.5364 },
        { lat: 39.7764, lng: -107.5236 },
        { lat: 39.9886, lng: -107.6186 },
      ],
      sources: [
        {
          label: 'Forest Service road inventory layer',
          url: 'https://apps.fs.usda.gov/arcx/rest/services/EDW/EDW_RoadBasic_01/MapServer/0',
        },
      ],
      detailPattern: /middle pin is off the saved track.*only part of the track matches documented Forest Road 245\.1.*Verify county approaches, seasonal access, and the intended stop before riding\./,
      forbiddenPattern: /Rucker|Price Canyon|US 95/,
    },
  ];

  const storage = makeMemoryStorage();
  for (const tc of cases) {
    const route = Object.freeze({
      ...SAMPLE_ROUTE,
      id: tc.id,
      title: tc.title,
      waypoints: tc.waypoints,
      startPoint: tc.waypoints[0],
      endPoint: tc.waypoints[tc.waypoints.length - 1],
    });
    const changedPinWaypoints = tc.waypoints.map((p, i) =>
      i === 1 ? { lat: p.lat + 0.01, lng: p.lng } : p,
    );
    const extraPinWaypoints = [
      ...tc.waypoints,
      { lat: tc.waypoints[0].lat + 0.02, lng: tc.waypoints[0].lng + 0.02 },
    ];

    assert.equal(reviewedRoadGuidance({ id: tc.id, title: tc.title }), null);
    for (const other of [
      { ...route, id: 'different-id' },
      { ...route, title: `${tc.title} (copy)` },
      { ...route, waypoints: changedPinWaypoints },
      { ...route, waypoints: extraPinWaypoints },
    ]) {
      assert.equal(reviewedRoadGuidance(other), null);
      const plain = buildOfflineRoutePackage({ route: other });
      assert.equal(plain.roadNotes, route.roadNotes);
      assert.equal(plain.conditions.length, 1);
    }

    const guidance = reviewedRoadGuidance(route);
    assert.ok(guidance);
    assert.equal(guidance.reviewedAt, '2026-12-25T16:30:00Z');
    assert.deepEqual(guidance.sources, tc.sources);

    const reversedRoute = Object.freeze({
      ...route,
      waypoints: [...route.waypoints].reverse(),
      startPoint: route.endPoint,
      endPoint: route.startPoint,
    });
    assert.deepEqual(reviewedRoadGuidance(reversedRoute), guidance);

    const pack = buildOfflineRoutePackage({ route, downloadedAt: '2026-12-26T16:00:00Z' });
    assert.equal(saveOfflinePack(pack, storage).ok, true);
    const saved = getOfflinePack(route.id, storage);
    assert.ok(saved);
    assert.ok(saved.roadNotes.startsWith(route.roadNotes));
    assert.ok(saved.roadNotes.includes(guidance.text));
    assert.equal(saved.conditions[0].details, route.roadNotes);
    const note = saved.conditions[1];
    assert.equal(note.source, 'route_note');
    assert.equal(note.reportedAt, guidance.reviewedAt);
    assert.equal(note.details, guidance.text);
    assert.match(note.details, /^Reviewed December 25, 2026 \(UTC\)\./);
    assert.match(note.details, tc.detailPattern);
    assert.match(saved.gpxXml, tc.detailPattern);
    assert.doesNotMatch(note.details, tc.forbiddenPattern);
    assert.doesNotMatch(note.details, /clos(?:e|ed|ure|ures|ing)\b/i);
    assert.doesNotMatch(note.details, /https?:|\b\d+(?:\.\d+)?\s*(?:km|mi|m|ft|miles?|meters?|feet)\b/i);
  }
});

test('RM-301/107: one-way direction prepends route_note and warns in GPX description', () => {
  const fromRoute = buildOfflineRoutePackage({
    route: { ...SAMPLE_ROUTE, direction: 'one_way' },
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(fromRoute.conditions[0].source, 'route_note');
  assert.equal(fromRoute.conditions[0].label, 'One-way route');
  assert.match(fromRoute.conditions[0].details, /one-way/i);
  assert.match(fromRoute.conditions[0].details, /follow saved direction only/i);
  assert.equal(fromRoute.conditions[1].id, `note-${SAMPLE_ROUTE.id}`);
  assert.match(fromRoute.gpxXml, /<desc>.*One-way route.*follow saved direction only.*<\/desc>/i);

  const fromProvenance = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE,
    provenance: { direction: 'one_way' },
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(fromProvenance.conditions[0].id, `one-way-${SAMPLE_ROUTE.id}`);
  assert.equal(fromProvenance.conditions[0].source, 'route_note');
  assert.match(fromProvenance.conditions[0].details, /follow saved direction only/i);
  assert.match(fromProvenance.gpxXml, /<desc>.*One-way route.*follow saved direction only.*<\/desc>/i);

  const twoWay = buildOfflineRoutePackage({
    route: { ...SAMPLE_ROUTE, direction: 'out_and_back' },
    provenance: { direction: 'either' },
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(twoWay.conditions.some((c) => c.id === `one-way-${SAMPLE_ROUTE.id}`), false);
  assert.doesNotMatch(twoWay.gpxXml, /follow saved direction only/i);

  const alreadyWarned = buildOfflineRoutePackage({
    route: {
      ...SAMPLE_ROUTE,
      direction: 'one_way',
      description: `${ONE_WAY_ROUTE_WARNING} ${SAMPLE_ROUTE.description}`,
    },
    provenance: { direction: 'one_way' },
    downloadedAt: '2026-12-24T16:00:00Z',
  });
  assert.equal(alreadyWarned.gpxXml.split(ONE_WAY_ROUTE_WARNING).length - 1, 1);
});

test('RM-301/107: technical sections export as bounded route_note entries with hostname-only attribution and no leakage', () => {
  const listedSource = 'https://www.nps.gov/places/rim-rock-drive-colorado-national-monument.htm?token=SECRET_TOKEN';
  const sections = Array.from({ length: 15 }, (_, idx) => ({
    id: `PRIVATE_ID_${idx + 1}`,
    label: `  Section ${idx + 1} ${'L'.repeat(120)}  `,
    milepost: `  MP ${idx + 1} ${'M'.repeat(60)}  `,
    description: `  Tight switchback ${idx + 1} https://evil.example/leak?key=SECRET_DESC ${'D'.repeat(450)}  `,
    difficulty: 'Technical' as const,
    coords: { lat: 39.06, lng: -108.73 },
    ...({ reviewerNote: 'SECRET_REVIEWER_NOTE', email: 'rider@private.example' } as Record<string, unknown>),
  }));

  const pack = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE,
    provenance: {
      sources: [listedSource],
      technicalSourceUrl: listedSource,
      technicalSections: [
        { id: 'empty', label: '   ', description: 'Should be skipped' },
        ...sections,
      ],
    },
    downloadedAt: '2026-12-24T16:00:00Z',
  });

  const techNotes = pack.conditions.filter((c) => c.id.startsWith(`tech-${SAMPLE_ROUTE.id}-`));
  assert.equal(techNotes.length, 12);
  for (const note of techNotes) {
    assert.equal(note.source, 'route_note');
    assert.ok(note.label.length <= 100);
    assert.ok(note.details.length <= 500);
    assert.match(note.details, /^Milepost: MP \d+/);
    assert.match(note.details, /Tight switchback \d+/);
    assert.match(note.details, /Source: www\.nps\.gov$/);
    assert.doesNotMatch(note.details, /https?:\/\//i);
  }

  const json = JSON.stringify(pack);
  for (const forbidden of [
    'SECRET_TOKEN',
    'SECRET_DESC',
    'SECRET_REVIEWER_NOTE',
    'PRIVATE_ID_',
    'rider@private.example',
    'evil.example',
    'rim-rock-drive-colorado-national-monument.htm',
    '-108.73',
  ]) {
    assert.equal(json.includes(forbidden), false, `Pack leaked forbidden text: ${forbidden}`);
  }
});

test('RM-301/107: technicalSourceUrl omits attribution unless HTTPS, credential-free, and listed in sources', () => {
  const baseSection = [{ id: 's1', label: 'Narrow tunnel', milepost: '3.2', description: 'Watch clearance.' }];
  const cases = [
    {
      name: 'unlisted URL',
      sources: ['https://other.example/doc'],
      technicalSourceUrl: 'https://www.nps.gov/doc',
    },
    {
      name: 'credentialed URL',
      sources: ['https://user:pass@www.nps.gov/doc'],
      technicalSourceUrl: 'https://user:pass@www.nps.gov/doc',
    },
    {
      name: 'non-HTTPS URL',
      sources: ['http://www.nps.gov/doc'],
      technicalSourceUrl: 'http://www.nps.gov/doc',
    },
  ];

  for (const tc of cases) {
    const pack = buildOfflineRoutePackage({
      route: SAMPLE_ROUTE,
      provenance: {
        sources: tc.sources,
        technicalSourceUrl: tc.technicalSourceUrl,
        technicalSections: baseSection,
      },
      downloadedAt: '2026-12-24T16:00:00Z',
    });
    const tech = pack.conditions.find((c) => c.id === `tech-${SAMPLE_ROUTE.id}-1`);
    assert.ok(tech, tc.name);
    assert.equal(tech.details.includes('Source:'), false, tc.name);
    assert.equal(JSON.stringify(pack).includes('user:pass'), false, tc.name);
  }
});

test('technical attribution retains the complete hostname at the note size limit', () => {
  const host = 'a'.repeat(60) + '.' + 'b'.repeat(60) + '.example.org';
  const url = 'https://' + host + '/guide';
  const pack = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE,
    provenance: {
      sources: [url], technicalSourceUrl: url,
      technicalSections: [{ id: 'bend', label: 'Bend', milepost: 'M'.repeat(40), description: 'D'.repeat(500) }],
    },
  });
  const note = pack.conditions.find(item => item.id.startsWith('tech-'))!;
  assert.ok(note.details.length <= 500);
  assert.ok(note.details.endsWith(host));
});

test('RM-101/107: saved road trail verification requires valid date evidence and rejects imported GPX flags', () => {
  const trackPoints = [
    SAMPLE_ROUTE.startPoint,
    { lat: 34.05, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
    { lat: 34.15, lng: -112.8 },
    SAMPLE_ROUTE.endPoint,
  ];
  const baseTrail: RouteItem = {
    ...SAMPLE_ROUTE,
    id: 'trail-date-gate',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
  };

  // No date evidence anywhere -> approximate_corridor
  const missingDate = buildOfflineRoutePackage({
    route: baseTrail,
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(missingDate.trackSource, 'saved_road');
  assert.equal(missingDate.pathStatus, 'approximate_corridor');
  assert.equal(missingDate.verifiedAt, undefined);
  assert.match(missingDate.gpxXml, /Estimated trail corridor/);

  // A newer stage read can explicitly revoke a stale summary date.
  const staleSummary = { ...baseTrail, verifiedAt: '2024-01-01' };
  assert.equal(buildOfflineRoutePackage({
    route: staleSummary, trackPoints, trackSource: 'saved_road', provenance: { verifiedAt: null },
  }).pathStatus, 'approximate_corridor');

  // Invalid date on provenance must not be replaced by a valid route.verifiedAt fallback
  const invalidProvDate = buildOfflineRoutePackage({
    route: { ...baseTrail, verifiedAt: '2026-12-20T00:00:00Z' },
    provenance: { verifiedAt: 'not-a-date' },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(invalidProvDate.pathStatus, 'approximate_corridor');
  assert.equal(invalidProvDate.verifiedAt, undefined);

  // Calendar rollover invalid date and future date -> approximate_corridor
  const rolloverDate = buildOfflineRoutePackage({
    route: baseTrail,
    provenance: { verifiedAt: '2025-02-29T00:00:00Z' },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(rolloverDate.pathStatus, 'approximate_corridor');
  assert.equal(rolloverDate.verifiedAt, undefined);

  const futureDate = buildOfflineRoutePackage({
    route: baseTrail,
    provenance: { verifiedAt: '2099-01-01T00:00:00Z' },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(futureDate.pathStatus, 'approximate_corridor');
  assert.equal(futureDate.verifiedAt, undefined);

  // Valid provenance date with matched track -> verified_track
  const provVerified = buildOfflineRoutePackage({
    route: baseTrail,
    provenance: { verifiedAt: '2026-12-20T12:30:00Z' },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(provVerified.pathStatus, 'verified_track');
  assert.equal(provVerified.verifiedAt, '2026-12-20T12:30:00.000Z');
  assert.doesNotMatch(provVerified.gpxXml, /Estimated trail corridor/);

  // Fallback to route.verifiedAt when provenance is unavailable
  const routeFallbackVerified = buildOfflineRoutePackage({
    route: { ...baseTrail, verifiedAt: '2026-12-21T08:00:00Z' },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(routeFallbackVerified.pathStatus, 'verified_track');
  assert.equal(routeFallbackVerified.verifiedAt, '2026-12-21T08:00:00.000Z');

  // Imported GPX flag on provenance or route prevents verified_track
  const gpxProv = buildOfflineRoutePackage({
    route: baseTrail,
    provenance: { verifiedAt: '2026-12-20T12:30:00Z', importedFromGpx: true },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(gpxProv.pathStatus, 'approximate_corridor');
  assert.equal(gpxProv.verifiedAt, undefined);

  const gpxRoute = buildOfflineRoutePackage({
    route: { ...baseTrail, verifiedAt: '2026-12-20T12:30:00Z', importedFromGpx: true },
    trackPoints,
    trackSource: 'saved_road',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(gpxRoute.pathStatus, 'approximate_corridor');
  assert.equal(gpxRoute.verifiedAt, undefined);

  // Preserved imported GPX path always stays unverified
  const preserved = buildOfflineRoutePackage({
    route: { ...baseTrail, verifiedAt: '2026-12-20T12:30:00Z' },
    provenance: { verifiedAt: '2026-12-20T12:30:00Z', importedFromGpx: true, preservedTrack: trackPoints },
    trackPoints,
    trackSource: 'preserved_gpx',
    downloadedAt: '2026-12-25T00:00:00Z',
  });
  assert.equal(preserved.trackSource, 'preserved_gpx');
  assert.equal(preserved.pathStatus, 'approximate_corridor');
  assert.equal(preserved.verifiedAt, undefined);
  assert.match(preserved.gpxXml, /Imported GPX — unverified path/);
});

test('RM-101/107: getOfflinePack downgrades stale legacy verified_track without valid verifiedAt date', () => {
  const storage = makeMemoryStorage();
  const trackPoints = [
    SAMPLE_ROUTE.startPoint,
    { lat: 34.05, lng: -112.8 },
    { lat: 34.1, lng: -112.8 },
    { lat: 34.15, lng: -112.8 },
    SAMPLE_ROUTE.endPoint,
  ];
  const baseTrail: RouteItem = {
    ...SAMPLE_ROUTE,
    id: 'legacy-no-date',
    surface: 'gravel',
    difficulty: 'Backcountry',
    tags: ['dirt'],
    trailVerified: true,
    verifiedAt: '2026-12-20T00:00:00Z',
  };

  // Aligned legacy pack with missing verifiedAt -> downgraded
  const noDate = buildOfflineRoutePackage({ route: baseTrail, trackPoints, trackSource: 'saved_road' });
  delete noDate.verifiedAt;
  assert.equal(saveOfflinePack(noDate, storage).ok, true);
  assert.equal(getOfflinePack(baseTrail.id, storage)?.pathStatus, 'approximate_corridor');

  // Aligned legacy pack with invalid verifiedAt -> downgraded
  const badDate = { ...noDate, routeId: 'legacy-bad-date', verifiedAt: 'invalid-date' };
  assert.equal(saveOfflinePack(badDate, storage).ok, true);
  assert.equal(getOfflinePack('legacy-bad-date', storage)?.pathStatus, 'approximate_corridor');
  assert.equal(getOfflinePack('legacy-bad-date', storage)?.verifiedAt, undefined);

  // Aligned legacy pack with rollover invalid date -> downgraded, path kept usable
  const rolloverLegacy = { ...noDate, routeId: 'legacy-rollover-date', verifiedAt: '2025-02-29T00:00:00Z' };
  assert.equal(saveOfflinePack(rolloverLegacy, storage).ok, true);
  const loadedRollover = getOfflinePack('legacy-rollover-date', storage);
  assert.equal(loadedRollover?.pathStatus, 'approximate_corridor');
  assert.equal(loadedRollover?.verifiedAt, undefined);
  assert.deepEqual(loadedRollover?.trackPoints, trackPoints);

  // Aligned legacy pack with future verifiedAt -> downgraded, path kept usable
  const futureLegacy = { ...noDate, routeId: 'legacy-future-date', verifiedAt: '2099-01-01T00:00:00Z' };
  assert.equal(saveOfflinePack(futureLegacy, storage).ok, true);
  const loadedFuture = getOfflinePack('legacy-future-date', storage);
  assert.equal(loadedFuture?.pathStatus, 'approximate_corridor');
  assert.equal(loadedFuture?.verifiedAt, undefined);
  assert.deepEqual(loadedFuture?.trackPoints, trackPoints);

  // Aligned pack with valid ISO verifiedAt -> preserved
  const validPack = buildOfflineRoutePackage({
    route: { ...baseTrail, id: 'valid-dated' },
    trackPoints,
    trackSource: 'saved_road',
  });
  assert.equal(saveOfflinePack(validPack, storage).ok, true);
  const loadedValid = getOfflinePack('valid-dated', storage);
  assert.equal(loadedValid?.pathStatus, 'verified_track');
  assert.equal(loadedValid?.verifiedAt, '2026-12-20T00:00:00.000Z');
});

test('RM-107/301: offline packs retain direct USGS attribution only for terrain estimates', () => {
  const storage = makeMemoryStorage();
  for (const terrainEstimate of [true, false, undefined]) {
    for (const directUsgsTerrain of [true, false, undefined]) {
      const pack = buildOfflineRoutePackage({
        route: SAMPLE_ROUTE, terrainEstimate, directUsgsTerrain,
        downloadedAt: '2026-12-25T10:00:00Z',
      });
      assert.equal(pack.terrainEstimate, terrainEstimate || undefined);
      const expected = terrainEstimate && directUsgsTerrain ? true : undefined;
      assert.equal(pack.directUsgsTerrain, expected);
      assert.equal(saveOfflinePack(pack, storage).ok, true);
      assert.equal(getOfflinePack(SAMPLE_ROUTE.id, storage)?.directUsgsTerrain, expected);
    }
  }
});

test('RM-301: offline packs preserve trusted international terrainSource, bound length, and drop invalid/conflicting values', () => {
  const storage = makeMemoryStorage();
  const worldLabel = 'Mapzen Terrain Tiles · estimate · Produced using Copernicus data and information funded by the European Union - EU-DEM layers';
  const pack = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE,
    terrainEstimate: true,
    terrainSource: `  ${worldLabel}  `,
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  assert.equal(pack.terrainEstimate, true);
  assert.equal(pack.directUsgsTerrain, undefined);
  assert.equal(pack.terrainSource, worldLabel);
  assert.equal(saveOfflinePack(pack, storage).ok, true);
  assert.equal(getOfflinePack(SAMPLE_ROUTE.id, storage)?.terrainSource, worldLabel);

  // Overlong trusted label is bounded to 360 chars on both build and load
  const overlongLabel = `Mapzen Terrain Tiles · estimate · ${'A'.repeat(400)}`;
  const overlongPack = buildOfflineRoutePackage({
    route: { ...SAMPLE_ROUTE, id: 'world-overlong' },
    terrainEstimate: true,
    terrainSource: overlongLabel,
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  assert.equal(overlongPack.terrainSource?.length, 360);
  assert.equal(overlongPack.terrainSource, overlongLabel.slice(0, 360));

  // Direct storage tampering with overlong or untrusted terrainSource is sanitized in getOfflinePack
  storage.setItem(
    'rocketmoto-offline-pack-v1:world-raw-overlong',
    JSON.stringify({ ...overlongPack, routeId: 'world-raw-overlong', terrainSource: overlongLabel }),
  );
  const loadedOverlong = getOfflinePack('world-raw-overlong', storage);
  assert.equal(loadedOverlong?.terrainSource?.length, 360);
  assert.equal(loadedOverlong?.terrainSource, overlongLabel.slice(0, 360));

  storage.setItem(
    'rocketmoto-offline-pack-v1:world-raw-untrusted',
    JSON.stringify({ ...pack, routeId: 'world-raw-untrusted', terrainSource: 'Untrusted Terrain Label' }),
  );
  assert.equal(getOfflinePack('world-raw-untrusted', storage)?.terrainSource, undefined);

  // Direct USGS, missing terrainEstimate, legacy Mapzen label, and untrusted labels omit terrainSource
  const directUsgsPack = buildOfflineRoutePackage({
    route: { ...SAMPLE_ROUTE, id: 'world-direct-usgs' },
    terrainEstimate: true,
    directUsgsTerrain: true,
    terrainSource: worldLabel,
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  assert.equal(directUsgsPack.directUsgsTerrain, true);
  assert.equal(directUsgsPack.terrainSource, undefined);

  const nonEstimatePack = buildOfflineRoutePackage({
    route: { ...SAMPLE_ROUTE, id: 'world-non-estimate' },
    terrainEstimate: false,
    terrainSource: worldLabel,
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  assert.equal(nonEstimatePack.terrainSource, undefined);

  const untrustedPack = buildOfflineRoutePackage({
    route: { ...SAMPLE_ROUTE, id: 'world-untrusted' },
    terrainEstimate: true,
    terrainSource: 'Mapzen Terrain Tiles · USGS 3DEP terrain estimate · December 2026',
    downloadedAt: '2026-12-25T10:00:00Z',
  });
  assert.equal(untrustedPack.terrainSource, undefined);
});

const ignCredit = '© IGN BD TOPO · road elevation estimate · December 2026';

test('RM-107/301: offline packs preserve the exact IGN credit through reload', () => {
  const storage = makeMemoryStorage();
  const pack = buildOfflineRoutePackage({
    route: SAMPLE_ROUTE, terrainEstimate: true, terrainSource: ignCredit,
  });
  assert.equal(pack.terrainSource, ignCredit);
  assert.equal(saveOfflinePack(pack, storage).ok, true);
  assert.equal(getOfflinePack(pack.routeId, storage)?.terrainSource, ignCredit);
});

test('RM-107/301: offline packs drop IGN lookalikes on build and load', () => {
  const storage = makeMemoryStorage();
  for (const terrainSource of [`${ignCredit} extra`, ignCredit.replace('December', 'November'), '© IGN BD TOPO · arbitrary']) {
    const pack = buildOfflineRoutePackage({ route: SAMPLE_ROUTE, terrainEstimate: true, terrainSource });
    assert.equal(pack.terrainSource, undefined, terrainSource);
    storage.setItem(`rocketmoto-offline-pack-v1:${pack.routeId}`, JSON.stringify({ ...pack, terrainSource }));
    assert.equal(getOfflinePack(pack.routeId, storage)?.terrainSource, undefined, terrainSource);
  }
});

test('RM-301: a one-way conflict stays with the matching download and clears on replacement', () => {
  const storage = makeMemoryStorage();
  const pack = buildOfflineRoutePackage({ route: SAMPLE_ROUTE, trackPoints: SAMPLE_ROUTE.waypoints, reversed: true });
  assert.ok(saveOfflinePack(pack, storage).ok);
  assert.equal(listOfflinePacks(storage)[0].savedReversed, true);
  assert.equal(flagReversedOneWayPack(pack, { ...storage, setItem() { throw Error('full'); } }), false);
  assert.equal(getOfflinePack(pack.routeId, storage)?.blockedOneWay, undefined);
  assert.ok(flagReversedOneWayPack(pack, storage));
  assert.ok(flagReversedOneWayPack(pack, storage));
  assert.equal(listOfflinePacks(storage)[0].blockedOneWay, true);
  assert.deepEqual(listOfflinePacks(storage)[0].trackPoints, pack.trackPoints);
  const replacement = { ...pack, savedReversed: false, trackPoints: [...pack.trackPoints].reverse() };
  assert.ok(saveOfflinePack(replacement, storage).ok);
  assert.equal(flagReversedOneWayPack(pack, storage), false);
  assert.equal(listOfflinePacks(storage)[0].blockedOneWay, undefined);
});
