import test from 'node:test';
import assert from 'node:assert/strict';
import turkeyCoasts from '../docs/catalog/turkey-coasts.json' with { type: 'json' };
import { haversineKm, polylineDistanceKm } from '../src/lib/geo.ts';
import { decodePolyline5 } from '../src/lib/polyline.ts';
import { resolveReverseRoad } from '../src/lib/reverseRoad.ts';
import type { RoadRouteResult } from '../src/lib/routing.ts';
import { assessTrackAlignment } from '../src/lib/trackAlignment.ts';
import type { LatLng, RouteItem } from '../src/types.ts';

const firstDraft = turkeyCoasts[0];

function makeForwardFixture(): {
  route: Pick<RouteItem, 'title' | 'waypoints' | 'direction'>;
  road: RoadRouteResult;
} {
  const waypoints: LatLng[] = firstDraft.details.waypoints.map((p) => ({ lat: p.lat, lng: p.lng }));
  const geometry = decodePolyline5(firstDraft.roadCache.polyline);
  assert.ok(geometry.length >= 2, 'Expected valid decoded forward geometry');
  return {
    route: {
      title: firstDraft.title,
      waypoints,
      direction: 'either',
    },
    road: {
      geometry,
      distanceKm: firstDraft.roadCache.distanceKm,
      durationMinutes: firstDraft.roadCache.durationMinutes,
      provider: 'OSRM',
    },
  };
}

test('RM-003: resolves verified reverse road for Alanya east coast to Anamur', async () => {
  const { route, road } = makeForwardFixture();
  const result = await resolveReverseRoad(route, road, {});
  assert.ok(result, 'Expected verified reverse road for turkey-coasts first draft');
  assert.equal(result.road.provider, 'OSRM');
  assert.ok(result.waypoints.length >= 2);
  assert.ok(result.road.geometry.length >= 2);

  const forwardStart = route.waypoints[0];
  const forwardEnd = route.waypoints[route.waypoints.length - 1];
  const reverseStart = result.waypoints[0];
  const reverseEnd = result.waypoints[result.waypoints.length - 1];
  const reverseGeomStart = result.road.geometry[0];
  const reverseGeomEnd = result.road.geometry[result.road.geometry.length - 1];

  assert.ok(haversineKm(reverseStart, forwardEnd) * 1000 <= 60);
  assert.ok(haversineKm(reverseEnd, forwardStart) * 1000 <= 60);
  assert.ok(haversineKm(reverseGeomStart, forwardEnd) * 1000 <= 60);
  assert.ok(haversineKm(reverseGeomEnd, forwardStart) * 1000 <= 60);

  const lengthDiffRatio = Math.abs(result.road.distanceKm - road.distanceKm) / road.distanceKm;
  assert.ok(lengthDiffRatio <= 0.02, `Reverse distance drift ${lengthDiffRatio} exceeded 2%`);

  const decodedDiffRatio =
    Math.abs(polylineDistanceKm(result.road.geometry) - road.distanceKm) / road.distanceKm;
  assert.ok(decodedDiffRatio <= 0.02, `Decoded reverse polyline drift ${decodedDiffRatio} exceeded 2%`);

  assert.equal(assessTrackAlignment(result.waypoints, result.road.geometry).aligned, true);
});

test('RM-003: returns fresh arrays without leaking shared mutable state', async () => {
  const { route, road } = makeForwardFixture();
  const first = await resolveReverseRoad(route, road, {});
  assert.ok(first);
  const savedLat = first.waypoints[0].lat;
  const savedGeomLat = first.road.geometry[0].lat;

  first.waypoints[0].lat = 0;
  first.waypoints.push({ lat: 1, lng: 1 });
  first.road.geometry[0].lat = 0;
  first.road.geometry.push({ lat: 1, lng: 1 });

  const second = await resolveReverseRoad(route, road, {});
  assert.ok(second);
  assert.equal(second.waypoints[0].lat, savedLat);
  assert.equal(second.road.geometry[0].lat, savedGeomLat);
  assert.notEqual(second.waypoints.length, first.waypoints.length);
  assert.notEqual(second.road.geometry.length, first.road.geometry.length);
});

