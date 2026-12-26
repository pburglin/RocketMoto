import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TRIP_EXPORT_PROVENANCE_CONCURRENCY,
  TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE,
  collectUniqueActiveTripRouteIds,
  prepareOwnerTripGpxExport,
} from '../src/lib/tripExport.ts';
import {
  addRideToDay,
  buildGpxFromSharedSnapshot,
  buildSharedTripSnapshot,
  buildTripGpxXml,
  createTrip,
  updateRidePrivateNote,
  updateTripSettings,
} from '../src/lib/tripPlanner.ts';
import turkeyAegean from '../docs/catalog/turkey-aegean.json' with { type: 'json' };
import turkeyCoasts from '../docs/catalog/turkey-coasts.json' with { type: 'json' };
import turkeyHighways from '../docs/catalog/turkey-highways.json' with { type: 'json' };
import arizonaSr86 from '../docs/catalog/arizona-sr86.json' with { type: 'json' };
import arizonaSr95 from '../docs/catalog/arizona-sr95.json' with { type: 'json' };
import washingtonSr14 from '../docs/catalog/washington-sr14.json' with { type: 'json' };
import utahSr313 from '../docs/catalog/utah-sr313.json' with { type: 'json' };
import alabamaCoffee from '../docs/catalog/alabama-coffee.json' with { type: 'json' };
import connecticutMarsh from '../docs/catalog/connecticut-marsh.json' with { type: 'json' };
import connecticutNorthern from '../docs/catalog/connecticut-northern.json' with { type: 'json' };
import hawaiiWindward from '../docs/catalog/hawaii-windward.json' with { type: 'json' };
import illinoisAlton from '../docs/catalog/illinois-alton.json' with { type: 'json' };
import kansasGlacial from '../docs/catalog/kansas-glacial.json' with { type: 'json' };
import kansasPony from '../docs/catalog/kansas-pony.json' with { type: 'json' };
import kentuckyFreedom from '../docs/catalog/kentucky-freedom.json' with { type: 'json' };
import kentuckyHarlan from '../docs/catalog/kentucky-harlanky.json' with { type: 'json' };
import louisianaBoom from '../docs/catalog/louisiana-boomla.json' with { type: 'json' };
import massachusettsMohawk from '../docs/catalog/massachusetts-mohawkma.json' with { type: 'json' };
import massachusettsDrift from '../docs/catalog/massachusetts-driftma.json' with { type: 'json' };
import massachusettsAnn from '../docs/catalog/massachusetts-annma.json' with { type: 'json' };
import louisianaChicot from '../docs/catalog/louisiana-chicotla.json' with { type: 'json' };
import louisianaBayou from '../docs/catalog/louisiana-bayoula.json' with { type: 'json' };
import louisianaFrench from '../docs/catalog/louisiana-frenchla.json' with { type: 'json' };
import louisianaPoint from '../docs/catalog/louisiana-pointla.json' with { type: 'json' };
import kentuckyTenky from '../docs/catalog/kentucky-tenky.json' with { type: 'json' };
import kentuckyMusicky from '../docs/catalog/kentucky-musicky.json' with { type: 'json' };
import kentuckyRiver from '../docs/catalog/kentucky-riverky.json' with { type: 'json' };
import kansasFrontier from '../docs/catalog/kansas-frontier.json' with { type: 'json' };
import kansasRoute66 from '../docs/catalog/kansas-ks66.json' with { type: 'json' };
import indianaDunes from '../docs/catalog/indiana-dunes.json' with { type: 'json' };
import indianaValpo from '../docs/catalog/indiana-valpo.json' with { type: 'json' };
import indianaOhioRiver from '../docs/catalog/indiana-ohioin.json' with { type: 'json' };
import illinoisKankakee from '../docs/catalog/illinois-kankakee.json' with { type: 'json' };
import illinoisPeruLoop from '../docs/catalog/illinois-peruil.json' with { type: 'json' };
import illinoisOrchards from '../docs/catalog/illinois-orchards.json' with { type: 'json' };
import illinoisStarved from '../docs/catalog/illinois-starved.json' with { type: 'json' };
import illinoisRockriver from '../docs/catalog/illinois-rockriver.json' with { type: 'json' };
import idahoClearwater from '../docs/catalog/idaho-clearwater.json' with { type: 'json' };
import idahoLostTrail from '../docs/catalog/idaho-losttrail.json' with { type: 'json' };
import idahoWhiteBird from '../docs/catalog/idaho-whitebird.json' with { type: 'json' };
import hawaiiVolcano from '../docs/catalog/hawaii-volcano.json' with { type: 'json' };
import hawaiiMakapuu from '../docs/catalog/hawaii-makapuu.json' with { type: 'json' };
import hawaiiKona from '../docs/catalog/hawaii-kona.json' with { type: 'json' };
import hawaiiHamakua from '../docs/catalog/hawaii-hamakua.json' with { type: 'json' };
import connecticutBaltic from '../docs/catalog/connecticut-baltic.json' with { type: 'json' };
import connecticutKent from '../docs/catalog/connecticut-kent.json' with { type: 'json' };
import alabamaPlateau from '../docs/catalog/alabama-plateau.json' with { type: 'json' };
import alabamaGulf from '../docs/catalog/alabama-gulf.json' with { type: 'json' };
import alabamaLake from '../docs/catalog/alabama-lake.json' with { type: 'json' };
import alabamaRim from '../docs/catalog/alabama-rim.json' with { type: 'json' };
import alaskaEklutna from '../docs/catalog/alaska-eklutna.json' with { type: 'json' };
import alaskaSeward from '../docs/catalog/alaska-seward.json' with { type: 'json' };
import alaskaSterling from '../docs/catalog/alaska-sterling.json' with { type: 'json' };
import arkansasSpring from '../docs/catalog/arkansas-spring.json' with { type: 'json' };
import arizonaSr90 from '../docs/catalog/arizona-sr90.json' with { type: 'json' };
import arizonaSr92 from '../docs/catalog/arizona-sr92.json' with { type: 'json' };
import arizonaUs70 from '../docs/catalog/arizona-us70.json' with { type: 'json' };
import arizonaUs89 from '../docs/catalog/arizona-us89.json' with { type: 'json' };
import arizonaUs93South from '../docs/catalog/arizona-us93-south.json' with { type: 'json' };
import arizonaUs60West from '../docs/catalog/arizona-us60-west.json' with { type: 'json' };
import arizonaUs93 from '../docs/catalog/arizona-us93.json' with { type: 'json' };
import netherlandsOesterdam from '../docs/catalog/netherlands-oesterdam.json' with { type: 'json' };
import netherlandsLauwersmeer from '../docs/catalog/netherlands-lauwersmeer.json' with { type: 'json' };
import netherlandsMaasduinen from '../docs/catalog/netherlands-maasduinen.json' with { type: 'json' };
import netherlandsAchterhoek from '../docs/catalog/netherlands-achterhoek.json' with { type: 'json' };
import netherlandsBrabant from '../docs/catalog/netherlands-brabant.json' with { type: 'json' };
import netherlandsFlevoland from '../docs/catalog/netherlands-flevoland.json' with { type: 'json' };
import netherlandsHighways from '../docs/catalog/netherlands-highways.json' with { type: 'json' };
import netherlandsVeluweIjssel from '../docs/catalog/netherlands-veluwe-ijssel.json' with { type: 'json' };
import franceHighways from '../docs/catalog/france-highways.json' with { type: 'json' };
import nevadaSpringMountains from '../docs/catalog/nevada-spring-mountains.json' with { type: 'json' };
import moroccoHighways from '../docs/catalog/morocco-highways.json' with { type: 'json' };
import nevadaSr225 from '../docs/catalog/nevadasr225.json' with { type: 'json' };
import utahLittleCottonwood from '../docs/catalog/utah-little-cottonwood.json' with { type: 'json' };
import reverseRoads from '../src/data/reverseRoads.json' with { type: 'json' };
import { decodePolyline5, encodePolyline5 } from '../src/lib/polyline.ts';
import type { RouteProvenanceMeta } from '../src/lib/routeConfidence.ts';
import type { LatLng, RouteItem } from '../src/types.ts';

