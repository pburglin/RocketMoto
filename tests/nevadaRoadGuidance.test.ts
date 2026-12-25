import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import type { LatLng } from '../src/types.ts';

const REVIEWED_AT = '2026-12-25T22:30:34Z';
const DISTANCE_PATTERN =
  /\b\d+(?:\.\d+)?\s*(?:m|mi|mile|miles|km|kilomet(?:er|re)s?|ft|feet|foot|yd|yards?)\b/i;

interface NevadaAdvisoryCase {
  id: string;
  title: string;
  waypoints: readonly LatLng[];
  requiredTextPattern: RegExp;
  expectedSourceUrl: string;
}

const CASES: readonly NevadaAdvisoryCase[] = [
  {
    id: 'd0f61c59-e2a3-4d9e-ad70-3287b5e384cc',
    title: 'Great Basin Highway (Ely to Pioche)',
    waypoints: [
      { lat: 39.24748, lng: -114.88866 },
      { lat: 38.491, lng: -114.663 },
      { lat: 37.92965, lng: -114.45182 },
    ],
    requiredTextPattern: /\bUS 93\b/,
    expectedSourceUrl:
      'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1',
  },
  {
    id: '354a14f1-b459-436e-b044-3d0ce9a7dd54',
    title: 'Loneliest Road West (Fallon to Austin)',
    waypoints: [
      { lat: 39.4735, lng: -118.77712 },
      { lat: 39.28943, lng: -118.40671 },
      { lat: 39.49332, lng: -117.06953 },
    ],
    requiredTextPattern: /Sand Mountain Road/,
    expectedSourceUrl:
      'https://www.openstreetmap.org/#map=15/39.28433/-118.40909',
  },
];

for (const route of CASES) {
  test(`RM-003 ${route.title} returns reviewed advisory in both directions`, () => {
    for (const waypoints of [route.waypoints, [...route.waypoints].reverse()]) {
      const guidance = reviewedRoadGuidance({
        id: route.id,
        title: route.title,
        waypoints,
      });
      assert.ok(guidance, 'expected advisory guidance to be returned');
      assert.equal(guidance.reviewedAt, REVIEWED_AT);
      assert.match(guidance.text, route.requiredTextPattern);
      assert.doesNotMatch(guidance.text, DISTANCE_PATTERN);
      assert.ok(
        guidance.sources.some((source) => source.url === route.expectedSourceUrl),
        `expected exact source URL ${route.expectedSourceUrl}`,
      );
    }
  });

  test(`RM-003 ${route.title} suppresses advisory for stale, absent, or mismatched data`, () => {
    const editedMiddlePin: LatLng[] = [
      route.waypoints[0],
      { lat: route.waypoints[1].lat + 0.001, lng: route.waypoints[1].lng },
      route.waypoints[2],
    ];
    const droppedPin = route.waypoints.slice(0, 2);

    assert.equal(
      reviewedRoadGuidance({
        id: route.id,
        title: route.title,
        waypoints: editedMiddlePin,
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: route.id,
        title: route.title,
        waypoints: droppedPin,
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: route.id,
        title: route.title,
        waypoints: [],
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: route.id,
        title: route.title,
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: route.id,
        title: `${route.title} (Edited)`,
        waypoints: route.waypoints,
      }),
      null,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: '00000000-0000-0000-0000-000000000000',
        title: route.title,
        waypoints: route.waypoints,
      }),
      null,
    );
  });
}