test('RM-003: fails closed on missing road, title, pins, or digest mismatch', async () => {
  const { route, road } = makeForwardFixture();

  assert.equal(await resolveReverseRoad(route, null, {}), null);
  assert.equal(await resolveReverseRoad({ ...route, title: `${route.title} (edited)` }, road, {}), null);

  const shiftedWaypoints = route.waypoints.map((p, idx) =>
    idx === 1 ? { lat: p.lat + 0.001, lng: p.lng } : { ...p },
  );
  assert.equal(await resolveReverseRoad({ ...route, waypoints: shiftedWaypoints }, road, {}), null);

  const reversedWaypoints = [...route.waypoints].reverse();
  assert.equal(await resolveReverseRoad({ ...route, waypoints: reversedWaypoints }, road, {}), null);

  const alteredGeometry = road.geometry.map((p, idx) =>
    idx === 2 ? { lat: p.lat + 0.001, lng: p.lng } : { ...p },
  );
  assert.equal(await resolveReverseRoad(route, { ...road, geometry: alteredGeometry }, {}), null);
});

test('RM-003: fails closed on one-way markers or imported/preserved tracks', async () => {
  const { route, road } = makeForwardFixture();

  assert.equal(await resolveReverseRoad({ ...route, direction: 'one_way' }, road, {}), null);
  assert.equal(await resolveReverseRoad(route, road, { direction: 'one_way' }), null);
  assert.equal(await resolveReverseRoad(route, road, { importedFromGpx: true }), null);
  assert.equal(
    await resolveReverseRoad(route, road, { preservedTrack: road.geometry.slice(0, 2) }),
    null,
  );
});

test('RM-003: guards pre-aborted signal, in-flight abort, and crypto errors', async (t) => {
  const { route, road } = makeForwardFixture();

  assert.equal(await resolveReverseRoad(route, road, {}, AbortSignal.abort()), null);

  const originalDigest = globalThis.crypto.subtle.digest.bind(globalThis.crypto.subtle);
  const controller = new AbortController();
  const abortMock = t.mock.method(
    globalThis.crypto.subtle,
    'digest',
    async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
      const digest = await originalDigest(algorithm, data);
      controller.abort();
      return digest;
    },
  );
  assert.equal(await resolveReverseRoad(route, road, {}, controller.signal), null);
  abortMock.mock.restore();

  t.mock.method(globalThis.crypto.subtle, 'digest', async () => {
    throw new Error('crypto unavailable');
  });
  assert.equal(await resolveReverseRoad(route, road, {}), null);
});

