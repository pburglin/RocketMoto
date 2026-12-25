import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reviewTerrainProfile,
  sampleTrack,
  terrariumFeet,
  terrariumPixel,
} from '../scripts/catalog-terrain.mjs';

test('sampleTrack keeps exact endpoints and spaces samples at most 0.25 km apart', () => {
  const path = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0, lng: -111.995 },
    { lat: 34.0, lng: -111.99 },
  ];
  const samples = sampleTrack(path, 1.0);

  assert.equal(samples.length, 5);
  assert.deepEqual(samples[0], { lat: 34.0, lng: -112.0, distanceKm: 0 });
  assert.deepEqual(samples[samples.length - 1], { lat: 34.0, lng: -111.99, distanceKm: 1.0 });

  for (let i = 1; i < samples.length; i += 1) {
    const step = samples[i].distanceKm - samples[i - 1].distanceKm;
    assert.ok(step > 0 && step <= 0.25);
  }
  assert.deepEqual(
    samples.map((s) => s.distanceKm),
    [0, 0.25, 0.5, 0.75, 1.0],
  );
});

test('sampleTrack rounds intermediate distances to 4 decimals and handles short tracks', () => {
  const path = [
    { lat: 35.0, lng: -111.5 },
    { lat: 35.01, lng: -111.5 },
  ];

  const shortSamples = sampleTrack(path, 0.123456);
  assert.equal(shortSamples.length, 2);
  assert.equal(shortSamples[0].distanceKm, 0);
  assert.equal(shortSamples[1].distanceKm, 0.123456);

  const unevenSamples = sampleTrack(path, 0.7);
  assert.equal(unevenSamples.length, 4); // ceil(0.7 / 0.25) = 3 intervals
  assert.deepEqual(
    unevenSamples.map((s) => s.distanceKm),
    [0, 0.2333, 0.4667, 0.7],
  );
});

test('sampleTrack scales proportionally along actual cumulative haversine lengths', () => {
  // Middle segment is twice as long in latitude as the first segment.
  const path = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0, lng: -112.0 }, // zero-length duplicate inside track
    { lat: 34.01, lng: -112.0 },
    { lat: 34.03, lng: -112.0 },
  ];
  const samples = sampleTrack(path, 0.6);

  assert.equal(samples.length, 4); // 3 intervals of 0.2 km
  assert.ok(Math.abs(samples[1].lat - 34.01) < 1e-6);
  assert.ok(Math.abs(samples[2].lat - 34.02) < 1e-6);
  assert.equal(samples[3].lat, 34.03);
  assert.deepEqual(
    samples.map((s) => s.distanceKm),
    [0, 0.2, 0.4, 0.6],
  );
});

test('sampleTrack wraps cleanly across the antimeridian', () => {
  const path = [
    { lat: 0, lng: 179.99 },
    { lat: 0, lng: -179.99 },
  ];
  const samples = sampleTrack(path, 0.5);

  assert.equal(samples.length, 3);
  assert.equal(samples[0].lng, 179.99);
  assert.ok(Math.abs(Math.abs(samples[1].lng) - 180) < 1e-9);
  assert.equal(samples[2].lng, -179.99);
});

test('sampleTrack rejects invalid or collapsed inputs', () => {
  assert.throws(() => sampleTrack(null, 1));
  assert.throws(() => sampleTrack([], 1));
  assert.throws(() => sampleTrack([{ lat: 34, lng: -112 }], 1));
  assert.throws(() => sampleTrack([{ lat: 34, lng: -112 }, { lat: 35, lng: -112 }], 0));
  assert.throws(() => sampleTrack([{ lat: 34, lng: -112 }, { lat: 35, lng: -112 }], -1));
  assert.throws(() => sampleTrack([{ lat: 34, lng: -112 }, { lat: 35, lng: -112 }], Number.NaN));
  assert.throws(() => sampleTrack([{ lat: 91, lng: 0 }, { lat: 35, lng: 0 }], 1));
  assert.throws(() => sampleTrack([{ lat: 34, lng: -181 }, { lat: 35, lng: 0 }], 1));
  assert.throws(() => sampleTrack([{ lat: 34, lng: -112 }, { lat: 34, lng: -112 }], 1));
});

test('terrariumPixel computes slippy tile and containing 256px pixel indices', () => {
  assert.deepEqual(terrariumPixel(0, 0, 0), { x: 0, y: 0, px: 128, py: 128 });
  assert.deepEqual(terrariumPixel(0, 0, 1), { x: 1, y: 1, px: 0, py: 0 });

  // Default zoom = 11 for equator / prime meridian
  assert.deepEqual(terrariumPixel(0, 0), { x: 1024, y: 1024, px: 0, py: 0 });

  // Clamps right edge lng=180 into valid tile and pixel indices
  assert.deepEqual(terrariumPixel(0, 180, 11), { x: 2047, y: 1024, px: 255, py: 0 });
  assert.deepEqual(terrariumPixel(0, -180, 11), { x: 0, y: 1024, px: 0, py: 0 });

  // Known Phoenix-area coordinate at default zoom 11
  const phx = terrariumPixel(33.4484, -112.074);
  assert.equal(phx.x, 386);
  assert.equal(phx.y, 821);
  assert.ok(phx.px >= 0 && phx.px <= 255);
  assert.ok(phx.py >= 0 && phx.py <= 255);
});

