import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { auditIgnRoad } from '../scripts/ign-road-audit.mjs';

const ALLOWED_NATURES = [
  'Route à 1 chaussée',
  'Route à 2 chaussées',
  'Bretelle',
  'Rond-point',
];

function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

// Synthetic ~500.38 m north-south track inside metropolitan France (45.0° N, 5.0° E).
// With distanceKm = 0.5, sampleTrack (<= 250 m spacing) produces 3 samples:
//   i = 0: lat 45.00000, lng 5.00000, distanceKm 0
//   i = 1: lat 45.00225, lng 5.00000, distanceKm 0.25
//   i = 2: lat 45.00450, lng 5.00000, distanceKm 0.5
const SYNTHETIC_TRACK = [
  { lat: 45.0, lng: 5.0 },
  { lat: 45.0045, lng: 5.0 },
];
const SYNTHETIC_POLYLINE = encodePolyline5(SYNTHETIC_TRACK);
const SYNTHETIC_SHA256 = sha256Hex(SYNTHETIC_POLYLINE);
const SYNTHETIC_ROW = {
  id: 'synthetic-fr-001',
  polyline: SYNTHETIC_POLYLINE,
  distanceKm: 0.5,
};

type IgnFeatureOverrides = {
  id?: string;
  cleabs?: string;
  coords?: number[][];
  nature?: string;
  prive?: boolean;
  acces_vehicule_leger?: string;
  methode_d_acquisition_altimetrique?: string;
  etat_de_l_objet?: string;
};

function makeIgnFeature(overrides: IgnFeatureOverrides = {}) {
  const properties: Record<string, unknown> = {
    cleabs: overrides.cleabs ?? overrides.id ?? 'TRONROUT000000000001',
    nature: overrides.nature ?? 'Route à 1 chaussée',
    prive: overrides.prive ?? false,
    acces_vehicule_leger: overrides.acces_vehicule_leger ?? 'Libre',
    methode_d_acquisition_altimetrique:
      overrides.methode_d_acquisition_altimetrique ?? 'Stéréopréparation',
  };
  // WFS responses are filtered to "En service" so etat_de_l_objet is normally omitted.
  if (overrides.etat_de_l_objet !== undefined) {
    properties.etat_de_l_objet = overrides.etat_de_l_objet;
  }
  return {
    type: 'Feature',
    id: overrides.id ?? 'troncon_de_route.1',
    properties,
    geometry: {
      type: 'LineString',
      coordinates: overrides.coords ?? [
        [5.0, 45.0, 100],
        [5.0, 45.0045, 160],
      ],
    },
  };
}

function assertFailureShape(result: ReturnType<typeof auditIgnRoad>) {
  assert.equal(result.ok, false);
  assert.ok(Array.isArray(result.failures));
  assert.ok(result.failures.length > 0);
  assert.equal(result.entry ?? null, null);
}

test('auditIgnRoad interpolates heights to rounded feet and binds entry to polyline sha256', () => {
  // Endpoints 100 m -> 160 m over 0.5 km:
  //   0.00 km: 100 m -> 328.084 ft -> 328 ft
  //   0.25 km: 130 m -> 426.509 ft -> 427 ft
  //   0.50 km: 160 m -> 524.934 ft -> 525 ft
  // Grade: 30 m / 250 m = 12.0% (under 15% limit).
  const result = auditIgnRoad(SYNTHETIC_ROW, [makeIgnFeature()]);

  assert.equal(result.ok, true);
  assert.ok(result.maxOffsetM < 0.01, `expected near-zero offset, got ${result.maxOffsetM} m`);
  assert.ok(
    result.maxGradePercent >= 11 && result.maxGradePercent <= 13,
    `expected ~12% grade, got ${result.maxGradePercent}%`,
  );
  assert.deepEqual(result.failures, []);
  assert.deepEqual(result.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);
});

test('auditIgnRoad accepts all allowed nature values and excludes other natures', () => {
  for (const nature of ALLOWED_NATURES) {
    const result = auditIgnRoad(SYNTHETIC_ROW, [makeIgnFeature({ nature })]);
    assert.equal(result.ok, true, `expected nature "${nature}" to pass`);
    assert.deepEqual(result.failures, []);
    assert.deepEqual(result.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);
  }

  for (const nature of ['Chemin', 'Sentier', 'Escalier', 'Autoroute']) {
    const result = auditIgnRoad(SYNTHETIC_ROW, [makeIgnFeature({ nature })]);
    assertFailureShape(result);
  }
});

test('auditIgnRoad allows omitted or En service etat_de_l_objet and excludes other states', () => {
  const omitted = auditIgnRoad(SYNTHETIC_ROW, [makeIgnFeature()]);
  assert.equal(omitted.ok, true);
  assert.deepEqual(omitted.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);

  const explicit = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({ etat_de_l_objet: 'En service' }),
  ]);
  assert.equal(explicit.ok, true);
  assert.deepEqual(explicit.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);

  const notInService = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({ etat_de_l_objet: 'En construction' }),
  ]);
  assertFailureShape(notInService);
  const missing = makeIgnFeature();
  Object.assign(missing.properties, { etat_de_l_objet: null });
  assertFailureShape(auditIgnRoad(SYNTHETIC_ROW, [missing]));
});