test('each reverse catalog entry resolves only for the matching forward route and pins', async () => {
  const [
    { default: turkeyAegean },
    { default: highways },
    { default: arizonaSr86 },
    { default: arizonaSr95 },
    { default: washingtonSr14 },
    { default: utahSr313 },
    { default: alabamaCoffee },
    { default: connecticutMarsh },
    { default: connecticutNorthern },
    { default: hawaiiWindward },
    { default: illinoisAlton },
    { default: kansasGlacial },
    { default: kansasPony },
    { default: kentuckyFreedom },
    { default: kentuckyHarlan },
    { default: louisianaBoom },
    { default: massachusettsMohawk },
    { default: massachusettsDrift },
    { default: massachusettsAnn },
    { default: louisianaChicot },
    { default: louisianaBayou },
    { default: louisianaFrench },
    { default: louisianaPoint },
    { default: kentuckyTenky },
    { default: kentuckyMusicky },
    { default: kentuckyRiver },
    { default: kansasFrontier },
    { default: kansasRoute66 },
    { default: indianaDunes },
    { default: indianaValpo },
    { default: indianaOhioRiver },
    { default: illinoisKankakee },
    { default: illinoisPeruLoop },
    { default: illinoisOrchards },
    { default: illinoisStarved },
    { default: illinoisRockriver },
    { default: idahoClearwater },
    { default: idahoLostTrail },
    { default: idahoWhiteBird },
    { default: hawaiiVolcano },
    { default: hawaiiMakapuu },
    { default: hawaiiKona },
    { default: hawaiiHamakua },
    { default: connecticutBaltic },
    { default: connecticutKent },
    { default: alabamaPlateau },
    { default: alabamaGulf },
    { default: alabamaLake },
    { default: alabamaRim },
    { default: alaskaEklutna },
    { default: alaskaSeward },
    { default: alaskaSterling },
    { default: arkansasSpring },
    { default: arizonaSr90 },
    { default: arizonaSr92 },
    { default: arizonaUs70 },
    { default: arizonaUs89 },
    { default: arizonaUs93South },
    { default: arizonaUs60West },
    { default: arizonaUs93 },
    { default: netherlandsOesterdam },
    { default: netherlandsLauwersmeer },
    { default: netherlandsMaasduinen },
    { default: netherlandsAchterhoek },
    { default: netherlandsBrabant },
    { default: netherlandsFlevoland },
    { default: netherlandsHighways },
    { default: netherlandsVeluweIjssel },
    { default: franceHighways },
    { default: nevadaSpringMountains },
    { default: moroccoHighways },
    { default: nevadaSr225 },
    { default: utahLittleCottonwood },
    { default: entries },
  ] = await Promise.all([
    import('../docs/catalog/turkey-aegean.json', { with: { type: 'json' } }),
    import('../docs/catalog/turkey-highways.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-sr86.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-sr95.json', { with: { type: 'json' } }),
    import('../docs/catalog/washington-sr14.json', { with: { type: 'json' } }),
    import('../docs/catalog/utah-sr313.json', { with: { type: 'json' } }),
    import('../docs/catalog/alabama-coffee.json', { with: { type: 'json' } }),
    import('../docs/catalog/connecticut-marsh.json', { with: { type: 'json' } }),
    import('../docs/catalog/connecticut-northern.json', { with: { type: 'json' } }),
    import('../docs/catalog/hawaii-windward.json', { with: { type: 'json' } }),
    import('../docs/catalog/illinois-alton.json', { with: { type: 'json' } }),
    import('../docs/catalog/kansas-glacial.json', { with: { type: 'json' } }),
    import('../docs/catalog/kansas-pony.json', { with: { type: 'json' } }),
    import('../docs/catalog/kentucky-freedom.json', { with: { type: 'json' } }),
    import('../docs/catalog/kentucky-harlanky.json', { with: { type: 'json' } }),
    import('../docs/catalog/louisiana-boomla.json', { with: { type: 'json' } }),
    import('../docs/catalog/massachusetts-mohawkma.json', { with: { type: 'json' } }),
    import('../docs/catalog/massachusetts-driftma.json', { with: { type: 'json' } }),
    import('../docs/catalog/massachusetts-annma.json', { with: { type: 'json' } }),
    import('../docs/catalog/louisiana-chicotla.json', { with: { type: 'json' } }),
    import('../docs/catalog/louisiana-bayoula.json', { with: { type: 'json' } }),
    import('../docs/catalog/louisiana-frenchla.json', { with: { type: 'json' } }),
    import('../docs/catalog/louisiana-pointla.json', { with: { type: 'json' } }),
    import('../docs/catalog/kentucky-tenky.json', { with: { type: 'json' } }),
    import('../docs/catalog/kentucky-musicky.json', { with: { type: 'json' } }),
    import('../docs/catalog/kentucky-riverky.json', { with: { type: 'json' } }),
    import('../docs/catalog/kansas-frontier.json', { with: { type: 'json' } }),
    import('../docs/catalog/kansas-ks66.json', { with: { type: 'json' } }),
    import('../docs/catalog/indiana-dunes.json', { with: { type: 'json' } }),
    import('../docs/catalog/indiana-valpo.json', { with: { type: 'json' } }),
    import('../docs/catalog/indiana-ohioin.json', { with: { type: 'json' } }),
    import('../docs/catalog/illinois-kankakee.json', { with: { type: 'json' } }),
    import('../docs/catalog/illinois-peruil.json', { with: { type: 'json' } }),
    import('../docs/catalog/illinois-orchards.json', { with: { type: 'json' } }),
    import('../docs/catalog/illinois-starved.json', { with: { type: 'json' } }),
    import('../docs/catalog/illinois-rockriver.json', { with: { type: 'json' } }),
    import('../docs/catalog/idaho-clearwater.json', { with: { type: 'json' } }),
    import('../docs/catalog/idaho-losttrail.json', { with: { type: 'json' } }),
    import('../docs/catalog/idaho-whitebird.json', { with: { type: 'json' } }),
    import('../docs/catalog/hawaii-volcano.json', { with: { type: 'json' } }),
    import('../docs/catalog/hawaii-makapuu.json', { with: { type: 'json' } }),
    import('../docs/catalog/hawaii-kona.json', { with: { type: 'json' } }),
    import('../docs/catalog/hawaii-hamakua.json', { with: { type: 'json' } }),
    import('../docs/catalog/connecticut-baltic.json', { with: { type: 'json' } }),
    import('../docs/catalog/connecticut-kent.json', { with: { type: 'json' } }),
    import('../docs/catalog/alabama-plateau.json', { with: { type: 'json' } }),
    import('../docs/catalog/alabama-gulf.json', { with: { type: 'json' } }),
    import('../docs/catalog/alabama-lake.json', { with: { type: 'json' } }),
    import('../docs/catalog/alabama-rim.json', { with: { type: 'json' } }),
    import('../docs/catalog/alaska-eklutna.json', { with: { type: 'json' } }),
    import('../docs/catalog/alaska-seward.json', { with: { type: 'json' } }),
    import('../docs/catalog/alaska-sterling.json', { with: { type: 'json' } }),
    import('../docs/catalog/arkansas-spring.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-sr90.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-sr92.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-us70.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-us89.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-us93-south.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-us60-west.json', { with: { type: 'json' } }),
    import('../docs/catalog/arizona-us93.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-oesterdam.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-lauwersmeer.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-maasduinen.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-achterhoek.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-brabant.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-flevoland.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-highways.json', { with: { type: 'json' } }),
    import('../docs/catalog/netherlands-veluwe-ijssel.json', { with: { type: 'json' } }),
    import('../docs/catalog/france-highways.json', { with: { type: 'json' } }),
    import('../docs/catalog/nevada-spring-mountains.json', { with: { type: 'json' } }),
    import('../docs/catalog/morocco-highways.json', { with: { type: 'json' } }),
    import('../docs/catalog/nevadasr225.json', { with: { type: 'json' } }),
    import('../docs/catalog/utah-little-cottonwood.json', { with: { type: 'json' } }),
    import('../src/data/reverseRoads.json', { with: { type: 'json' } }),
  ]);
  const drafts = [
    ...turkeyAegean,
    ...turkeyCoasts,
    ...highways,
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
  assert.equal(new Set(entries.map(entry => entry.title)).size, entries.length);
  for (const entry of entries) {
    const draft = drafts.find(row => row.title === entry.title);
    assert.ok(draft, entry.title);
    const route = { title: draft.title, waypoints: draft.details.waypoints };
    const road = {
      ...draft.roadCache, geometry: decodePolyline5(draft.roadCache.polyline), provider: 'OSRM' as const,
    };
    const result = await resolveReverseRoad(route, road, {});
    assert.ok(result, draft.title);
    assert.deepEqual(result.road.geometry, decodePolyline5(entry.reverse.polyline));
    assert.deepEqual(result.waypoints, entry.reverse.waypoints);
    assert.equal(result.road.distanceKm, entry.reverse.distanceKm);
    assert.equal(result.road.durationMinutes, entry.reverse.durationMinutes);
    const edited = structuredClone(route);
    edited.waypoints[1].lat += 0.000001;
    assert.equal(await resolveReverseRoad(edited, road, {}), null);
  }
});

test('Elspeet pins and tracks use the correct side of the one-way pair', async () => {
  const { default: [draft] } = await import('../docs/catalog/netherlands-veluwe-ijssel.json', { with: { type: 'json' } });
  const route = { title: draft.title, waypoints: draft.details.waypoints };
  const geometry = decodePolyline5(draft.roadCache.polyline);
  const resolved = await resolveReverseRoad(route, { ...draft.roadCache, geometry, provider: 'OSRM' }, {});
  assert.ok(resolved);
  const nunspeterweg = { lat: 52.29796, lng: 5.78484 };
  const nachtegaalweg = { lat: 52.29761, lng: 5.78348 };
  for (const path of [route.waypoints, geometry]) {
    assert.ok(path.some(p => haversineKm(p, nunspeterweg) < 0.005));
    assert.ok(path.every(p => haversineKm(p, nachtegaalweg) > 0.05));
  }
  for (const path of [resolved.waypoints, resolved.road.geometry]) {
    assert.ok(path.some(p => haversineKm(p, nachtegaalweg) < 0.005));
    assert.ok(path.every(p => haversineKm(p, nunspeterweg) > 0.03));
  }
});

test('D290 and D559 return tracks use the opposite roundabout arc and carriageway', async () => {
  const { default: drafts } = await import('../docs/catalog/france-highways.json', { with: { type: 'json' } });
  // IGN BD TOPO sections 821077/821055 at Vallon and 13601633/15565884 at Agay.
  for (const [highway, outbound, inbound] of [
    ['D290', { lat: 44.39849, lng: 4.39573 }, { lat: 44.39877, lng: 4.39575 }],
    ['D559', { lat: 43.43047, lng: 6.87082 }, { lat: 43.43053, lng: 6.87088 }],
  ] as const) {
    const draft = drafts.find(d => d.highway === highway)!;
    const geometry = decodePolyline5(draft.roadCache.polyline);
    const reverse = await resolveReverseRoad(
      { title: draft.title, waypoints: draft.details.waypoints },
      { ...draft.roadCache, geometry, provider: 'OSRM' }, {},
    );
    assert.ok(reverse);
    for (const [track, expected, opposing] of [
      [geometry, outbound, inbound],
      [reverse.road.geometry, inbound, outbound],
    ] as const) {
      assert.ok(track.some(p => haversineKm(p, expected) < 0.002));
      assert.ok(track.every(p => haversineKm(p, opposing) > 0.005));
    }
  }
});

test('Ayvalık to Cunda and Kuşadası to Güzelçamlı reverse routes preserve endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/turkey-aegean.json', { with: { type: 'json' } });
  for (const title of [
    'Ayvalık to Cunda via Lale Island',
    'Kuşadası to Güzelçamlı via Davutlar',
  ]) {
    const draft = drafts.find(d => d.title === title);
    assert.ok(draft, title);
    const waypoints = draft.details.waypoints;
    const geometry = decodePolyline5(draft.roadCache.polyline);
    const reverse = await resolveReverseRoad(
      { title: draft.title, waypoints },
      { ...draft.roadCache, geometry, provider: 'OSRM' },
      {},
    );
    assert.ok(reverse, title);
    const forwardStart = waypoints[0];
    const forwardEnd = waypoints[waypoints.length - 1];
    assert.ok(haversineKm(reverse.waypoints[0], forwardEnd) * 1000 <= 60, `${title} reverse start waypoint`);
    assert.ok(
      haversineKm(reverse.waypoints[reverse.waypoints.length - 1], forwardStart) * 1000 <= 60,
      `${title} reverse end waypoint`,
    );
    assert.ok(haversineKm(reverse.road.geometry[0], forwardEnd) * 1000 <= 60, `${title} reverse start track`);
    assert.ok(
      haversineKm(reverse.road.geometry[reverse.road.geometry.length - 1], forwardStart) * 1000 <= 60,
      `${title} reverse end track`,
    );
    assert.equal(assessTrackAlignment(reverse.waypoints, reverse.road.geometry).aligned, true, title);
  }
});