function makeRoute(
  id: string,
  title: string,
  options?: {
    waypoints?: LatLng[];
    roadCache?: RouteItem['roadCache'];
    surface?: RouteItem['surface'];
    difficulty?: RouteItem['difficulty'];
    tags?: RouteItem['tags'];
    trailVerified?: boolean;
  },
): RouteItem {
  const start = options?.waypoints?.[0] ?? { lat: 34.2, lng: -112.7 };
  const end = options?.waypoints?.[options.waypoints.length - 1] ?? { lat: 34.54, lng: -112.46 };
  const waypoints = options?.waypoints ?? [start, { lat: 34.4, lng: -112.5 }, end];
  return {
    id,
    stageNumber: '01',
    title,
    shortTitle: title,
    subtitle: '',
    region: 'Arizona',
    description: '',
    roadNotes: '',
    surface: options?.surface ?? 'paved',
    difficulty: options?.difficulty ?? 'Moderate',
    elevationGainFt: 1200,
    peakElevationFt: 5200,
    distanceKm: 55,
    durationMinutes: 60,
    waypoints,
    startPoint: waypoints[0],
    endPoint: waypoints[waypoints.length - 1],
    heroImage: '/yarnell.webp',
    heroObjectPosition: '75% 60%',
    tags: options?.tags ?? ['scenic'],
    createdBy: 'owner-1',
    createdAt: '2026-01-01T00:00:00Z',
    baseUpvotes: 0,
    baseDownvotes: 0,
    trailVerified: options?.trailVerified,
    roadCache: options?.roadCache ?? null,
  };
}

function makeRichTrack(start: LatLng, end: LatLng, extraPoints: number): LatLng[] {
  const pts: LatLng[] = [];
  const total = Math.max(2, extraPoints + 2);
  for (let i = 0; i < total; i += 1) {
    const t = i / (total - 1);
    pts.push({
      lat: Number((start.lat + (end.lat - start.lat) * t).toFixed(5)),
      lng: Number((start.lng + (end.lng - start.lng) * t).toFixed(5)),
    });
  }
  return pts;
}

