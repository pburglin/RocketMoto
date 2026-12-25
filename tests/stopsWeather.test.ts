import test from 'node:test';
import assert from 'node:assert/strict';
import { haversineKm } from '../src/lib/geo.ts';
import {
  analyzeFuelGaps,
  buildOverpassQuery,
  computeCheckpoints,
  fetchRouteStops,
  fetchRouteWeather,
  formatTemperature,
  formatWindSpeed,
  projectStopOntoRoute,
  parseLocalDeparture,
  type RouteStop,
} from '../src/lib/stopsWeather.ts';

const SAMPLE_POINTS = [
  { lat: 33.9686, lng: -112.7296 },
  { lat: 34.1604, lng: -112.852 },
  { lat: 34.2226, lng: -112.7478 },
  { lat: 34.2742, lng: -112.7105 },
];

test('RM-203: buildOverpassQuery includes only requested layers in bounded box', () => {
  const fuelOnly = buildOverpassQuery(SAMPLE_POINTS, ['fuel']);
  assert.ok(fuelOnly && fuelOnly.includes('amenity"="fuel'));
  assert.equal(fuelOnly.includes('tourism"="viewpoint'), false);
  assert.equal(buildOverpassQuery(SAMPLE_POINTS, []), null);
});

test('RM-203: fetchRouteStops parses OSM elements with timestamps and handles unavailable errors', async () => {
  const fixedNow = '2026-12-24T17:00:00.000Z';
  const okFetch = async () =>
    new Response(
      JSON.stringify({
        elements: [
          { type: 'node', id: 101, lat: 34.161, lon: -112.851, tags: { amenity: 'fuel', name: 'Congress Fuel' } },
          { type: 'node', id: 102, lat: 34.223, lon: -112.748, tags: { tourism: 'viewpoint', name: 'Yarnell Overlook' } },
          // Malformed tags must not hide other valid stations.
          { type: 'node', id: 104, lat: 34.161, lon: -112.851, tags: { amenity: 'fuel', access: 42 } },
          null,
          // Far outside corridor (>15 km) should be filtered out
          { type: 'node', id: 103, lat: 35.5, lon: -111.0, tags: { amenity: 'fuel', name: 'Far Away Gas' } },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const okRes = await fetchRouteStops(SAMPLE_POINTS, ['fuel', 'viewpoints'], 60, 70, {
    fetchImpl: okFetch as typeof fetch,
    nowIso: fixedNow,
  });
  assert.equal(okRes.status, 'ok');
  assert.equal(okRes.fetchedAt, fixedNow);
  assert.equal(okRes.stops.length, 2);
  assert.equal(okRes.stops[0].name, 'Congress Fuel');
  assert.equal(okRes.stops[0].layer, 'fuel');
  assert.equal(okRes.stops[0].source, 'openstreetmap');
  assert.ok(okRes.stops[0].distanceAlongKm <= okRes.stops[1].distanceAlongKm);

  const failRes = await fetchRouteStops(SAMPLE_POINTS, ['fuel'], 60, 70, {
    fetchImpl: (async () => { throw new Error('offline'); }) as typeof fetch,
    nowIso: fixedNow,
  });
  assert.equal(failRes.status, 'unavailable');
  assert.equal(failRes.stops.length, 0);
  assert.equal(failRes.fetchedAt, fixedNow);
  assert.ok(failRes.error && failRes.error.includes('offline'));
});

test('RM-203: analyzeFuelGaps flags reserve warning and gaps exceeding active bike range', () => {
  const noRange = analyzeFuelGaps({
    routeDistanceKm: 180,
    stops: [],
    fuelStopsLoaded: false,
    bikeRangeKm: null,
  });
  assert.equal(noRange.status, 'no_range');

  const stops: RouteStop[] = [
    {
      id: 'fuel-1',
      layer: 'fuel',
      name: 'Midpoint Gas',
      lat: 34.1,
      lng: -112.8,
      distanceAlongKm: 70,
      offsetFromRouteKm: 0.4,
      etaMinutes: 60,
      source: 'openstreetmap',
      fetchedAt: '2026-12-24T17:00:00Z',
    },
  ];

  // Nominal 200 km -> usable 160 km (20% reserve)
  const critical = analyzeFuelGaps({
    routeDistanceKm: 300,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
  });
  assert.equal(critical.status, 'critical');
  assert.equal(critical.maxGapKm, 230.4);
  assert.equal(critical.segments[1].status, 'gap_exceeds_range');
  assert.ok(critical.suggestions.some((s) => s.toLowerCase().includes('auxiliary fuel')));

  const warning = analyzeFuelGaps({
    routeDistanceKm: 245,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
  });
  assert.equal(warning.status, 'warning');
  assert.equal(warning.segments[1].status, 'reserve_warning');

  const ok = analyzeFuelGaps({
    routeDistanceKm: 200,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
  });
  assert.equal(ok.status, 'ok');
});

test('RM-203: checkpoint ETAs and Open-Meteo weather forecasts preserve timestamps and handle unavailable states', async () => {
  const departureIso = '2026-12-25T15:00:00.000Z';
  const checkpoints = computeCheckpoints(SAMPLE_POINTS, 120, 120, departureIso, 4);
  assert.equal(checkpoints.length, 4);
  assert.equal(checkpoints[0].label, 'Start');
  assert.equal(checkpoints[3].label, 'Finish');
  assert.equal(checkpoints[0].etaIso, departureIso);
  assert.equal(checkpoints[3].etaIso, '2026-12-25T17:00:00.000Z');

  const fetchedAt = '2026-12-24T18:00:00.000Z';
  const mockWeatherFetch = async () =>
    new Response(
      JSON.stringify({
        hourly: {
          time: ['2026-12-25T15:00', '2026-12-25T16:00', '2026-12-25T17:00'],
          temperature_2m: [18.5, 20.0, 21.2],
          wind_speed_10m: [12, 16, 22],
          wind_gusts_10m: [20, 26, 34],
          precipitation_probability: [5, 10, 25],
          weather_code: [0, 2, 61],
        },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const okWeather = await fetchRouteWeather(SAMPLE_POINTS, 120, 120, departureIso, {
    fetchImpl: mockWeatherFetch as typeof fetch,
    nowIso: fetchedAt,
  });
  assert.equal(okWeather.status, 'ok');
  assert.equal(okWeather.fetchedAt, fetchedAt);
  assert.equal(okWeather.checkpoints[0].summary, 'Clear sky');
  assert.equal(okWeather.checkpoints[3].summary, 'Light rain');
  assert.equal(okWeather.checkpoints[3].forecastTime, '2026-12-25T17:00Z');
  assert.equal(formatTemperature(20, 'mi'), '68°F');
  assert.equal(formatWindSpeed(16, 'km'), '16 km/h');

  // Out-of-horizon departure date returns honest unavailable state
  const farWeather = await fetchRouteWeather(SAMPLE_POINTS, 120, 120, '2027-02-01T15:00:00.000Z', {
    fetchImpl: mockWeatherFetch as typeof fetch,
    nowIso: fetchedAt,
  });
  assert.equal(farWeather.status, 'unavailable');
  assert.ok(farWeather.error);
});

test('RM-203: Overpass HTTP 200 remark errors and malformed payloads return unavailable honestly', async () => {
  const fixedNow = '2026-12-24T17:00:00.000Z';

  const remarkRes = await fetchRouteStops(SAMPLE_POINTS, ['fuel'], 60, 70, {
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({ remark: 'runtime error: Query timed out in "query" at line 1.', elements: [] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch,
    nowIso: fixedNow,
  });
  assert.equal(remarkRes.status, 'unavailable');
  assert.ok(remarkRes.error && remarkRes.error.toLowerCase().includes('timed out'));

  const malformedRes = await fetchRouteStops(SAMPLE_POINTS, ['fuel'], 60, 70, {
    fetchImpl: (async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    nowIso: fixedNow,
  });
  assert.equal(malformedRes.status, 'unavailable');
  assert.ok(malformedRes.error);
});

test('RM-203: Open-Meteo error payloads and all-null hourly values return unavailable honestly', async () => {
  const departureIso = '2026-12-25T15:00:00.000Z';
  const fetchedAt = '2026-12-24T18:00:00.000Z';

  const errRes = await fetchRouteWeather(SAMPLE_POINTS, 120, 120, departureIso, {
    fetchImpl: (async () =>
      new Response(JSON.stringify({ error: true, reason: 'Invalid coordinate range' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    nowIso: fetchedAt,
  });
  assert.equal(errRes.status, 'unavailable');
  assert.ok(errRes.checkpoints.every((cp) => cp.status === 'unavailable' && cp.reason === 'Invalid coordinate range'));

  const nullRes = await fetchRouteWeather(SAMPLE_POINTS, 120, 120, departureIso, {
    fetchImpl: (async () =>
      new Response(
        JSON.stringify({
          hourly: {
            time: ['2026-12-25T15:00', '2026-12-25T16:00', '2026-12-25T17:00'],
            temperature_2m: [null, null, null],
            wind_speed_10m: [null, null, null],
            wind_gusts_10m: [null, null, null],
            precipitation_probability: [null, null, null],
            weather_code: [null, null, null],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch,
    nowIso: fetchedAt,
  });
  assert.equal(nullRes.status, 'unavailable');
  assert.ok(nullRes.checkpoints.every((cp) => cp.status === 'unavailable'));
});

function station(distanceAlongKm: number, offsetFromRouteKm: number, name = 'Station'): RouteStop {
  return {
    id: name, name, distanceAlongKm, offsetFromRouteKm, layer: 'fuel',
    lat: 34, lng: -112, etaMinutes: 5, source: 'openstreetmap', fetchedAt: '2026-12-24T17:00:00Z',
  };
}

test('RM-203: adjacent stations include return and approach, with exact range and reserve boundaries', () => {
  for (const [endKm, gap, expected] of [
    [175, 160, 'ok'],
    [175.001, 160.001, 'reserve_warning'],
    [215, 200, 'reserve_warning'],
    [215.001, 200.001, 'gap_exceeds_range'],
  ] as const) {
    const result = analyzeFuelGaps({
      routeDistanceKm: 230, bikeRangeKm: 200, fuelStopsLoaded: true,
      stops: [station(endKm, 3, 'Second'), station(20, 2, 'First')],
    });
    assert.equal(result.segments[0].distanceKm, 22);
    assert.equal(result.segments[1].fromLabel, 'First');
    assert.equal(result.segments[1].toLabel, 'Second');
    assert.equal(result.segments[1].status, expected);
    assert.ok(Math.abs(result.maxGapKm - gap) < 1e-9);
    assert.equal(result.segments[2].distanceKm, 230 - endKm + 3);
  }
  const sameExit = analyzeFuelGaps({
    routeDistanceKm: 100, bikeRangeKm: 200, fuelStopsLoaded: true,
    stops: [station(50, 4), station(50, 2)],
  });
  assert.deepEqual(sameExit.segments.map(seg => seg.distanceKm), [54, 6, 52]);
});

test('RM-203: use unrounded range and one-way offsets instead of counting only track mileage', () => {
  const params = { routeDistanceKm: 320, bikeRangeKm: 200.04, fuelStopsLoaded: true };
  const inside = analyzeFuelGaps({ ...params, stops: [station(160, 0.03)] });
  assert.equal(inside.status, 'ok');
  const outside = analyzeFuelGaps({ ...params, stops: [station(160, 0.04)] });
  assert.deepEqual(outside.segments.map(seg => seg.status), ['reserve_warning', 'reserve_warning']);
  const beyond = analyzeFuelGaps({ ...params, routeDistanceKm: 400, stops: [station(200, 0.041)] });
  assert.equal(beyond.status, 'critical');
  assert.deepEqual(beyond.segments.map(seg => seg.status), ['gap_exceeds_range', 'gap_exceeds_range']);
});

test('RM-203: malformed stations cannot conceal a full-tank gap', () => {
  const result = analyzeFuelGaps({
    routeDistanceKm: 300, bikeRangeKm: 200, fuelStopsLoaded: true,
    stops: [
      station(150, -1), station(150, NaN), station(150, Infinity), station(NaN, 1),
      station(-1, 2), station(301, 2), station(150, 1, ' '), { ...station(150, 1), lat: 95 },
      { ...station(150, 1), layer: 'rest' },
    ],
  });
  assert.equal(result.status, 'critical');
  assert.equal(result.segments.length, 1);
  assert.equal(result.maxGapKm, 300);
});

test('RM-203: use the track segment for station offsets and keep sub-50 m precision', () => {
  const projection = projectStopOntoRoute(
    { lat: 0.0002, lng: 0.5 }, [{ lat: 0, lng: 0 }, { lat: 0, lng: 1 }], 100, 60,
  );
  assert.ok(Math.abs(projection.distanceAlongKm - 50) < 1e-8);
  assert.ok(projection.offsetFromRouteKm > 0.022 && projection.offsetFromRouteKm < 0.023);
  assert.equal(projection.etaMinutes, 30);
});

test('RM-203: blank or invalid local departure never falls back to a different forecast time', () => {
  for (const invalid of ['', ' ', 'bad', '2026-02-29T12:00', '2026-12-25', '2026-12-25T24:00']) {
    assert.equal(parseLocalDeparture(invalid), null);
  }
  assert.equal(parseLocalDeparture('2028-02-29T12:34'), new Date(2028, 1, 29, 12, 34).toISOString());
});

test('RM-203: buildOverpassQuery uses independent per-layer 120 quotas in one request', () => {
  const query = buildOverpassQuery(SAMPLE_POINTS, ['fuel', 'viewpoints', 'fuel']);
  assert.ok(query);
  assert.ok(query.startsWith('[out:json][timeout:12];'));

  // One independent union + out center 120 per unique requested layer
  const matches = query.match(/out center 120;/g) ?? [];
  assert.equal(matches.length, 2);

  // Fuel union includes both node and way elements
  const blocks = query.split('out center 120;').filter((s) => s.includes('('));
  assert.equal(blocks.length, 2);
  assert.ok(blocks[0].includes('node["amenity"="fuel"]'));
  assert.ok(blocks[0].includes('way["amenity"="fuel"]'));
  assert.equal(blocks[0].includes('tourism"="viewpoint'), false);

  assert.ok(blocks[1].includes('node["tourism"="viewpoint"]'));
  assert.ok(blocks[1].includes('node["natural"="peak"]'));
  assert.equal(blocks[1].includes('amenity"="fuel'), false);
});

test('RM-203: buildOverpassQuery pads bbox by 15 km at high latitude and caps world edges', () => {
  const highLatPoint = { lat: 60.0, lng: 10.0 };
  const query = buildOverpassQuery([highLatPoint], ['fuel']);
  assert.ok(query);
  const bbMatch = query.match(/\((-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)\)/);
  assert.ok(bbMatch);
  const [, sStr, wStr, nStr, eStr] = bbMatch;
  const south = Number(sStr);
  const west = Number(wStr);
  const north = Number(nStr);
  const east = Number(eStr);

  // Every edge is at least 15 km from the route point
  assert.ok(haversineKm(highLatPoint, { lat: south, lng: highLatPoint.lng }) >= 15);
  assert.ok(haversineKm(highLatPoint, { lat: north, lng: highLatPoint.lng }) >= 15);
  assert.ok(haversineKm(highLatPoint, { lat: highLatPoint.lat, lng: west }) >= 15);
  assert.ok(haversineKm(highLatPoint, { lat: highLatPoint.lat, lng: east }) >= 15);

  // World edges are capped at [-90, 90] and [-180, 180]
  const edgeQuery = buildOverpassQuery([{ lat: 89.95, lng: 179.95 }, { lat: -89.95, lng: -179.95 }], ['fuel']);
  assert.ok(edgeQuery);
  assert.ok(edgeQuery.includes('(-90,-180,90,180)'));
});

test('RM-203: fetchRouteStops improves brand/operator and descriptive labels and rejects private/closed fuel', async () => {
  const fixedNow = '2026-12-25T08:00:00.000Z';
  const fetchImpl = async () =>
    new Response(
      JSON.stringify({
        elements: [
          { type: 'node', id: 1, lat: 34.16, lon: -112.85, tags: { amenity: 'fuel', brand: 'Shell' } },
          { type: 'way', id: 2, center: { lat: 34.162, lon: -112.851 }, tags: { amenity: 'fuel', operator: 'Desert Co-op' } },
          { type: 'node', id: 3, lat: 34.163, lon: -112.852, tags: { amenity: 'fuel' } },
          // Should be rejected: private/restricted or closed/inactive fuel
          { type: 'node', id: 4, lat: 34.164, lon: -112.853, tags: { amenity: 'fuel', access: 'private', name: 'Fleet Only' } },
          { type: 'node', id: 5, lat: 34.165, lon: -112.854, tags: { amenity: 'fuel', motorcycle: 'no', name: 'No Moto' } },
          { type: 'node', id: 6, lat: 34.166, lon: -112.855, tags: { amenity: 'fuel', disused: 'yes', name: 'Old Gas' } },
          { type: 'node', id: 7, lat: 34.167, lon: -112.856, tags: { amenity: 'fuel', 'closed:amenity': 'fuel', name: 'Closed Gas' } },
          { type: 'node', id: 8, lat: 34.168, lon: -112.857, tags: { amenity: 'fuel', operational_status: 'closed', name: 'Shut Gas' } },
          { type: 'node', id: 9, lat: 34.169, lon: -112.858, tags: { amenity: 'fuel', opening_hours: 'closed', name: 'Off Gas' } },
          // Descriptive rest/services/viewpoints labels
          { type: 'node', id: 10, lat: 34.17, lon: -112.85, tags: { highway: 'rest_area' } },
          { type: 'node', id: 11, lat: 34.171, lon: -112.85, tags: { shop: 'motorcycle_repair' } },
          { type: 'node', id: 12, lat: 34.172, lon: -112.85, tags: { amenity: 'cafe' } },
          { type: 'node', id: 13, lat: 34.173, lon: -112.85, tags: { amenity: 'restaurant' } },
          { type: 'node', id: 14, lat: 34.174, lon: -112.85, tags: { amenity: 'pharmacy' } },
          { type: 'node', id: 15, lat: 34.175, lon: -112.85, tags: { tourism: 'viewpoint' } },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );

  const res = await fetchRouteStops(SAMPLE_POINTS, ['fuel', 'rest', 'services', 'viewpoints'], 60, 70, {
    fetchImpl: fetchImpl as typeof fetch,
    nowIso: fixedNow,
  });

  assert.equal(res.status, 'ok');
  const names = res.stops.map((s) => s.name);
  assert.ok(names.includes('Shell (Fuel)'));
  assert.ok(names.includes('Desert Co-op (Fuel)'));
  assert.ok(names.includes('Fuel station'));
  assert.ok(names.includes('Rest area'));
  assert.ok(names.includes('Motorcycle repair'));
  assert.ok(names.includes('Café'));
  assert.ok(names.includes('Restaurant'));
  assert.ok(names.includes('Pharmacy'));
  assert.ok(names.includes('Scenic viewpoint'));

  const operatorFuel = res.stops.find((s) => s.id === 'way-2');
  assert.equal(operatorFuel?.brand, 'Desert Co-op');

  for (const rejected of ['Fleet Only', 'No Moto', 'Old Gas', 'Closed Gas', 'Shut Gas', 'Off Gas']) {
    assert.equal(names.includes(rejected), false, `expected ${rejected} to be rejected`);
  }
});

test('RM-203: Overpass error messages do not reference obsolete fuel map fallback wording', async () => {
  const fixedNow = '2026-12-25T08:00:00.000Z';
  const remarkRes = await fetchRouteStops(SAMPLE_POINTS, ['fuel'], 60, 70, {
    fetchImpl: (async () =>
      new Response(JSON.stringify({ remark: 'runtime error: memory limit', elements: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    nowIso: fixedNow,
  });
  assert.equal(remarkRes.status, 'unavailable');
  assert.equal(/fuel map fallback/i.test(remarkRes.error ?? ''), false);

  const malformedRes = await fetchRouteStops(SAMPLE_POINTS, ['fuel'], 60, 70, {
    fetchImpl: (async () =>
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
    nowIso: fixedNow,
  });
  assert.equal(malformedRes.status, 'unavailable');
  assert.equal(/fuel map fallback/i.test(malformedRes.error ?? ''), false);
});