test('auditIgnRoad scales longitude by cos(lat) and rejects offsets above 25 m', () => {
  // At 45° N: 0.0003° lng ≈ 23.6 m (<= 25 m with cos(45°) scaling; ~33.4 m without).
  const withinLimit = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      coords: [
        [5.0003, 45.0, 100],
        [5.0003, 45.0045, 160],
      ],
    }),
  ]);
  assert.equal(withinLimit.ok, true);
  assert.ok(withinLimit.maxOffsetM > 22 && withinLimit.maxOffsetM <= 25);
  assert.deepEqual(withinLimit.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);

  // At 45° N: 0.0004° lng ≈ 31.5 m (> 25 m).
  const beyondLimit = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      coords: [
        [5.0004, 45.0, 100],
        [5.0004, 45.0045, 160],
      ],
    }),
  ]);
  assertFailureShape(beyondLimit);
  assert.ok(beyondLimit.maxOffsetM > 25);
});

test('auditIgnRoad rejects grades above 15%', () => {
  // 100 m -> 180 m over 0.5 km gives 40 m rise per 250 m step = 16.0% grade.
  const steep = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      coords: [
        [5.0, 45.0, 100],
        [5.0, 45.0045, 180],
      ],
    }),
  ]);
  assertFailureShape(steep);
  assert.ok(steep.maxGradePercent > 15);
});

test('auditIgnRoad excludes private features and non-Libre light-vehicle access', () => {
  const onlyPrivate = auditIgnRoad(SYNTHETIC_ROW, [makeIgnFeature({ prive: true })]);
  assertFailureShape(onlyPrivate);

  const privateCloserThanPublic = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      id: 'private.1',
      cleabs: 'PRIV1',
      prive: true,
      coords: [
        [5.0, 45.0, 500],
        [5.0, 45.0045, 500],
      ],
    }),
    makeIgnFeature({
      id: 'public.1',
      cleabs: 'PUB1',
      prive: false,
      coords: [
        [5.0001, 45.0, 100],
        [5.0001, 45.0045, 160],
      ],
    }),
  ]);
  assert.equal(privateCloserThanPublic.ok, true);
  assert.deepEqual(privateCloserThanPublic.entry, [
    SYNTHETIC_SHA256,
    [328, 427, 525],
    'ign-bdtopo',
  ]);

  const restrictedAccess = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({ acces_vehicule_leger: 'Interdit' }),
  ]);
  assertFailureShape(restrictedAccess);
});

test('auditIgnRoad excludes segments with negative endpoint elevations', () => {
  const negativeStart = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      coords: [
        [5.0, 45.0, -5],
        [5.0, 45.0045, 20],
      ],
    }),
  ]);
  assertFailureShape(negativeStart);

  const negativeEnd = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      coords: [
        [5.0, 45.0, 20],
        [5.0, 45.0045, -5],
      ],
    }),
  ]);
  assertFailureShape(negativeEnd);

  const fallbackToValid = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      id: 'negative.1',
      cleabs: 'NEG1',
      coords: [
        [5.0, 45.0, -10],
        [5.0, 45.0045, 10],
      ],
    }),
    makeIgnFeature({
      id: 'positive.1',
      cleabs: 'POS1',
      coords: [
        [5.0001, 45.0, 100],
        [5.0001, 45.0045, 160],
      ],
    }),
  ]);
  assert.equal(fallbackToValid.ok, true);
  assert.deepEqual(fallbackToValid.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);
});

test('auditIgnRoad excludes Pas de Z features even when closer than valid roads', () => {
  const onlyNoZ = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      methode_d_acquisition_altimetrique: 'Pas de Z',
      coords: [
        [5.0, 45.0, -1000],
        [5.0, 45.0045, -1000],
      ],
    }),
  ]);
  assertFailureShape(onlyNoZ);

  const noZCloserThanValid = auditIgnRoad(SYNTHETIC_ROW, [
    makeIgnFeature({
      id: 'noz.1',
      cleabs: 'NOZ1',
      methode_d_acquisition_altimetrique: 'Pas de Z',
      coords: [
        [5.0, 45.0, -1000],
        [5.0, 45.0045, -1000],
      ],
    }),
    makeIgnFeature({
      id: 'valid.1',
      cleabs: 'VAL1',
      coords: [
        [5.0001, 45.0, 100],
        [5.0001, 45.0045, 160],
      ],
    }),
  ]);
  assert.equal(noZCloserThanValid.ok, true);
  assert.deepEqual(noZCloserThanValid.entry, [SYNTHETIC_SHA256, [328, 427, 525], 'ign-bdtopo']);
});
