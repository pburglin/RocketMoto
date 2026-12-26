import assert from 'node:assert/strict';
import test from 'node:test';
import { ignBends } from '../src/data/ignBends.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';

const winterRides = ignBends.filter((ride) => 'pins' in ride);
assert.equal(winterRides.length, 7);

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

test('Vosges winter warning retains off-track and reverse warning in both directions and hides reviewed pins in reverse', () => {
  const vosges = winterRides.find(({ id }) => id === '7338b7e8-e97d-4eaa-8f8f-9cb0146100c1');
  assert.ok(vosges);

  const forward = reviewedRoadGuidance({
    id: vosges.id,
    title: vosges.title,
    waypoints: vosges.pins,
  });
  assert.ok(forward);
  assert.match(forward.text, /winter closure/i);
  assert.ok(forward.text.includes('D430'));
  assert.match(forward.text, /off the saved track/i);
  assert.match(forward.text, /reverse routing diverged/i);
  assert.equal(Boolean(forward.hideReviewedPins), false);
  assert.ok(forward.sources.some(({ url }) => url === 'https://www.data.gouv.fr/datasets/bd-topo-r'));

  const reversed = reviewedRoadGuidance({
    id: vosges.id,
    title: vosges.title,
    waypoints: [...vosges.pins].reverse(),
  });
  assert.ok(reversed);
  assert.match(reversed.text, /winter closure/i);
  assert.ok(reversed.text.includes('D430'));
  assert.match(reversed.text, /off the saved track/i);
  assert.match(reversed.text, /reverse routing diverged/i);
  assert.equal(reversed.hideReviewedPins, true);
  assert.ok(reversed.sources.some(({ url }) => url === 'https://www.data.gouv.fr/datasets/bd-topo-r'));
});
