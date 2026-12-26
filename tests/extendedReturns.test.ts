import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';

interface ExtendedReturnFixture {
  title: string;
  id: string;
  reviewedAt?: string;
  alternative?: 'evoTriangle';
  sourceCount?: number;
  landmarks?: readonly string[];
  pins: readonly { lat: number; lng: number }[];
  junction: { lat: number; lng: number };
}

const REVIEWED_AT = '2026-12-25T22:42:00Z';

const EXTENDED_RETURNS: readonly ExtendedReturnFixture[] = [
  {
    title: 'Tazekka National Park (Taza)',
    id: '35e6a3e6-7d83-49b9-be37-e8d71a62a9b9',
    pins: [
      { lat: 34.213, lng: -4.0103 },
      { lat: 34.091, lng: -4.161 },
      { lat: 34.0695, lng: -4.1225 },
    ],
    junction: { lat: 34.07277, lng: -4.12438 },
  },
  {
    title: 'Evo Triangle (North Wales)',
    alternative: 'evoTriangle',
    id: '3bb578be-2d0b-4d08-8584-5638469af958',
    pins: [
      { lat: 53.0258, lng: -3.5535 },
      { lat: 53.058, lng: -3.4892 },
      { lat: 53.095, lng: -3.5504 },
      { lat: 53.0472, lng: -3.6584 },
    ],
    junction: { lat: 53.0262, lng: -3.56137 },
  },
  {
    title: 'Ait Benhaddou & Ounila Valley',
    id: '4c41c983-3d18-4d47-813a-ca491193d7de',
    pins: [
      { lat: 31.2896, lng: -7.2356 },
      { lat: 31.129762, lng: -7.180893 },
      { lat: 31.047, lng: -7.1319 },
    ],
    junction: { lat: 31.1129, lng: -7.13709 },
  },
  {
    title: 'Colorado River Scenic Byway',
    reviewedAt: '2026-12-26T01:20:00Z',
    sourceCount: 3,
    id: '239071f0-77ab-4b21-93f4-321e1668c13a',
    pins: [
      { lat: 38.605039, lng: -109.5737 },
      { lat: 38.684, lng: -109.422128 },
      { lat: 38.807345, lng: -109.2672 },
      { lat: 38.969293, lng: -109.3201 },
    ],
    junction: { lat: 38.81093, lng: -109.30518 },
  },
  {
    title: 'Squaw Pass Road (Mount Blue Sky Byway)',
    id: '6a2bf043-3c24-45f1-9712-0f6b3aab5411',
    pins: [
      { lat: 39.633392, lng: -105.317281 },
      { lat: 39.678515, lng: -105.488082 },
      { lat: 39.742512, lng: -105.513602 },
    ],
    junction: { lat: 39.67994, lng: -105.47388 },
    reviewedAt: '2026-12-26T05:43:00Z',
    sourceCount: 2,
    landmarks: ['CR 422', 'Echo Lake'],
  },
  {
    title: 'A487 Machynlleth to Dolgellau (Cader Idris)',
    id: 'cc03dd1c-c946-44cc-a714-758421619b03',
    pins: [
      { lat: 52.59, lng: -3.8511 },
      { lat: 52.6688, lng: -3.8473 },
      { lat: 52.7429, lng: -3.8842 },
    ],
    junction: { lat: 52.66805, lng: -3.86818 },
    reviewedAt: '2026-12-26T05:43:00Z',
    landmarks: ['A487', 'B4405'],
  },
];

const UNIT_PATTERN =
  /\d\s*(?:km|mi|m|ft|yd|kilomet(?:er|re)s?|miles?|met(?:er|re)s?|feet|hours?|hr|hrs|minutes?|mins?)\b|\b(?:kilomet(?:er|re)s?|miles?|met(?:er|re)s?|feet|yards?|minutes?|hours?)\b/i;

const INTENT_PATTERN =
  /\b(?:intend(?:ed)?|intentional(?:ly)?|unintentional(?:ly)?|mistake|accidental(?:ly)?|meant to|by design)\b/i;

function expectedOsmUrl(junction: { lat: number; lng: number }): string {
  return `https://www.openstreetmap.org/?mlat=${junction.lat}&mlon=${junction.lng}#map=16/${junction.lat}/${junction.lng}`;
}