test('collectUniqueActiveTripRouteIds returns deduplicated IDs in appearance order', () => {
  let trip = createTrip('Dedup Check', { dayCount: 2 });
  const d1 = trip.days[0].id;
  const d2 = trip.days[1].id;
  trip = addRideToDay(trip, d1, 'r2');
  trip = addRideToDay(trip, d1, 'r1');
  trip = addRideToDay(trip, d2, 'r2');
  trip = addRideToDay(trip, d2, 'r3');

  assert.deepEqual(collectUniqueActiveTripRouteIds(trip), ['r2', 'r1', 'r3']);
});

test('prepareOwnerTripGpxExport fetches only unique active routes, hydrates road caches in capped batches, and limits provenance concurrency', async () => {
  const routeCount = 15;
  const catalog = new Map<string, RouteItem>();
  for (let i = 0; i < routeCount; i += 1) {
    const latBase = 34.0 + i * 0.1;
    const wps = [
      { lat: latBase, lng: -112.5 },
      { lat: latBase + 0.05, lng: -112.4 },
    ];
    catalog.set(`r-${i}`, makeRoute(`r-${i}`, `Route ${i}`, { waypoints: wps }));
  }
  // Extra route in catalog that is NOT in the trip
  catalog.set('unused-route', makeRoute('unused-route', 'Unused'));

  let trip = createTrip('Batched Export', { dayCount: 2 });
  for (let i = 0; i < routeCount; i += 1) {
    const dayId = i < 8 ? trip.days[0].id : trip.days[1].id;
    trip = addRideToDay(trip, dayId, `r-${i}`);
  }
  // Repeat r-0 on day 2 to ensure deduplication
  trip = addRideToDay(trip, trip.days[1].id, 'r-0');

  const fetchedRouteIdCalls: string[][] = [];
  const cacheBatchSizes: number[] = [];
  let inFlightProvenance = 0;
  let maxInFlightProvenance = 0;
  const provenanceIds: string[] = [];

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: new Map(),
    sources: {
      loadRoutesByIds: async (ids) => {
        fetchedRouteIdCalls.push([...ids]);
        return ids.map((id) => catalog.get(id)!).filter(Boolean);
      },
      loadProvenanceMeta: async (routeId) => {
        provenanceIds.push(routeId);
        inFlightProvenance += 1;
        if (inFlightProvenance > maxInFlightProvenance) {
          maxInFlightProvenance = inFlightProvenance;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
        inFlightProvenance -= 1;
        return {};
      },
      hydrateRoadCaches: async (routes) => {
        cacheBatchSizes.push(routes.length);
        return routes.map((r) => {
          const dense = makeRichTrack(r.startPoint, r.endPoint, 4);
          return {
            ...r,
            roadCache: {
              waypoints: r.waypoints.map((p) => ({ ...p })),
              polyline: encodePolyline5(dense),
              distanceKm: r.distanceKm,
              durationMinutes: r.durationMinutes,
            },
          };
        });
      },
    },
  });

  assert.equal(result.status, 'ready');
  assert.deepEqual(fetchedRouteIdCalls.flat(), Array.from({ length: routeCount }, (_, i) => `r-${i}`));
  assert.ok(!fetchedRouteIdCalls.flat().includes('unused-route'));

  // Provenance called once per unique active route, bounded by concurrency cap
  assert.equal(provenanceIds.length, routeCount);
  assert.ok(maxInFlightProvenance <= TRIP_EXPORT_PROVENANCE_CONCURRENCY);
  assert.ok(maxInFlightProvenance >= 2);

  // Road cache hydration chunked at TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE (12 + 3)
  assert.deepEqual(cacheBatchSizes, [TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE, routeCount - TRIP_EXPORT_ROAD_CACHE_BATCH_SIZE]);
  assert.equal(result.summary.uniqueRoutes, routeCount);
  assert.equal(result.summary.totalLegs, routeCount + 1);
  assert.equal(result.summary.cachedRoadCount, routeCount + 1);
  assert.equal(result.summary.waypointEstimateCount, 0);
});

