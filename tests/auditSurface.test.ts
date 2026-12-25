import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSurface } from '../scripts/audit-surface.mjs';
import { haversineMeters } from '../scripts/catalog-corridors.mjs';
import { sampleTrack } from '../scripts/catalog-terrain.mjs';

function makeFeature(objectId, surface, paths) {
  return {
    attributes: {
      OBJECTID: objectId,
      SurfaceType_Value: surface,
    },
    geometry: { paths },
  };
}

test('auditSurface matches each sample to the nearest surface and scales sampling ~20 m', () => {
  const track = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.001, lng: -112.0 }, // ~111 m north -> ~6 intervals / 7 samples
  ];
  const expectedSamples = sampleTrack(
    track,
    (haversineMeters(track[0], track[1]) / 1000) * 12.5,
  ).length;

  const features = [
    makeFeature(1, 'Asphalt', [
      [
        [-112.0, 34.0],
        [-112.0, 34.0005],
      ],
    ]),
    makeFeature(2, 'Gravel', [
      [
        [-112.0, 34.0005],
        [-112.0, 34.001],
      ],
    ]),
    // Distant feature that should be pruned without winning any sample
    makeFeature(3, 'Dirt', [
      [
        [-113.0, 35.0],
        [-113.0, 35.01],
      ],
    ]),
  ];

  const result = auditSurface(track, features);

  assert.equal(result.samples, expectedSamples);
  assert.ok(result.maxMeters < 1, `expected track on centerlines, got ${result.maxMeters} m`);
  assert.equal(result.counts.Asphalt + result.counts.Gravel, result.samples);
  assert.ok(result.counts.Asphalt > 0);
  assert.ok(result.counts.Gravel > 0);
  assert.equal(result.counts.Dirt, undefined);
});

test('auditSurface reports maxMeters for offset track samples', () => {
  const track = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0002, lng: -112.0 },
  ];
  const offsetLat = 34.0 + 0.0005; // ~55.6 m north of track start
  const features = [
    makeFeature(10, 'Paved - Chip Seal', [
      [
        [-112.0, offsetLat],
        [-112.0, offsetLat + 0.0002],
      ],
    ]),
  ];

  const result = auditSurface(track, features);
  assert.equal(result.samples, 3);
  assert.deepEqual(result.counts, { 'Paved - Chip Seal': 3 });
  assert.ok(result.maxMeters > 50 && result.maxMeters < 60, `unexpected maxMeters=${result.maxMeters}`);
});

test('auditSurface maps missing, null, empty, and blank SurfaceType_Value to Unknown', () => {
  const track = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0004, lng: -112.0 },
  ];
  const cases = [
    { attributes: { OBJECTID: 1 }, geometry: { paths: [[[-112.0, 34.0], [-112.0, 34.0004]]] } },
    makeFeature(2, null, [[[-112.0, 34.0], [-112.0, 34.0004]]]),
    makeFeature(3, '', [[[-112.0, 34.0], [-112.0, 34.0004]]]),
    makeFeature(4, '   ', [[[-112.0, 34.0], [-112.0, 34.0004]]]),
  ];

  for (const feature of cases) {
    const result = auditSurface(track, [feature]);
    assert.deepEqual(result.counts, { Unknown: result.samples });
  }
});

test('auditSurface preserves exact non-blank surface text', () => {
  const track = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0002, lng: -112.0 },
  ];
  const features = [
    makeFeature(1, ' Aggregate / Gravel ', [[[-112.0, 34.0], [-112.0, 34.0002]]]),
  ];

  const result = auditSurface(track, features);
  assert.deepEqual(result.counts, { ' Aggregate / Gravel ': result.samples });
});

test('auditSurface supports multipart Esri geometry.paths', () => {
  const track = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0005, lng: -112.0 },
  ];
  const features = [
    // Slightly offset single-part asphalt feature (~22 m east)
    makeFeature(1, 'Asphalt', [
      [
        [-111.99976, 34.0],
        [-111.99976, 34.0005],
      ],
    ]),
    // Multipart gravel feature: first part far away, second part directly on track
    makeFeature(2, 'Gravel', [
      [
        [-112.5, 34.5],
        [-112.5, 34.501],
      ],
      [
        [-112.0, 34.0],
        [-112.0, 34.0005],
      ],
    ]),
  ];

  const result = auditSurface(track, features);
  assert.deepEqual(result.counts, { Gravel: result.samples });
  assert.ok(result.maxMeters < 1);
});

test('auditSurface rejects invalid track and feature geometry inputs', () => {
  const validTrack = [
    { lat: 34.0, lng: -112.0 },
    { lat: 34.0002, lng: -112.0 },
  ];
  const validFeature = makeFeature(1, 'Asphalt', [
    [
      [-112.0, 34.0],
      [-112.0, 34.0002],
    ],
  ]);

  // Invalid tracks
  assert.throws(() => auditSurface(null, [validFeature]));
  assert.throws(() => auditSurface([], [validFeature]));
  assert.throws(() => auditSurface([validTrack[0]], [validFeature]));
  assert.throws(() => auditSurface([{ lat: 91, lng: -112 }, validTrack[1]], [validFeature]));
  assert.throws(() => auditSurface([{ lat: 34, lng: -181 }, validTrack[1]], [validFeature]));
  assert.throws(() => auditSurface([{ lat: Number.NaN, lng: -112 }, validTrack[1]], [validFeature]));
  assert.throws(() => auditSurface([validTrack[0], validTrack[0]], [validFeature]));

  // Invalid features
  assert.throws(() => auditSurface(validTrack, null));
  assert.throws(() => auditSurface(validTrack, []));
  assert.throws(() => auditSurface(validTrack, [null]));
  assert.throws(() => auditSurface(validTrack, [{ attributes: { OBJECTID: 1 } }]));
  assert.throws(() => auditSurface(validTrack, [makeFeature(1, 'Asphalt', [])]));
  assert.throws(() => auditSurface(validTrack, [makeFeature(1, 'Asphalt', [[[-112.0, 34.0]]])]));
  assert.throws(() =>
    auditSurface(validTrack, [makeFeature(1, 'Asphalt', [[[-112.0], [-112.0, 34.0]]])]),
  );
  assert.throws(() =>
    auditSurface(validTrack, [makeFeature(1, 'Asphalt', [[[-181, 34.0], [-112.0, 34.0]]])]),
  );
  assert.throws(() =>
    auditSurface(validTrack, [makeFeature(1, 'Asphalt', [[[-112.0, 91], [-112.0, 34.0]]])]),
  );
  assert.throws(() =>
    auditSurface(validTrack, [makeFeature(1, 'Asphalt', [[[-112.0, Number.NaN], [-112.0, 34.0]]])]),
  );
});
