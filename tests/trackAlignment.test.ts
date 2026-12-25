import test from 'node:test';
import assert from 'node:assert/strict';
import { assessTrackAlignment } from '../src/lib/trackAlignment.ts';

const start = { lat: 0, lng: 0 };
const near = { lat: 0, lng: 0.02 };
const far = { lat: 0, lng: 0.08 };
const end = { lat: 0, lng: 0.1 };

test('RM-003: project onto segments and report only misses beyond 250 m', () => {
  const result = assessTrackAlignment(
    [start, { ...near, lat: 0.00224 }, { ...far, lat: 0.00225 }, end], [start, end],
  );
  assert.equal(result.aligned, false);
  assert.deepEqual(result.missedWaypointIndices, [2]);
  assert.ok(result.maxOffsetMeters > 250 && result.maxOffsetMeters < 251);
  assert.equal(result.outOfOrder, false);
  assert.equal(result.endpointMismatch, false);
  assert.equal(assessTrackAlignment([start, near, far, end], [start, end]).aligned, true);
});

test('RM-003: reject reversed projections on one segment and accept a genuine return visit', () => {
  const waypoints = [start, far, near, end];
  const result = assessTrackAlignment(waypoints, [start, end]);
  assert.equal(result.outOfOrder, true);
  assert.equal(result.aligned, false);
  assert.deepEqual(result.missedWaypointIndices, []);
  assert.equal(assessTrackAlignment(waypoints, [start, end, start, end]).aligned, true);
  const loop = [start, near, far, near, start];
  assert.equal(assessTrackAlignment(loop, [start, start, end, start]).aligned, true);
  assert.equal(assessTrackAlignment(loop, [start, end]).endpointMismatch, true);
});

test('RM-003: actual entry and exit matter even when both endpoints occur inside the track', () => {
  const result = assessTrackAlignment([start, near, end], [end, start, near, end, start]);
  assert.equal(result.endpointMismatch, true);
  assert.deepEqual(result.missedWaypointIndices, [0, 2]);
  assert.ok(result.maxOffsetMeters > 11000);
  assert.equal(assessTrackAlignment([start, end], [end, start]).aligned, false);
  assert.equal(assessTrackAlignment([end, near, start], [end, start]).aligned, true);
});

test('RM-003: malformed geometry cannot bridge a gap', () => {
  for (const invalid of [[], [start], [start, { lat: NaN, lng: 0 }, end], [start, { lat: 0, lng: 181 }, end]]) {
    assert.equal(assessTrackAlignment(invalid, [start, end]).aligned, false);
    assert.equal(assessTrackAlignment([start, end], invalid).aligned, false);
  }
});

test('RM-003: a date-line crossing does not visit Greenwich', () => {
  const a = { lat: 0, lng: 179.9 };
  const b = { lat: 0, lng: -179.9 };
  assert.equal(assessTrackAlignment([a, start, b], [a, b]).aligned, false);
  assert.equal(assessTrackAlignment([a, { lat: 0, lng: 180 }, b], [a, b]).aligned, true);
});