test('prepareOwnerTripGpxExport prefers validated preserved GPX > cached road > labeled estimate, preserves order/reversal, and excludes private notes by default', async () => {
  const startA = { lat: 34.1, lng: -112.7 };
  const endA = { lat: 34.2, lng: -112.6 };
  const preservedA = makeRichTrack(startA, endA, 6);
  const cachedGeomA = makeRichTrack(startA, endA, 2);

  const startB = { lat: 34.3, lng: -112.5 };
  const endB = { lat: 34.4, lng: -112.4 };
  const driftedPreservedB = [
    { lat: 34.35, lng: -112.5 }, // > 500m drift from startB
    { lat: 34.38, lng: -112.45 },
    endB,
  ];
  const cachedGeomB = makeRichTrack(startB, endB, 4);

  const startC = { lat: 34.5, lng: -112.3 };
  const endC = { lat: 34.6, lng: -112.2 };

  const routeA = makeRoute('r-a', 'Preserved GPX Route', {
    waypoints: [startA, endA],
    roadCache: {
      waypoints: [startA, endA],
      polyline: encodePolyline5(cachedGeomA),
      distanceKm: 20,
      durationMinutes: 25,
    },
  });
  const routeB = makeRoute('r-b', 'Fallback Cached Route', {
    waypoints: [startB, endB],
  });
  const routeC = makeRoute('r-c', 'Sparse Estimate Route', {
    waypoints: [startC, endC],
  });

  const existing = new Map<string, RouteItem>([
    [routeA.id, routeA],
    [routeB.id, routeB],
    [routeC.id, routeC],
  ]);

  const preservedBefore = preservedA.map((p) => ({ ...p }));
  const secretTrip = 'OWNER-SECRET-TRIP-111';
  const secretRide = 'OWNER-SECRET-RIDE-222';

  let trip = createTrip('Precedence Trip');
  trip = updateTripSettings(trip, { privateNote: secretTrip });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, routeA.id, { route: routeA, reversed: true });
  trip = updateRidePrivateNote(trip, d1, trip.days[0].rides[0].id, secretRide);
  trip = addRideToDay(trip, d1, routeB.id, { route: routeB });
  trip = addRideToDay(trip, d1, routeC.id, { route: routeC });

  const hydratedIds: string[] = [];
  const provenanceMap = new Map<string, RouteProvenanceMeta>([
    [routeA.id, { preservedTrack: preservedA, importedFromGpx: true }],
    [routeB.id, { preservedTrack: driftedPreservedB, importedFromGpx: true }],
    [routeC.id, {}],
  ]);

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    sources: {
      loadProvenanceMeta: async (id) => provenanceMap.get(id) ?? {},
      hydrateRoadCaches: async (routes) => {
        for (const r of routes) hydratedIds.push(r.id);
        return routes.map((r) =>
          r.id === routeB.id
            ? {
                ...r,
                roadCache: {
                  waypoints: r.waypoints.map((p) => ({ ...p })),
                  polyline: encodePolyline5(cachedGeomB),
                  distanceKm: 25,
                  durationMinutes: 30,
                },
              }
            : r,
        );
      },
    },
  });

  assert.equal(result.status, 'ready');
  assert.equal(result.includePrivateNotes, false);
  assert.ok(!result.xml.includes(secretTrip));
  assert.ok(!result.xml.includes(secretRide));
  // routeA already had valid preserved GPX, so only routeB and routeC needed road cache hydration
  assert.deepEqual(hydratedIds, [routeB.id, routeC.id]);
  // Original preserved GPX array was not mutated by reversal
  assert.deepEqual(preservedA, preservedBefore);

  assert.equal(result.summary.preservedGpxCount, 1);
  assert.equal(result.summary.cachedRoadCount, 1);
  assert.equal(result.summary.waypointEstimateCount, 1);
  assert.ok(result.warnings.some((w) => /drifted preserved GPX/i.test(w)));

  const trkBlocks = result.xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 3);

  // Leg 1: preserved GPX reversed (8 pts)
  const trk1Pts = [...trkBlocks[0].matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
  assert.equal(trk1Pts.length, preservedA.length);
  assert.deepEqual(trk1Pts[0], endA);
  assert.deepEqual(trk1Pts[trk1Pts.length - 1], startA);
  assert.ok(trkBlocks[0].includes('Preserved original GPX track.'));
  assert.ok(!trkBlocks[0].includes('(Waypoint estimate)'));

  // Leg 2: invalid preserved GPX fell back to hydrated cached road (6 pts)
  const trk2Pts = [...trkBlocks[1].matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
  assert.equal(trk2Pts.length, cachedGeomB.length);
  assert.ok(!trkBlocks[1].includes('(Waypoint estimate)'));

  // Leg 3: labeled sparse waypoint estimate (2 pts)
  const trk3Pts = trkBlocks[2].match(/<trkpt /g) ?? [];
  assert.equal(trk3Pts.length, 2);
  assert.ok(trkBlocks[2].includes('(Waypoint estimate)'));
  assert.match(trkBlocks[2], /Estimated sparse waypoint track/);

  // Explicit opt-in includes private notes
  const optIn = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    includePrivateNotes: true,
    sources: {
      loadProvenanceMeta: async (id) => provenanceMap.get(id) ?? {},
    },
  });
  assert.equal(optIn.status, 'ready');
  assert.equal(optIn.includePrivateNotes, true);
  assert.ok(optIn.xml.includes(secretTrip));
  assert.ok(optIn.xml.includes(secretRide));
});

test('prepareOwnerTripGpxExport refuses silent omissions for missing routes or invalid geometry and never connects missing legs', async () => {
  const r1 = makeRoute('r-1', 'Present Start');
  const r3 = makeRoute('r-3', 'Present End', {
    waypoints: [
      { lat: 34.6, lng: -112.1 },
      { lat: 34.7, lng: -112.0 },
    ],
  });
  const routesById = new Map<string, RouteItem>([
    [r1.id, r1],
    [r3.id, r3],
  ]);

  let trip = createTrip('Gap Trip');
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, 'r-1', { route: r1 });
  trip = addRideToDay(trip, d1, 'r-missing');
  trip = addRideToDay(trip, d1, 'r-3', { route: r3 });

  const res = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: routesById,
    sources: {
      loadRoutesByIds: async () => [],
    },
  });
  assert.equal(res.status, 'incomplete');
  assert.equal(res.reason, 'missing_legs');
  assert.deepEqual(res.missingRouteIds, ['r-missing']);
  assert.equal(res.missingLegs.length, 1);
  assert.equal(res.missingLegs[0].rideIndex, 2);

  // Strict buildTripGpxXml also refuses silent omissions
  assert.throws(() => buildTripGpxXml(trip, routesById, { strict: true }), /Missing route/);

  // Non-strict buildTripGpxXml never draws a connector <rte> across the missing middle leg
  const nonStrictXml = buildTripGpxXml(trip, routesById);
  assert.ok(!nonStrictXml.includes('<rte>'));

  // Public share snapshot never hydrates and stays a labeled sparse estimate
  const snap = buildSharedTripSnapshot(trip, routesById);
  const sharedGpx = buildGpxFromSharedSnapshot(snap);
  assert.ok(!sharedGpx.includes('<rte>'));
  assert.ok(sharedGpx.includes('(Waypoint estimate)'));
});

