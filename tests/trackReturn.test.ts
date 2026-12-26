import { trackReturnNotice } from '../src/lib/trackReturnNotice.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { longestTrackReturn } from '../src/lib/trackReturn.ts';
import { haversineKm } from '../src/lib/geo.ts';

const degreeKm = haversineKm({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
const point = (km: number) => ({ lat: 0, lng: km / degreeKm });
const spur = [0, .2, .4, .6, .9, .6, .4, .2, 0];
const detect = (path: number[]) => longestTrackReturn(path.map(point));

function check(path: number[], expected: number[]) {
  const result = detect(path);
  assert.ok(result);
  [result.startKm, result.turnKm, result.endKm].forEach((km, i) =>
    assert.ok(Math.abs(km - expected[i]) < 1e-9, JSON.stringify(result)));
}

test('reports original offsets in both directions and skips stationary samples', () => {
  const path = [-.3, ...spur, -.4, -.8];
  check(path, [.3, 1.2, 2.1]);
  check(path.toReversed(), [.8, 1.7, 2.6]);
  const repeated = Object.freeze(path.flatMap(x => [point(x), point(x)]));
  assert.deepEqual(longestTrackReturn(repeated), detect(path));
});

test('requires exact positions and rejects ordinary loops and invalid tracks', () => {
  assert.equal(detect([0, .3, .6, .9, 1.2, .88, .59, .29, 0]), null);
  assert.equal(detect([-.4, ...spur.with(5, .600000001)]), null);
  assert.equal(detect([]), null);
  for (const invalid of [{ lat: 91, lng: 0 }, { lat: 0, lng: -181 }, point(NaN), point(Infinity)]) {
    assert.equal(longestTrackReturn([invalid, ...[-.4, ...spur].map(point)]), null);
  }
});

test('enforces distance, gap and overall share boundaries', () => {
  assert.equal(detect([-.4, ...spur.with(4, .89999)]), null);
  check([-.4, ...spur.with(4, 1.1)], [.4, 1.5, 2.6]);
  assert.equal(detect([-.4, ...spur.with(4, 1.10001)]), null);
  assert.equal(detect(spur), null);
  assert.equal(detect([-.199, ...spur]), null);
  check([-.2, ...spur], [.2, 1.1, 2]);
});

test('picks distance over sample count and keeps earliest tie', () => {
  check([...spur, -.3, -.2, ...spur], [0, .9, 1.8]);
  const dense = Array.from({ length: 11 }, (_, i) => i / 10);
  check([...dense, ...dense.toReversed().slice(1), -.3, ...spur.with(4, 1.1)], [2.6, 3.7, 4.8]);
});

test('rejects long periodic tracks with fewer than five distinct positions per leg', () => {
  assert.equal(detect(Array.from({ length: 100_000 }, (_, i) => (i % 2) * .4)), null);
});

test('return notice follows the active direction and unit without duplicating reviewed guidance', () => {
  const path = [-.3, ...spur, -.4, -.8].map(point);
  assert.match(trackReturnNotice(path, '', 'km'), /0\.3 km to 2\.1 km.*near 1\.2 km/);
  assert.match(trackReturnNotice(path.toReversed(), '', 'mi'), /0\.5 mi to 1\.6 mi.*near 1\.1 mi/);
  assert.doesNotMatch(trackReturnNotice(path), / km| mi/);
  assert.equal(trackReturnNotice(path, 'The track returns to the same junction.'), '');
  assert.equal(trackReturnNotice([point(0), point(1)]), '');
});
