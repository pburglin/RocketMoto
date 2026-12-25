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
  getOfflinePack,
  getOfflineStorageSummary,
  listOfflinePacks,
  saveOfflinePack,
} from '../src/lib/offlinePacks.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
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
      assert.match(note.details, /only the unpaved section beyond the end of pavement, half a mile past Shannon Campground/);
      assert.doesNotMatch(note.details, /North Rim|May 15/);
    }
  }
});