test('prepareOwnerTripGpxExport stops immediately when aborted or stale guard flips', async () => {
  const routes = Array.from({ length: 15 }, (_, i) =>
    makeRoute(`r-${i}`, `Route ${i}`, {
      waypoints: [
        { lat: 34.0 + i * 0.05, lng: -112.5 },
        { lat: 34.02 + i * 0.05, lng: -112.48 },
      ],
    }),
  );
  const existing = new Map(routes.map((r) => [r.id, r]));
  let trip = createTrip('Abort Test');
  for (const r of routes) {
    trip = addRideToDay(trip, trip.days[0].id, r.id, { route: r });
  }

  let current = true;
  let cacheBatchesStarted = 0;

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    isCurrent: () => current,
    sources: {
      hydrateRoadCaches: async (batch) => {
        cacheBatchesStarted += 1;
        // Simulate trip/account/consent change mid-export
        current = false;
        return [...batch];
      },
    },
  });

  assert.equal(result.status, 'cancelled');
  assert.equal(cacheBatchesStarted, 1);

  const controller = new AbortController();
  controller.abort();
  const preAborted = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: existing,
    signal: controller.signal,
  });
  assert.equal(preAborted.status, 'cancelled');
});

function parseTrackPoints(trkBlock: string): LatLng[] {
  return [...trkBlock.matchAll(/<trkpt lat="([^"]+)" lon="([^"]+)" \/>/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
}

function parseRoutePoints(rteBlock: string): LatLng[] {
  return [...rteBlock.matchAll(/<rtept lat="([^"]+)" lon="([^"]+)"/g)].map((m) => ({
    lat: Number(m[1]),
    lng: Number(m[2]),
  }));
}

function toFixedPt(pt: LatLng): LatLng {
  return { lat: Number(pt.lat.toFixed(6)), lng: Number(pt.lng.toFixed(6)) };
}

const catalogDrafts = [
  ...turkeyAegean,
  ...turkeyCoasts,
  ...turkeyHighways,
  ...arizonaSr86,
  ...arizonaSr95,
  ...washingtonSr14,
  ...utahSr313,
  ...alabamaCoffee,
  ...connecticutMarsh,
  ...connecticutNorthern,
  ...hawaiiWindward,
  ...illinoisAlton,
  ...kansasGlacial,
  ...kansasPony,
  ...kentuckyFreedom,
  ...kentuckyHarlan,
  ...louisianaBoom,
  ...massachusettsMohawk,
  ...massachusettsDrift,
  ...massachusettsAnn,
  ...louisianaChicot,
  ...louisianaBayou,
  ...louisianaFrench,
  ...louisianaPoint,
  ...kentuckyTenky,
  ...kentuckyMusicky,
  ...kentuckyRiver,
  ...kansasFrontier,
  ...kansasRoute66,
  ...indianaDunes,
  ...indianaValpo,
  ...indianaOhioRiver,
  ...illinoisKankakee,
  ...illinoisPeruLoop,
  ...illinoisOrchards,
  ...illinoisStarved,
  ...illinoisRockriver,
  ...idahoClearwater,
  ...idahoLostTrail,
  ...idahoWhiteBird,
  ...hawaiiVolcano,
  ...hawaiiMakapuu,
  ...hawaiiKona,
  ...hawaiiHamakua,
  ...connecticutBaltic,
  ...connecticutKent,
  ...alabamaPlateau,
  ...alabamaGulf,
  ...alabamaLake,
  ...alabamaRim,
  ...alaskaEklutna,
  ...alaskaSeward,
  ...alaskaSterling,
  ...arkansasSpring,
  ...arizonaSr90,
  ...arizonaSr92,
  ...arizonaUs70,
  ...arizonaUs89,
  ...arizonaUs93South,
  ...arizonaUs60West,
  ...arizonaUs93,
  ...netherlandsOesterdam,
  ...netherlandsLauwersmeer,
  ...netherlandsMaasduinen,
  ...netherlandsAchterhoek,
  ...netherlandsBrabant,
  ...netherlandsFlevoland,
  ...netherlandsHighways,
  ...netherlandsVeluweIjssel,
  ...franceHighways,
  ...nevadaSpringMountains,
  ...moroccoHighways,
  ...nevadaSr225,
  ...utahLittleCottonwood,
];

const REQUIRED_REVERSE_TITLES = [
  'Ayvalık to Cunda via Lale Island',
  'Kuşadası to Güzelçamlı via Davutlar',
  'Alanya east coast to Anamur',
  'Anamur to Silifke via Aydıncık',
  'Sinop to the Samsun coast via Bafra',
  'Gökova plain to the Fethiye approach',
  'Safranbolu to Kastamonu via Araç',
  'Urla area to Çeşme',
  arizonaSr86[0].title,
  arizonaSr95[0].title,
  washingtonSr14[0].title,
  utahSr313[0].title,
  alabamaCoffee[0].title,
  connecticutMarsh[0].title,
  connecticutNorthern[0].title,
  hawaiiWindward[0].title,
  illinoisAlton[0].title,
  kansasGlacial[0].title,
  kansasPony[0].title,
  kentuckyFreedom[0].title,
  kentuckyHarlan[0].title,
  louisianaBoom[0].title,
  massachusettsMohawk[0].title,
  massachusettsDrift[0].title,
  massachusettsAnn[0].title,
  louisianaChicot[0].title,
  louisianaBayou[0].title,
  louisianaFrench[0].title,
  louisianaPoint[0].title,
  kentuckyTenky[0].title,
  kentuckyMusicky[0].title,
  kentuckyRiver[0].title,
  kansasFrontier[0].title,
  kansasRoute66[0].title,
  indianaDunes[0].title,
  indianaValpo[0].title,
  indianaOhioRiver[0].title,
  illinoisKankakee[0].title,
  illinoisPeruLoop[0].title,
  illinoisOrchards[0].title,
  illinoisStarved[0].title,
  illinoisRockriver[0].title,
  idahoClearwater[0].title,
  idahoLostTrail[0].title,
  idahoWhiteBird[0].title,
  hawaiiVolcano[0].title,
  hawaiiMakapuu[0].title,
  hawaiiKona[0].title,
  hawaiiHamakua[0].title,
  connecticutBaltic[0].title,
  connecticutKent[0].title,
  alabamaPlateau[0].title,
  alabamaGulf[0].title,
  alabamaLake[0].title,
  alabamaRim[0].title,
  alaskaEklutna[0].title,
  alaskaSeward[0].title,
  alaskaSterling[0].title,
  arkansasSpring[0].title,
  arizonaSr90[0].title,
  arizonaSr92[0].title,
  arizonaUs70[0].title,
  arizonaUs89[0].title,
  'Brenda to the Wickenburg approach on US 60',
  'Black Canyon to the Kingman approach on US 93',
  'Wikieup to Burro Creek on US 93',
  'Joshua Forest to Wickenburg on US 93',
  netherlandsOesterdam[0].title,
  netherlandsLauwersmeer[0].title,
  netherlandsMaasduinen[0].title,
  netherlandsAchterhoek[0].title,
  ...netherlandsBrabant.map(row => row.title),
  ...netherlandsFlevoland.map(row => row.title),
  netherlandsHighways[0].title,
  netherlandsHighways[1].title,
  netherlandsHighways[2].title,
  ...netherlandsVeluweIjssel.map(row => row.title),
  ...franceHighways.map(row => row.title),
  'Lee Canyon Road',
  'Taliouine to Tazenakht',
  'Middle Atlas via Timahdite',
  'Strait coast to Ksar es-Seghir',
  nevadaSr225[0].title,
  utahLittleCottonwood[0].title,
];

function makeCatalogRoute(id: string, title: string): RouteItem {
  const draft = catalogDrafts.find((row) => row.title === title);
  assert.ok(draft, `Missing catalog draft for ${title}`);
  const waypoints = draft.details.waypoints.map((p) => ({ lat: p.lat, lng: p.lng }));
  return {
    ...makeRoute(id, draft.title, {
      waypoints,
      surface: draft.surface as RouteItem['surface'],
      difficulty: draft.difficulty as RouteItem['difficulty'],
      tags: draft.tags as RouteItem['tags'],
      roadCache: {
        waypoints: waypoints.map((p) => ({ ...p })),
        polyline: draft.roadCache.polyline,
        distanceKm: draft.roadCache.distanceKm,
        durationMinutes: draft.roadCache.durationMinutes,
      },
    }),
    distanceKm: draft.distanceKm,
    durationMinutes: draft.durationMinutes,
  };
}

test('RM-003/301: owner GPX async export uses all verified reverseRoads entries without mutation', async () => {
  assert.equal(new Set(reverseRoads.map((entry) => entry.title)).size, reverseRoads.length);
  for (const title of REQUIRED_REVERSE_TITLES) {
    assert.ok(
      reverseRoads.some((entry) => entry.title === title),
      `Missing reverseRoads entry: ${title}`,
    );
  }
  for (const [idx, entry] of reverseRoads.entries()) {
    const route = makeCatalogRoute(`rev-${idx}`, entry.title);
    const snapshotBefore = structuredClone(route);
    const expectedForward = decodePolyline5(route.roadCache!.polyline).map(toFixedPt);
    const expectedReverse = decodePolyline5(entry.reverse.polyline).map(toFixedPt);

    let trip = createTrip(`REV ${entry.title}`);
    const d1 = trip.days[0].id;
    trip = addRideToDay(trip, d1, route.id, { route });
    trip = addRideToDay(trip, d1, route.id, { route, reversed: true });

    const result = await prepareOwnerTripGpxExport({
      trip,
      existingRoutesById: new Map([[route.id, route]]),
    });

    assert.equal(result.status, 'ready', entry.title);
    assert.deepEqual(result.summary, {
      totalLegs: 2,
      uniqueRoutes: 1,
      preservedGpxCount: 0,
      cachedRoadCount: 2,
      waypointEstimateCount: 0,
    });

    const trkBlocks = result.xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
    assert.equal(trkBlocks.length, 2, entry.title);
    assert.deepEqual(parseTrackPoints(trkBlocks[0]), expectedForward, `${entry.title} forward`);
    assert.deepEqual(parseTrackPoints(trkBlocks[1]), expectedReverse, `${entry.title} reverse`);
    assert.deepEqual(route, snapshotBefore, `${entry.title} mutated`);
  }
});

test('RM-003/301: mixed forward/reverse Turkish trip keeps connector endpoints aligned and excludes private notes', async () => {
  const firstEntry = reverseRoads.find((row) => row.title === 'Alanya east coast to Anamur');
  const secondEntry = reverseRoads.find((row) => row.title === 'Anamur to Silifke via Aydıncık');
  assert.ok(firstEntry, 'Missing Alanya east coast to Anamur reverseRoads entry');
  assert.ok(secondEntry, 'Missing Anamur to Silifke via Aydıncık reverseRoads entry');
  const first = makeCatalogRoute('tr-alanya', firstEntry.title);
  const second = makeCatalogRoute('tr-anamur', secondEntry.title);
  const expectedFirstFwd = decodePolyline5(first.roadCache!.polyline).map(toFixedPt);
  const expectedFirstRev = decodePolyline5(firstEntry.reverse.polyline).map(toFixedPt);
  const expectedSecondRev = decodePolyline5(secondEntry.reverse.polyline).map(toFixedPt);
  const secretTrip = 'TR-PRIVATE-TRIP-001';
  const secretRide = 'TR-PRIVATE-RIDE-002';

  let trip = updateTripSettings(createTrip('Turkish Coast Mixed'), { privateNote: secretTrip });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, first.id, { route: first });
  trip = addRideToDay(trip, d1, first.id, { route: first, reversed: true });
  trip = updateRidePrivateNote(trip, d1, trip.days[0].rides[1].id, secretRide);
  trip = addRideToDay(trip, d1, second.id, { route: second, reversed: true });

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: new Map([
      [first.id, first],
      [second.id, second],
    ]),
  });

  assert.equal(result.status, 'ready');
  assert.equal(result.includePrivateNotes, false);
  assert.ok(!result.xml.includes(secretTrip));
  assert.ok(!result.xml.includes(secretRide));
  assert.deepEqual(result.summary, {
    totalLegs: 3,
    uniqueRoutes: 2,
    preservedGpxCount: 0,
    cachedRoadCount: 3,
    waypointEstimateCount: 0,
  });

  const trkBlocks = result.xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 3);
  assert.deepEqual(parseTrackPoints(trkBlocks[0]), expectedFirstFwd);
  assert.deepEqual(parseTrackPoints(trkBlocks[1]), expectedFirstRev);
  assert.deepEqual(parseTrackPoints(trkBlocks[2]), expectedSecondRev);

  const rteBlocks = result.xml.match(/<rte>[\s\S]*?<\/rte>/g) ?? [];
  assert.equal(rteBlocks.length, 1);
  assert.deepEqual(parseRoutePoints(rteBlocks[0]), [
    expectedFirstRev[expectedFirstRev.length - 1],
    expectedSecondRev[0],
  ]);
});