test('terrariumPixel validates inputs', () => {
  assert.throws(() => terrariumPixel(90, 0, 11));
  assert.throws(() => terrariumPixel(-86, 0, 11));
  assert.throws(() => terrariumPixel(Number.NaN, 0, 11));
  assert.throws(() => terrariumPixel(0, 181, 11));
  assert.throws(() => terrariumPixel(0, -181, 11));
  assert.throws(() => terrariumPixel(0, Number.POSITIVE_INFINITY, 11));
  assert.throws(() => terrariumPixel(0, 0, -1));
  assert.throws(() => terrariumPixel(0, 0, 11.5));
  assert.throws(() => terrariumPixel(0, 0, 23));
});

test('terrariumFeet converts Terrarium RGB to rounded feet and avoids -0', () => {
  assert.equal(Object.is(terrariumFeet(128, 0, 0), 0), true);
  assert.equal(terrariumFeet(129, 0, 0), 840);
  assert.equal(terrariumFeet(127, 0, 0), -840);
  assert.equal(terrariumFeet(128, 100, 0), 328);
  assert.equal(terrariumFeet(128, 0, 128), 2);
  assert.equal(terrariumFeet(0, 0, 0), -107507);
  assert.equal(terrariumFeet(255, 255, 255), 107507);
});

test('terrariumFeet validates RGB bytes', () => {
  assert.throws(() => terrariumFeet(-1, 0, 0));
  assert.throws(() => terrariumFeet(256, 0, 0));
  assert.throws(() => terrariumFeet(128.5, 0, 0));
  assert.throws(() => terrariumFeet(128, Number.NaN, 0));
  assert.throws(() => terrariumFeet(128, 0, '0' as unknown as number));
});

test('pixel lookup uses the containing cell and rejects excessive sampling requests', () => {
  assert.equal(terrariumPixel(0, -0.1, 0).px, 127);
  assert.throws(() => sampleTrack([{lat: 0, lng: 0}, {lat: 0, lng: 1}], Number.MAX_VALUE), RangeError);
});

test('reviewTerrainProfile accepts valid profiles including negative elevations', () => {
  const result = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: -282 },
      { distanceKm: 0.25, elevationFt: -160 },
      { distanceKm: 0.5, elevationFt: -40 },
      { distanceKm: 0.65, elevationFt: 20 },
    ],
    0.65,
  );
  assert.deepEqual(result, { ok: true, reason: '' });

  // Crossing zero elevation and descending back below sea level
  assert.deepEqual(
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 50 },
        { distanceKm: 0.25, elevationFt: -50 },
      ],
      0.25,
    ),
    { ok: true, reason: '' },
  );

  // Works directly with sampleTrack output
  const track = sampleTrack(
    [
      { lat: 34.0, lng: -112.0 },
      { lat: 34.01, lng: -112.0 },
    ],
    0.7,
  );
  const profile = track.map((pt, idx) => ({
    distanceKm: pt.distanceKm,
    elevationFt: 1000 + idx * 50,
  }));
  assert.deepEqual(reviewTerrainProfile(profile, 0.7), { ok: true, reason: '' });
});

test('reviewTerrainProfile enforces 250 m spacing plus 0.01 m tolerance', () => {
  assert.equal(
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 100 },
        { distanceKm: 0.25, elevationFt: 100 },
      ],
      0.25,
    ).ok,
    true,
  );

  assert.equal(
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 100 },
        { distanceKm: 0.250009, elevationFt: 100 },
      ],
      0.250009,
    ).ok,
    true,
  );

  const tooWide = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 100 },
      { distanceKm: 0.25002, elevationFt: 100 },
    ],
    0.25002,
  );
  assert.equal(tooWide.ok, false);
  assert.ok(tooWide.reason.length > 0);
  assert.equal(
    tooWide.reason,
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 0 },
        { distanceKm: 0.25, elevationFt: 0 },
        { distanceKm: 0.6, elevationFt: 0 },
      ],
      0.6,
    ).reason,
  );
});

