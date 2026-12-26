import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import type { LatLng } from '../src/types.ts';

const REVIEWED_AT = '2026-12-26T01:20:00Z';
const UTAH_ROADS_URL =
  'https://services1.arcgis.com/99lidPhWCzftIe9K/arcgis/rest/services/UtahRoads/FeatureServer/0';
const UDOT_ALRS_URL =
  'https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0';
const COLORADO_RIVER_OSM_URL =
  'https://www.openstreetmap.org/?mlat=38.81093&mlon=-109.30518#map=16/38.81093/-109.30518';

interface UtahWarningCase {
  id: string;
  title: string;
  waypoints: readonly LatLng[];
  requiredPhrases: readonly string[];
  requiredSourceUrls: readonly string[];
  forbiddenTerms?: RegExp;
  maxLength?: number;
}

const DEFAULT_FORBIDDEN_TERMS =
  /\b(gravel|asphalt|dirt|unpaved|paved|legal|illegal|permitted|prohibited)\b/i;

const CASES: readonly UtahWarningCase[] = [
  {
    id: '239071f0-77ab-4b21-93f4-321e1668c13a',
    title: 'Colorado River Scenic Byway',
    waypoints: [
      { lat: 38.605039, lng: -109.5737 },
      { lat: 38.684, lng: -109.422128 },
      { lat: 38.807345, lng: -109.2672 },
      { lat: 38.969293, lng: -109.3201 },
    ],
    requiredPhrases: [
      'The SR 128 side trip via Triangle and Shura returns to the same junction.',
      'Utah Roads lists Triangle as dirt.',
      'Continuous pavement is unconfirmed',
      'returns to the same junction',
      'Navigation apps may take a different path.',
      'Compare with the saved track and check access and fuel before leaving the highway.',
      'Triangle',
      'Shura',
      'SR 128',
    ],
    requiredSourceUrls: [COLORADO_RIVER_OSM_URL, UTAH_ROADS_URL, UDOT_ALRS_URL],
    forbiddenTerms: /\b(gravel|asphalt|unpaved|paved|legal|illegal|permitted|prohibited)\b/i,
    maxLength: 279,
  },
  {
    id: 'd1d4942a-f344-4eeb-8c6a-acf9f3675745',
    title: 'Flaming Gorge-Uintas Byway',
    waypoints: [
      { lat: 40.4555, lng: -109.528532 },
      { lat: 40.819084, lng: -109.542549 },
      { lat: 40.991877, lng: -109.4556 },
    ],
    requiredPhrases: [
      'US 191',
      '10020',
      'East Park',
      'RCL Road',
      'Continuous pavement is unconfirmed',
      'seasonal access',
      'gates',
    ],
    requiredSourceUrls: [UTAH_ROADS_URL, UDOT_ALRS_URL],
  },
  {
    id: 'd4b71019-bce6-448f-a459-d7e3d52dd0dd',
    title: 'Utah State Route 44 (Sheep Creek)',
    waypoints: [
      { lat: 40.8691, lng: -109.4829 },
      { lat: 40.9189, lng: -109.6872 },
      { lat: 40.988, lng: -109.7226 },
    ],
    requiredPhrases: [
      'Swett Ranch Road',
      'SR 44',
      'Continuous pavement is unconfirmed',
      'side trip',
    ],
    requiredSourceUrls: [UTAH_ROADS_URL, UDOT_ALRS_URL],
  },
];

for (const entry of CASES) {
  test(`RM-003/107 ${entry.title} matches exact ID, title, and ordered pins in either direction`, () => {
    const forward = reviewedRoadGuidance({
      id: entry.id,
      title: entry.title,
      waypoints: [...entry.waypoints],
    });
    const reverse = reviewedRoadGuidance({
      id: entry.id,
      title: entry.title,
      waypoints: [...entry.waypoints].reverse(),
    });

    assert.ok(forward);
    assert.deepEqual(reverse, forward);
    assert.equal(forward.reviewedAt, REVIEWED_AT);

    for (const phrase of entry.requiredPhrases) {
      assert.ok(
        forward.text.includes(phrase),
        `Expected guidance text for ${entry.title} to include "${phrase}"`,
      );
    }

    if (entry.maxLength !== undefined) {
      assert.ok(
        forward.text.length <= entry.maxLength,
        `Expected guidance text for ${entry.title} to be at most ${entry.maxLength} characters (got ${forward.text.length})`,
      );
    }

    assert.doesNotMatch(
      forward.text,
      entry.forbiddenTerms ?? DEFAULT_FORBIDDEN_TERMS,
    );

    const urls = forward.sources.map((s) => s.url);
    for (const url of entry.requiredSourceUrls) {
      assert.ok(
        urls.includes(url),
        `Expected sources for ${entry.title} to include ${url}`,
      );
    }
  });

  test(`RM-003/107 ${entry.title} fails closed when ID, title, order, or pins change`, () => {
    assert.equal(
      reviewedRoadGuidance({
        id: '00000000-0000-0000-0000-000000000000',
        title: entry.title,
        waypoints: [...entry.waypoints],
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: `${entry.title} (edited)`,
        waypoints: [...entry.waypoints],
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: entry.title,
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: entry.title,
        waypoints: [],
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: entry.title,
        waypoints: entry.waypoints.slice(0, -1),
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: entry.title,
        waypoints: [...entry.waypoints, entry.waypoints[entry.waypoints.length - 1]],
      }),
      null,
    );

    const reordered = [...entry.waypoints];
    [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: entry.title,
        waypoints: reordered,
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: entry.id,
        title: entry.title,
        waypoints: [...reordered].reverse(),
      }),
      null,
    );

    for (let i = 0; i < entry.waypoints.length; i += 1) {
      const shiftedForward = entry.waypoints.map((p, idx) =>
        idx === i ? { lat: p.lat + 0.0001, lng: p.lng } : p,
      );
      const shiftedReverse = [...shiftedForward].reverse();

      assert.equal(
        reviewedRoadGuidance({
          id: entry.id,
          title: entry.title,
          waypoints: shiftedForward,
        }),
        null,
        `Expected forward shifted pin ${i} to fail closed for ${entry.title}`,
      );
      assert.equal(
        reviewedRoadGuidance({
          id: entry.id,
          title: entry.title,
          waypoints: shiftedReverse,
        }),
        null,
        `Expected reverse shifted pin ${i} to fail closed for ${entry.title}`,
      );
    }
  });
}