test('RM-003/301: changed digest falls back to reversed forward geometry and one-way guards block reversed export', async () => {
  const entry = reverseRoads.find((row) => row.title === 'Alanya east coast to Anamur');
  assert.ok(entry, 'Missing Alanya east coast to Anamur reverseRoads entry');
  const base = makeCatalogRoute('tr-digest', entry.title);
  const alteredGeom = decodePolyline5(base.roadCache!.polyline).map((pt, idx) =>
    idx === 3 ? { lat: Number((pt.lat + 0.0005).toFixed(5)), lng: pt.lng } : { ...pt },
  );
  const alteredRoute: RouteItem = {
    ...base,
    roadCache: {
      ...base.roadCache!,
      polyline: encodePolyline5(alteredGeom),
    },
  };
  const reverseEntryPts = decodePolyline5(entry.reverse.polyline).map(toFixedPt);

  let trip = createTrip('Digest Guard');
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, alteredRoute.id, { route: alteredRoute, reversed: true });

  const fallback = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: new Map([[alteredRoute.id, alteredRoute]]),
  });
  assert.equal(fallback.status, 'ready');
  const trkBlocks = fallback.xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 1);
  const exportedPts = parseTrackPoints(trkBlocks[0]);
  assert.deepEqual(exportedPts, [...alteredGeom].reverse().map(toFixedPt));
  assert.notDeepEqual(exportedPts, reverseEntryPts);

  const oneWayRoute: RouteItem = { ...base, direction: 'one_way' };
  await assert.rejects(
    () =>
      prepareOwnerTripGpxExport({
        trip,
        existingRoutesById: new Map([[oneWayRoute.id, oneWayRoute]]),
      }),
    /one.way/i,
  );
  await assert.rejects(
    () =>
      prepareOwnerTripGpxExport({
        trip,
        existingRoutesById: new Map([[base.id, base]]),
        sources: {
          loadProvenanceMeta: async () => ({ direction: 'one_way' }),
        },
      }),
    /one.way/i,
  );
});

