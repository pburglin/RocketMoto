import test from 'node:test';
import assert from 'node:assert/strict';
import { findBends } from '../scripts/catalog-bends.mjs';
import { haversineMeters } from '../scripts/catalog-corridors.mjs';

function totalDistanceKm(line: Array<{ lat: number; lng: number }>) {
  let totalM = 0;
  for (let i = 1; i < line.length; i += 1) {
    totalM += haversineMeters(line[i - 1], line[i]);
  }
  return totalM / 1000;
}

test('findBends returns empty array for straight track', () => {
  const straight = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.005, lng: -112.0 },
  ];
  assert.deepEqual(findBends(straight), []);
});

test('findBends returns empty array on short, collapsed, or missing tracks without fabricating segments', () => {
  assert.deepEqual(findBends(null as unknown as Array<{ lat: number; lng: number }>), []);
  assert.deepEqual(findBends([]), []);
  assert.deepEqual(findBends([{ lat: 34.0, lng: -112.0 }]), []);

  // Zero-length collapsed track
  assert.deepEqual(
    findBends([
      { lat: 34.0, lng: -112.0 },
      { lat: 34.0, lng: -112.0 },
    ]),
    [],
  );

  // ~80 m sharp corner (< 120 m needed for 60 m approach + 60 m departure)
  const shortCorner = [
    { lat: 0, lng: 0 },
    { lat: 0.00036, lng: 0 },
    { lat: 0.00036, lng: 0.00036 },
  ];
  assert.ok(totalDistanceKm(shortCorner) < 0.12);
  assert.deepEqual(findBends(shortCorner), []);
});

test('findBends detects a hairpin as a single strongest bend with clean output shape', () => {
  // Go North ~200 m, shift East ~10 m, return South ~200 m.
  const hairpin = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0018, lng: -112.0 },
    { lat: 34.0018, lng: -111.99989 },
    { lat: 34.0, lng: -111.99989 },
  ];

  const bends = findBends(hairpin);
  assert.equal(bends.length, 1);

  const bend = bends[0];
  assert.deepEqual(Object.keys(bend).sort(), ['distanceKm', 'lat', 'lng', 'turnDegrees']);
  assert.ok(bend.turnDegrees >= 160 && bend.turnDegrees <= 180);
  assert.ok(Math.abs(bend.distanceKm - 0.205) < 0.025);
  assert.ok(Math.abs(bend.lat - 34.0018) < 0.0002);
  assert.ok(Math.abs(bend.lng - -111.999945) < 0.0002);
});

test('findBends wraps headings cleanly across south (±180 deg) and the antimeridian', () => {
  // Heading goes ~ -170 deg (SSW) then ~ +170 deg (SSE): real change is ~20 deg, not 340 deg.
  const gentleSouthWrap = [
    { lat: 0.002, lng: 0.00035 },
    { lat: 0.0, lng: 0.0 },
    { lat: -0.002, lng: 0.00035 },
  ];
  assert.deepEqual(findBends(gentleSouthWrap), []);

  // Straight eastbound crossing of the antimeridian.
  const straightAntimeridian = [
    { lat: 0, lng: 179.998 },
    { lat: 0, lng: -179.998 },
  ];
  assert.deepEqual(findBends(straightAntimeridian), []);

  // 90-degree turn right across the antimeridian (East -> North).
  const turnAntimeridian = [
    { lat: 0, lng: 179.998 },
    { lat: 0, lng: -179.999 },
    { lat: 0.002, lng: -179.999 },
  ];
  const bends = findBends(turnAntimeridian);
  assert.equal(bends.length, 1);
  assert.ok(Math.abs(bends[0].turnDegrees - 90) < 10);
  assert.ok(Math.abs(bends[0].distanceKm - 0.334) < 0.025);
  assert.ok(Math.abs(bends[0].lat - 0) < 0.0002);
  assert.ok(Math.abs(bends[0].lng) > 179.998);
});

test('findBends is symmetric under path reversal with absolute turn degrees', () => {
  // Asymmetric hairpin: ~150 m approach, ~10 m turn bar, ~250 m departure.
  const forward = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.00135, lng: -112.0 },
    { lat: 34.00135, lng: -111.99989 },
    { lat: 33.9991, lng: -111.99989 },
  ];
  const reversed = [...forward].reverse();
  const totalKm = totalDistanceKm(forward);

  const fwdBends = findBends(forward);
  const revBends = findBends(reversed);

  assert.equal(fwdBends.length, 1);
  assert.equal(revBends.length, 1);
  assert.ok(fwdBends[0].turnDegrees >= 60);
  assert.ok(revBends[0].turnDegrees >= 60);
  assert.ok(Math.abs(fwdBends[0].turnDegrees - revBends[0].turnDegrees) <= 2);
  assert.ok(Math.abs(fwdBends[0].distanceKm + revBends[0].distanceKm - totalKm) < 0.03);
  assert.ok(haversineMeters(fwdBends[0], revBends[0]) < 25);
});

test('findBends keeps distinct bends >140 m apart sorted by distanceKm and suppresses weaker nearby peaks', () => {
  // Two 90-degree corners separated by ~222 m (East 222 m -> North 222 m -> East 222 m).
  const twoCorners = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.002 },
    { lat: 0.002, lng: 0.002 },
    { lat: 0.002, lng: 0.004 },
  ];
  const bends = findBends(twoCorners);
  assert.equal(bends.length, 2);
  assert.ok(bends[0].distanceKm < bends[1].distanceKm);
  assert.ok(Math.abs(bends[0].turnDegrees - 90) < 10);
  assert.ok(Math.abs(bends[1].turnDegrees - 90) < 10);

  // Within 140 m: ~70 deg corner followed 100 m later by a ~170 deg hairpin -> keep only hairpin.
  const closePair = [
    { lat: 0, lng: 0 },
    { lat: 0, lng: 0.002 }, // ~222 m East
    { lat: 0.000845, lng: 0.002308 }, // ~100 m at ~70 deg left
    { lat: 0.000805, lng: 0.0024 }, // ~11 m shift
    { lat: -0.001, lng: 0.00174 }, // ~210 m back along opposite bearing (~180 deg turn)
  ];
  const suppressed = findBends(closePair);
  assert.equal(suppressed.length, 1);
  assert.ok(suppressed[0].turnDegrees >= 140);
});

test('findBends rejects invalid coordinates on non-trivial tracks', () => {
  assert.throws(
    () => findBends([{ lat: 91, lng: 0 }, { lat: 0, lng: 0 }]),
    RangeError,
  );
  assert.throws(
    () => findBends([{ lat: 0, lng: 0 }, { lat: 0, lng: 181 }]),
    RangeError,
  );
});
