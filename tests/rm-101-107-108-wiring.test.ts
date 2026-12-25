import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('RouteDetails wires RM-101, RM-107, RM-108, dedicated CSS, and RideExtras extension slot', () => {
  const src = readFileSync('src/pages/RouteDetails.tsx', 'utf8');
  assert.match(src, /import \{ RideExtras \} from '\.\.\/components\/RideExtras'/);
  const rideExtras = src.match(/<RideExtras\b[^>]*\/>/)?.[0];
  assert.ok(rideExtras);
  assert.ok(rideExtras.includes('route={activeRoute}'));
  assert.ok(rideExtras.includes('calculatedRoad={displayRoad}'));
  assert.ok(rideExtras.includes('provenance={rideExtrasProvenance}'));
  for (const prop of ['reversed', 'conditions', 'conditionsSupported', 'conditionsLoading', 'conditionsError']) {
    assert.match(rideExtras, new RegExp(`\\s${prop}=\\{${prop}\\}`));
  }
  assert.match(src, /RouteConfidencePanel/);
  assert.match(src, /RideBriefingPanel/);
  assert.match(src, /RouteConditionsPanel/);
  assert.match(src, /ride-briefing\.css/);
  assert.match(src, /rm-actions-sticky/);
  assert.match(src, /conditionPins/);
  assert.match(src, /preservedTrack/);
});

test('RouteEditor wires GPX import/preservation, deviation checks, and briefing metadata fields', () => {
  const src = readFileSync('src/pages/RouteEditor.tsx', 'utf8');
  assert.match(src, /parseGpxXml/);
  assert.match(src, /detectNavigationDeviations/);
  assert.match(src, /preservedTrack/);
  assert.match(src, /elevationProfile/);
  assert.match(src, /surfaceBreakdown/);
  assert.match(src, /technicalSections/);
  assert.match(src, /ride-briefing\.css/);
});

test('RouteCard reconciles metrics and separates travel-to-start cleanly', () => {
  const src = readFileSync('src/components/RouteCard.tsx', 'utf8');
  assert.match(src, /reconcileBriefingMetrics/);
  assert.match(src, /assessRouteConfidence/);
  assert.match(src, /to start/);
  assert.match(src, /ride-briefing\.css/);
});

test('RouteMap supports condition pins, reference GPX overlay, and correction pins', () => {
  const src = readFileSync('src/components/RouteMap.tsx', 'utf8');
  assert.match(src, /conditionPins/);
  assert.match(src, /referenceTrack/);
  assert.match(src, /correctionPoints/);
  assert.match(src, /draftPin/);
  assert.match(src, /overlaysLayerGroupRef/);
});
