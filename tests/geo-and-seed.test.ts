import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGoogleDirectionsUrl,
  haversineKm,
  lookupLocalPlace,
  nextStageNumber,
  parseCoordString,
  polylineDistanceKm,
} from '../src/lib/geo.ts';
import { createSeedState, SEED_ROUTES } from '../src/data/seed.ts';

test('exact gazetteer lookup prevents Peoria, Yarnell, and single-digit regressions', () => {
  const peoria = lookupLocalPlace('Peoria');
  assert.ok(peoria);
  assert.equal(peoria.label, 'Peoria, AZ');

  for (const zip of ['85383', '85382', '85345']) {
    const hit = lookupLocalPlace(zip);
    assert.ok(hit, `Expected ZIP ${zip} to resolve`);
    assert.match(hit.label, /^Peoria, AZ/, `ZIP ${zip} should resolve to Peoria, got ${hit.label}`);
  }

  const yarnell = lookupLocalPlace('Yarnell');
  assert.ok(yarnell);
  assert.equal(yarnell.label, 'Yarnell, AZ');

  const yarnellZip = lookupLocalPlace('85362');
  assert.ok(yarnellZip);
  assert.match(yarnellZip.label, /^Yarnell, AZ/);

  const wickenburg = lookupLocalPlace('Wickenburg');
  assert.ok(wickenburg);
  assert.equal(wickenburg.label, 'Wickenburg, AZ');

  // Single digit must NOT falsely match Phoenix
  assert.equal(lookupLocalPlace('8'), null);
  assert.equal(lookupLocalPlace('ph'), null);

  // Explicit coords work and out-of-range fails
  assert.deepEqual(parseCoordString('33.9686, -112.7296'), { lat: 33.9686, lng: -112.7296 });
  assert.equal(parseCoordString('99, -112'), null);
});

test('all 9 seeded Arizona stages have unique artwork and distinct stage numbers', () => {
  assert.ok(SEED_ROUTES.length >= 9);

  const images = new Set(SEED_ROUTES.map((r) => r.heroImage));
  assert.equal(
    images.size,
    SEED_ROUTES.length,
    `Expected ${SEED_ROUTES.length} unique heroImage paths, got ${images.size}: ${[...images].join(', ')}`,
  );

  const stageNums = new Set(SEED_ROUTES.map((r) => r.stageNumber));
  assert.equal(stageNums.size, SEED_ROUTES.length, 'Stage numbers must be unique');

  const seed = createSeedState();
  assert.equal(seed.version, 2);
});

test('nextStageNumber avoids duplicates after deleting an earlier stage', () => {
  const afterDelete = [
    { stageNumber: '01' },
    { stageNumber: '03' },
    { stageNumber: '09' },
  ];
  assert.equal(nextStageNumber(afterDelete), '10');
  assert.equal(nextStageNumber([]), '01');
});

test('distance calculation and Google Maps URL retain intermediate waypoints', () => {
  const wickenburg = { lat: 33.9686, lng: -112.7296 };
  const yarnell = { lat: 34.2226, lng: -112.7478 };
  const prescott = { lat: 34.54, lng: -112.4685 };

  const leg = haversineKm(wickenburg, yarnell);
  assert.ok(leg > 20 && leg < 40, `Unexpected leg distance: ${leg}`);

  const total = polylineDistanceKm([wickenburg, yarnell, prescott]);
  assert.ok(total > leg);

  const url = buildGoogleDirectionsUrl([wickenburg, yarnell, prescott]);
  assert.match(url, /waypoints=/);
  assert.match(url, /34\.2226/);
});