async function assertReverseEndpointContinuity(
  draft: { title: string; details: { waypoints: LatLng[] }; roadCache: { polyline: string; distanceKm: number; durationMinutes: number } } | undefined,
  title: string,
) {
  assert.ok(draft, title);
  const waypoints = draft.details.waypoints;
  const geometry = decodePolyline5(draft.roadCache.polyline);
  const reverse = await resolveReverseRoad(
    { title: draft.title, waypoints },
    { ...draft.roadCache, geometry, provider: 'OSRM' },
    {},
  );
  assert.ok(reverse, title);
  const forwardStart = waypoints[0];
  const forwardEnd = waypoints[waypoints.length - 1];
  assert.ok(haversineKm(reverse.waypoints[0], forwardEnd) * 1000 <= 60, `${title} reverse start waypoint`);
  assert.ok(
    haversineKm(reverse.waypoints[reverse.waypoints.length - 1], forwardStart) * 1000 <= 60,
    `${title} reverse end waypoint`,
  );
  assert.ok(haversineKm(reverse.road.geometry[0], forwardEnd) * 1000 <= 60, `${title} reverse start track`);
  assert.ok(
    haversineKm(reverse.road.geometry[reverse.road.geometry.length - 1], forwardStart) * 1000 <= 60,
    `${title} reverse end track`,
  );
  assert.equal(assessTrackAlignment(reverse.waypoints, reverse.road.geometry).aligned, true, title);
}