test('RM-003/301: owner GPX includes XML-escaped public technicalSections with hostname only and no private fields', async () => {
  const route = makeRoute('r-tech', 'Tech Pass');
  const sourceUrl = 'https://example.org/roads/pass?token=secret-query#frag';
  const secretNote = 'PRIVATE-TECH-RIDE-NOTE-999';

  let trip = updateTripSettings(createTrip('Tech Notes Trip'), { privateNote: 'PRIVATE-TRIP-NOTE-888' });
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, route.id, { route });
  trip = updateRidePrivateNote(trip, d1, trip.days[0].rides[0].id, secretNote);

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: new Map([[route.id, route]]),
    sources: {
      loadProvenanceMeta: async () => ({
        sources: [sourceUrl],
        technicalSourceUrl: sourceUrl,
        technicalSections: [
          {
            id: 'sec-1',
            label: 'Tunnel & <Switchbacks>',
            milepost: 'MP 4 & 5',
            description: 'Narrow "lane" > 10% grade https://hidden.example/secret',
            difficulty: 'Technical',
          },
        ],
      }),
    },
  });

  assert.equal(result.status, 'ready');
  assert.ok(!result.xml.includes(secretNote));
  assert.ok(!result.xml.includes('PRIVATE-TRIP-NOTE-888'));
  const descMatch = result.xml.match(/<trk>[\s\S]*?<desc>([^<]*)<\/desc>[\s\S]*?<\/trk>/);
  assert.ok(descMatch, 'Expected <trk><desc> element');
  const desc = descMatch[1];
  assert.match(desc, /Technical section:/);
  assert.ok(desc.includes('Tunnel &amp; &lt;Switchbacks&gt;'));
  assert.ok(desc.includes('Milepost: MP 4 &amp; 5'));
  assert.ok(desc.includes('Narrow &quot;lane&quot; &gt; 10% grade'));
  assert.ok(desc.includes('Source: example.org'));
  assert.ok(!desc.includes('/roads/pass'));
  assert.ok(!desc.includes('token=secret-query'));
  assert.ok(!desc.includes('https://'));
  assert.ok(!desc.includes('hidden.example'));
});

