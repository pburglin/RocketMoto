import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchRouteStops } from '../src/lib/stopsWeather.ts';

const point = { lat: 35, lon: -112 };
const fuel = { ...point, tags: { amenity: 'fuel' } };
function lookup(elements: unknown[], remark?: string) {
  return fetchRouteStops([{ lat: 35, lng: -112 }, { lat: 35.1, lng: -112 }], ['fuel'], 11, 15, {
    fetchImpl: async () => Response.json({ elements, remark }),
    maxOffsetKm: Infinity, // Isolate coordinate validation from corridor filtering.
  });
}

test('RM-203: Overpass timeout invalidates even a nonempty result', async () => {
  const result = await lookup([fuel], 'runtime error: Query timed out');
  assert.equal(result.status, 'unavailable');
  assert.match(result.error ?? '', /timed out/);
  assert.deepEqual(result.stops, []);
});

test('RM-203: restricted and inactive stations cannot fill fuel gaps', async () => {
  const restrictions = [
    ...['access', 'motorcycle', 'motor_vehicle', 'vehicle'].flatMap((key) =>
      ['no', ' Private '].map((value) => ({ [key]: value }))),
    { disused: 'yes' }, { abandoned: 'yes' }, { 'disused:amenity': 'fuel' }, { 'abandoned:amenity': 'fuel' },
  ];
  const result = await lookup(restrictions.map((tags, id) => ({ ...point, id, tags: { amenity: 'fuel', ...tags } })));
  assert.equal(result.status, 'empty');
  assert.deepEqual(result.stops, []);
});

test('RM-203: valid public and customer stations survive, including way centers', async () => {
  const result = await lookup([
    { ...fuel, id: 1 },
    { type: 'way', id: 2, center: point, tags: { amenity: 'fuel', access: 'customers', disused: 'no', motorcycle: 'yes' } },
  ], '  ');
  assert.equal(result.status, 'ok');
  assert.deepEqual(result.stops.map((s) => s.id), ['node-1', 'way-2']);
});

test('RM-203: invalid or mixed coordinates never become stop locations', async () => {
  const result = await lookup([
    { ...fuel, lat: 91 }, { ...fuel, lon: -181 }, { ...fuel, lat: '35' },
    { ...fuel, lon: null }, { tags: fuel.tags, lat: 35, center: point },
    { type: 'way', tags: fuel.tags, center: { lat: -91, lon: 181 } },
  ]);
  assert.equal(result.status, 'empty');
  assert.deepEqual(result.stops, []);
});