test('N271 Arcen to the Well approach reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/netherlands-maasduinen.json', { with: { type: 'json' } });
  const title = 'Arcen to the Well approach via Wellerlooi';
  await assertReverseEndpointContinuity(drafts.find(d => d.title === title), title);
});

test('N314 Hummelo to Baak via Toldijk reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/netherlands-achterhoek.json', { with: { type: 'json' } });
  const title = 'Hummelo to Baak via Toldijk';
  await assertReverseEndpointContinuity(drafts.find(d => d.title === title), title);
});

test('N395 Diessen to Middelbeers reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/netherlands-brabant.json', { with: { type: 'json' } });
  const title = 'Diessen to Middelbeers on the N395';
  await assertReverseEndpointContinuity(drafts.find(d => d.title === title), title);
});

test('N639 Baarle-Nassau outskirts to Chaam reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/netherlands-brabant.json', { with: { type: 'json' } });
  const title = 'Baarle-Nassau outskirts to Chaam';
  await assertReverseEndpointContinuity(drafts.find(d => d.title === title), title);
});

test('N306 Harderbos to the Elburg approach along Veluwemeer reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/netherlands-flevoland.json', { with: { type: 'json' } });
  const title = 'Harderbos to the Elburg approach along Veluwemeer';
  await assertReverseEndpointContinuity(drafts.find(d => d.title === title), title);
});

test('SR 90 Benson outskirts to Sierra Vista via Whetstone reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/arizona-sr90.json', { with: { type: 'json' } });
  const title = 'Benson outskirts to Sierra Vista via Whetstone';
  await assertReverseEndpointContinuity(drafts.find(d => d.title === title), title);
});

test('US 70 Globe to Thatcher reverse route preserves endpoint continuity', async () => {
  const { default: drafts } = await import('../docs/catalog/arizona-us70.json', { with: { type: 'json' } });
  const title = 'Globe to Thatcher on US 70';
  const draft = drafts.find(d => d.title === title);
  await assertReverseEndpointContinuity(draft, title);
  assert.ok(draft, title);
  assert.equal(decodePolyline5(draft.roadCache.polyline).length, 1197);
  const reverse = await resolveReverseRoad(
    { title: draft.title, waypoints: draft.details.waypoints },
    { ...draft.roadCache, geometry: decodePolyline5(draft.roadCache.polyline), provider: 'OSRM' },
    {},
  );
  assert.ok(reverse, title);
  assert.equal(reverse.road.geometry.length, 1187);
});