test('RM-003/302: personal export warns on a saved trail bypass, preserves reversed points and keeps shares sparse', async () => {
  const route = makeRoute('trail', 'Trail', { surface: 'gravel', tags: ['dirt'], trailVerified: true });
  const bypass = [route.startPoint, { lat: 34.35, lng: -112.66 }, route.endPoint];
  route.roadCache = { waypoints: route.waypoints, polyline: encodePolyline5(bypass), distanceKm: 45, durationMinutes: 65 };
  const routes = new Map([[route.id, route]]);
  let trip = createTrip('Test');
  trip = addRideToDay(trip, trip.days[0].id, route.id, { route, reversed: true });
  trip = updateRidePrivateNote(trip, trip.days[0].id, trip.days[0].rides[0].id, 'Private ride note');
  const result = await prepareOwnerTripGpxExport({ trip, existingRoutesById: routes });
  assert.equal(result.status, 'ready');
  assert.ok(result.warnings.some(w => /Day 1, ride 1.*Waypoint mismatch/.test(w)));
  assert.match(result.xml, /Waypoint mismatch.*Unverified track/);
  assert.match(result.xml, /<trkpt lat="34.540000"[^]*<trkpt lat="34.350000" lon="-112.660000"[^]*<trkpt lat="34.200000"/);
  assert.doesNotMatch(result.xml, /Private ride note|Waypoint estimate/);
  const shared = buildGpxFromSharedSnapshot(buildSharedTripSnapshot(trip, routes));
  assert.match(shared, /Waypoint estimate/);
  assert.doesNotMatch(shared, /Private ride note|-112.660000|Waypoint mismatch/);
  const original = buildTripGpxXml(trip, routes, {
    provenanceByRouteId: new Map([[route.id, { preservedTrack: route.waypoints }]]),
  });
  assert.match(original, /Preserved original GPX track/);
  assert.doesNotMatch(original, /Waypoint mismatch|-112.660000/);
});

test('RM-001: owner GPX export covers Globe to Thatcher on US 70 in both directions', async () => {
  const title = 'Globe to Thatcher on US 70';
  const entry = reverseRoads.find((row) => row.title === title);
  assert.ok(entry, `Missing reverseRoads entry: ${title}`);
  const route = makeCatalogRoute('az-us70', title);
  let trip = createTrip('US 70 GPX');
  const d1 = trip.days[0].id;
  trip = addRideToDay(trip, d1, route.id, { route });
  trip = addRideToDay(trip, d1, route.id, { route, reversed: true });

  const result = await prepareOwnerTripGpxExport({
    trip,
    existingRoutesById: new Map([[route.id, route]]),
  });

  assert.equal(result.status, 'ready');
  const trkBlocks = result.xml.match(/<trk>[\s\S]*?<\/trk>/g) ?? [];
  assert.equal(trkBlocks.length, 2);
  const forwardPts = parseTrackPoints(trkBlocks[0]);
  const reversePts = parseTrackPoints(trkBlocks[1]);
  assert.equal(forwardPts.length, 1197);
  assert.equal(reversePts.length, 1187);
  assert.deepEqual(forwardPts, decodePolyline5(route.roadCache!.polyline).map(toFixedPt));
  assert.deepEqual(reversePts, decodePolyline5(entry.reverse.polyline).map(toFixedPt));
});
