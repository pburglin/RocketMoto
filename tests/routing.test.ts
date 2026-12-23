import test from 'node:test';
import assert from 'node:assert/strict';
import {
  fetchRoadRoute,
  hasDistinctWaypoints,
  resolveSaveMetrics,
} from '../src/lib/routing.ts';

const WICKENBURG = { lat: 33.9686, lng: -112.7296 };
const YARNELL = { lat: 34.2226, lng: -112.7478 };
const PRESCOTT = { lat: 34.54, lng: -112.4685 };

test('hasDistinctWaypoints rejects identical-only points', () => {
  assert.equal(hasDistinctWaypoints([]), false);
  assert.equal(hasDistinctWaypoints([WICKENBURG]), false);
  assert.equal(hasDistinctWaypoints([WICKENBURG, { ...WICKENBURG }]), false);
  assert.equal(
    hasDistinctWaypoints([WICKENBURG, { lat: WICKENBURG.lat + 0.0001, lng: WICKENBURG.lng }]),
    false,
  );
  assert.equal(hasDistinctWaypoints([WICKENBURG, YARNELL]), true);
});

test('fetchRoadRoute returns parsed GeoJSON geometry, distance, and duration from mocked OSRM', async () => {
  let calledUrl = '';
  const mockFetch = (async (input: string | URL | Request) => {
    calledUrl = String(input);
    return new Response(
      JSON.stringify({
        code: 'Ok',
        routes: [
          {
            distance: 45200,
            duration: 2820,
            geometry: {
              type: 'LineString',
              coordinates: [
                [-112.7296, 33.9686],
                [-112.7478, 34.2226],
                [-112.4685, 34.54],
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  const result = await fetchRoadRoute([WICKENBURG, YARNELL, PRESCOTT], { fetchImpl: mockFetch });
  assert.equal(result.ok, true);
  assert.match(calledUrl, /^https:\/\/router\.project-osrm\.org\/route\/v1\/driving\//);
  assert.match(calledUrl, /-112\.7296,33\.9686;-112\.7478,34\.2226;-112\.4685,34\.54/);

  if (result.ok) {
    assert.equal(result.route.distanceKm, 45.2);
    assert.equal(result.route.durationMinutes, 47);
    assert.equal(result.route.provider, 'OSRM');
    assert.deepEqual(result.route.geometry[0], { lat: 33.9686, lng: -112.7296 });
  }
});

test('fetchRoadRoute rejects identical points without invoking fetch', async () => {
  let calls = 0;
  const mockFetch = (async () => {
    calls += 1;
    throw new Error('Should not be called');
  }) as typeof fetch;

  const result = await fetchRoadRoute([WICKENBURG, { ...WICKENBURG }], { fetchImpl: mockFetch });
  assert.equal(result.ok, false);
  assert.equal(calls, 0);
});

test('fetchRoadRoute falls back cleanly on HTTP error or network failure', async () => {
  const err500 = (async () => new Response('fail', { status: 500 })) as typeof fetch;
  const res500 = await fetchRoadRoute([WICKENBURG, YARNELL], { fetchImpl: err500 });
  assert.equal(res500.ok, false);
  if (!res500.ok) assert.match(res500.error, /500/);

  const netErr = (async () => {
    throw new TypeError('Network down');
  }) as typeof fetch;
  const resNet = await fetchRoadRoute([WICKENBURG, YARNELL], { fetchImpl: netErr });
  assert.equal(resNet.ok, false);
  if (!resNet.ok) assert.match(resNet.error, /OSRM/);
});

test('resolveSaveMetrics preserves existing length/time on title-only edits', () => {
  const preserved = resolveSaveMetrics({
    mode: 'edit',
    waypoints: [WICKENBURG, YARNELL],
    originalWaypoints: [WICKENBURG, YARNELL],
    originalDistanceKm: 44.2,
    originalDurationMinutes: 46,
    calculatedRoad: null,
    previewDistanceKm: 28.3,
    previewDurationMinutes: 30,
  });
  assert.deepEqual(preserved, { distanceKm: 44.2, durationMinutes: 46 });

  const recalc = resolveSaveMetrics({
    mode: 'edit',
    waypoints: [WICKENBURG, PRESCOTT],
    originalWaypoints: [WICKENBURG, YARNELL],
    originalDistanceKm: 44.2,
    originalDurationMinutes: 46,
    calculatedRoad: null,
    previewDistanceKm: 67.5,
    previewDurationMinutes: 72,
  });
  assert.deepEqual(recalc, { distanceKm: 67.5, durationMinutes: 72 });
});

test('fetchRoadRoute cancels cleanly with external AbortSignal', async () => {
  const controller = new AbortController();
  const slowFetch = (async (_input: string | URL | Request, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const err = new Error('Aborted');
        err.name = 'AbortError';
        reject(err);
      });
    })) as typeof fetch;

  const promise = fetchRoadRoute([WICKENBURG, YARNELL], {
    fetchImpl: slowFetch,
    signal: controller.signal,
    timeoutMs: 5000,
  });
  controller.abort();
  const result = await promise;
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.aborted, true);
  }
});