test('reviewTerrainProfile enforces 15% maximum grade using 0.3048 m/ft', () => {
  // Over 250 m, 15% grade is 37.5 m (~123.0315 ft).
  assert.equal(
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 0 },
        { distanceKm: 0.25, elevationFt: 123 },
      ],
      0.25,
    ).ok,
    true,
  );
  assert.equal(
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 0 },
        { distanceKm: 0.25, elevationFt: -123 },
      ],
      0.25,
    ).ok,
    true,
  );
  assert.equal(
    reviewTerrainProfile(
      [
        { distanceKm: 0, elevationFt: 0 },
        { distanceKm: 0.25, elevationFt: 123.03 },
      ],
      0.25,
    ).ok,
    true,
  );

  const steepUp = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.25, elevationFt: 124 },
    ],
    0.25,
  );
  const steepDown = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.25, elevationFt: -123.04 },
    ],
    0.25,
  );
  assert.equal(steepUp.ok, false);
  assert.equal(steepDown.ok, false);
  assert.ok(steepUp.reason.length > 0);
  assert.equal(steepUp.reason, steepDown.reason);
});

test('reviewTerrainProfile rejects invalid route lengths and profile containers', () => {
  const validPair = [
    { distanceKm: 0, elevationFt: 10 },
    { distanceKm: 0.2, elevationFt: 10 },
  ];

  for (const badDist of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, null, undefined, '0.2']) {
    const res = reviewTerrainProfile(validPair, badDist as unknown as number);
    assert.equal(res.ok, false);
    assert.ok(res.reason.length > 0);
  }

  for (const badProfile of [null, undefined, {}, [], [{ distanceKm: 0, elevationFt: 10 }]]) {
    const res = reviewTerrainProfile(badProfile as unknown as Array<{ distanceKm: number; elevationFt: number }>, 0.2);
    assert.equal(res.ok, false);
    assert.ok(res.reason.length > 0);
  }
});

test('reviewTerrainProfile rejects nonfinite, empty, and incomplete samples', () => {
  const sparse = [
    { distanceKm: 0, elevationFt: 0 },
    ,
    { distanceKm: 0.2, elevationFt: 0 },
  ] as unknown as Array<{ distanceKm: number; elevationFt: number }>;

  const badProfiles = [
    sparse,
    [null, { distanceKm: 0.2, elevationFt: 0 }],
    [{ distanceKm: 0 }, { distanceKm: 0.2, elevationFt: 0 }],
    [{ elevationFt: 0 }, { distanceKm: 0.2, elevationFt: 0 }],
    [{ distanceKm: 0, elevationFt: '0' }, { distanceKm: 0.2, elevationFt: 0 }],
    [{ distanceKm: '0', elevationFt: 0 }, { distanceKm: 0.2, elevationFt: 0 }],
    [{ distanceKm: 0, elevationFt: Number.NaN }, { distanceKm: 0.2, elevationFt: 0 }],
    [{ distanceKm: 0, elevationFt: Number.POSITIVE_INFINITY }, { distanceKm: 0.2, elevationFt: 0 }],
    [{ distanceKm: 0, elevationFt: 0 }, { distanceKm: 0.2, elevationFt: Number.NEGATIVE_INFINITY }],
    [{ distanceKm: Number.NaN, elevationFt: 0 }, { distanceKm: 0.2, elevationFt: 0 }],
  ];

  for (const profile of badProfiles) {
    const res = reviewTerrainProfile(profile as unknown as Array<{ distanceKm: number; elevationFt: number }>, 0.2);
    assert.equal(res.ok, false);
    assert.ok(res.reason.length > 0);
  }
});

test('reviewTerrainProfile enforces exact endpoints and strictly increasing distances', () => {
  const badStart = reviewTerrainProfile(
    [
      { distanceKm: 0.0001, elevationFt: 0 },
      { distanceKm: 0.2, elevationFt: 0 },
    ],
    0.2,
  );
  assert.equal(badStart.ok, false);
  assert.ok(badStart.reason.length > 0);

  const badEndShort = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.1999, elevationFt: 0 },
    ],
    0.2,
  );
  const badEndLong = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.2001, elevationFt: 0 },
    ],
    0.2,
  );
  assert.equal(badEndShort.ok, false);
  assert.equal(badEndLong.ok, false);
  assert.equal(badEndShort.reason, badEndLong.reason);

  const duplicateDist = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.1, elevationFt: 0 },
      { distanceKm: 0.1, elevationFt: 0 },
      { distanceKm: 0.2, elevationFt: 0 },
    ],
    0.2,
  );
  const decreasingDist = reviewTerrainProfile(
    [
      { distanceKm: 0, elevationFt: 0 },
      { distanceKm: 0.15, elevationFt: 0 },
      { distanceKm: 0.1, elevationFt: 0 },
      { distanceKm: 0.2, elevationFt: 0 },
    ],
    0.2,
  );
  assert.equal(duplicateDist.ok, false);
  assert.equal(decreasingDist.ok, false);
  assert.equal(duplicateDist.reason, decreasingDist.reason);
});
