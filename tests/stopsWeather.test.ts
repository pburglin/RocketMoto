import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeFuelGaps,
  buildOverpassQuery,
  computeCheckpoints,
  fetchRouteStops,
  fetchRouteWeather,
  formatTemperature,
  formatWindSpeed,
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

  // Nominal 200 km -> usable 160 km (80% reserve)
  const critical = analyzeFuelGaps({
    routeDistanceKm: 300,
    stops,
    fuelStopsLoaded: true,
    bikeRangeKm: 200,
    bikeName: 'Trail 200',
  });
  assert.equal(critical.status, 'critical');
  assert.equal(critical.maxGapKm, 230);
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