test('Extended return advisories match exact id, title, and pins in both directions', () => {
  const texts = new Set<string>();

  for (const ride of EXTENDED_RETURNS) {
    const forwardWaypoints = ride.pins.map((p) => ({ lat: p.lat, lng: p.lng }));
    const reverseWaypoints = [...forwardWaypoints].reverse();

    for (const waypoints of [forwardWaypoints, reverseWaypoints]) {
      const guidance = reviewedRoadGuidance({
        id: ride.id,
        title: ride.title,
        waypoints,
      });

      assert.ok(guidance, `Expected guidance for ${ride.title}`);
      assert.equal(guidance.reviewedAt, ride.reviewedAt ?? REVIEWED_AT, `${ride.title} reviewedAt mismatch`);
      assert.equal(guidance.alternative, ride.alternative, `${ride.title} preview mismatch`);

      assert.ok(
        guidance.text.includes('returns to the same junction'),
        `${ride.title} warning must include "returns to the same junction"`,
      );
      assert.ok(guidance.text.length <= 280, `${ride.title} warning should stay concise`);
      assert.match(guidance.text, /\baccess\b/i, `${ride.title} must remind riders to check access`);
      assert.match(guidance.text, /\bfuel\b/i, `${ride.title} must remind riders to check fuel`);
      assert.doesNotMatch(guidance.text, INTENT_PATTERN, `${ride.title} must not assert intent`);
      assert.doesNotMatch(guidance.text, UNIT_PATTERN, `${ride.title} must not include units`);

      if (ride.id === '3bb578be-2d0b-4d08-8584-5638469af958') {
        assert.match(guidance.text, /\bB4501\b/, 'Evo Triangle must mention B4501');
        assert.match(
          guidance.text,
          /\bnot a closed loop\b/i,
          'Evo Triangle must explicitly state it is not a closed loop',
        );
      }

      assert.equal(
        guidance.sources.length,
        ride.sourceCount ?? 1,
        `${ride.title} must include the junction link and any reviewed road inventories`,
      );
      for (const landmark of ride.landmarks ?? []) {
        assert.ok(guidance.text.includes(landmark), `${ride.title} must mention ${landmark}`);
      }
      if (ride.id === '6a2bf043-3c24-45f1-9712-0f6b3aab5411') {
        assert.match(guidance.sources[1].url, /^https:\/\/(?:www\.)?codot\.gov\//);
      }
      assert.equal(
        guidance.sources[0].url,
        expectedOsmUrl(ride.junction),
        `${ride.title} source URL must point to the supplied junction on OpenStreetMap`,
      );
    }

    const forwardGuidance = reviewedRoadGuidance({
      id: ride.id,
      title: ride.title,
      waypoints: forwardWaypoints,
    });
    texts.add(forwardGuidance!.text);

    // Outside the shared 1e-5 degree tolerance: wrong title, empty pins, modified pin, missing pin, wrong id
    assert.equal(
      reviewedRoadGuidance({ id: ride.id, title: 'Different ride', waypoints: forwardWaypoints }),
      null,
      `${ride.title} must return null for mismatched title`,
    );
    assert.equal(
      reviewedRoadGuidance({ id: ride.id, title: ride.title, waypoints: [] }),
      null,
      `${ride.title} must return null for empty waypoints`,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: ride.id,
        title: ride.title,
        waypoints: forwardWaypoints.map((p, index) =>
          index === 1 ? { lat: p.lat + 0.00002, lng: p.lng } : p,
        ),
      }),
      null,
      `${ride.title} must return null for altered intermediate waypoint`,
    );
    assert.equal(
      reviewedRoadGuidance({
        id: ride.id,
        title: ride.title,
        waypoints: forwardWaypoints.slice(0, -1),
      }),
      null,
      `${ride.title} must return null for missing waypoint`,
    );
    assert.equal(
      reviewedRoadGuidance({ id: 'other', title: ride.title, waypoints: forwardWaypoints }),
      null,
      `${ride.title} must return null for mismatched id`,
    );
  }

  assert.equal(texts.size, EXTENDED_RETURNS.length, 'Each extended return advisory must have distinct text');
});
