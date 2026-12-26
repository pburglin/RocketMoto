import assert from 'node:assert/strict';
import test from 'node:test';
import { ignBends } from '../src/data/ignBends.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';

const winterRides = ignBends.filter((ride) => 'pins' in ride);
assert.equal(winterRides.length, 6);

for (const { id, title, pins, winter } of winterRides) {
  test(`IGN winter closure requires reviewed ID, title and pins in either direction — ${title}`, () => {
    const route = { id, title, waypoints: pins };
    assert.ok(winter.length > 0);
    for (const waypoints of [pins, [...pins].reverse()]) {
      const advice = reviewedRoadGuidance({ ...route, waypoints });
      assert.ok(advice);
      assert.match(advice.text, /winter closure/i);
      for (const road of winter) assert.ok(advice.text.includes(road), road);
      assert.ok(advice.sources.some(({ url }) => url === 'https://www.data.gouv.fr/datasets/bd-topo-r'));
    }

    assert.equal(reviewedRoadGuidance({ ...route, id: 'other' }), null);
    assert.equal(reviewedRoadGuidance({ ...route, title: title + ' edited' }), null);
    assert.equal(reviewedRoadGuidance({ id, title }), null);
    assert.equal(reviewedRoadGuidance({ ...route, waypoints: pins.slice(1) }), null);
    const moved = pins.map((pin, i) => i === 1 ? { ...pin, lat: pin.lat + 0.01 } : pin);
    assert.equal(reviewedRoadGuidance({ ...route, waypoints: moved }), null);
    assert.equal(reviewedRoadGuidance({ ...route, waypoints: moved.reverse() }), null);
  });
}
