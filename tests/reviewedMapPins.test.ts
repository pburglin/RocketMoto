import assert from 'node:assert/strict';
import test from 'node:test';
import { reviewedRoutePins } from '../src/data/reviewedRoutePins.ts';
import { resolveReviewedMapPins } from '../src/lib/reviewedMapPins.ts';
import { reviewedRoadGuidance } from '../src/lib/roadGuidance.ts';
import type { LatLng } from '../src/types.ts';

const WALKER_LAKE_ID = '5b6ee717-b444-4fa3-8f52-ac7cc63f9fa0';
const NEW_CASTLE_ID = 'f6ffc1a9-918d-4cfa-8b84-70430e39105e';
const RUCKER_ID = 'faefa0a0-4de3-4d1a-875a-3e5e5652add2';

function makeTrack(length: number): LatLng[] {
  return Array.from({ length }, (_, i) => ({
    lat: 35 + i * 0.0001,
    lng: -115 - i * 0.0001,
  }));
}

test('resolveReviewedMapPins returns null without hashing for unknown, blank, or prototype IDs', async () => {
  const originalSubtle = globalThis.crypto.subtle;
  const originalDigest = originalSubtle.digest.bind(originalSubtle);
  let digestCalls = 0;

  try {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, input: BufferSource) => {
        digestCalls += 1;
        return originalDigest(algorithm, input);
      },
    });

    const track = makeTrack(309);
    const badIds = [
      'unknown-route-id',
      '',
      ` ${WALKER_LAKE_ID}`,
      `${WALKER_LAKE_ID} `,
      'toString',
      'constructor',
      '__proto__',
      WALKER_LAKE_ID.toUpperCase(),
    ];

    for (const id of badIds) {
      assert.equal(await resolveReviewedMapPins(id, track), null);
    }

    assert.equal(await resolveReviewedMapPins(null as unknown as string, track), null);
    assert.equal(digestCalls, 0);
  } finally {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: originalDigest,
    });
  }
});

test('resolveReviewedMapPins rejects short, empty, non-array, or invalid geometry without throwing', async () => {
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, []), null);
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, makeTrack(308)), null);
  assert.equal(await resolveReviewedMapPins(NEW_CASTLE_ID, makeTrack(1898)), null);
  assert.equal(await resolveReviewedMapPins(RUCKER_ID, makeTrack(2326)), null);
  assert.equal(
    await resolveReviewedMapPins(WALKER_LAKE_ID, null as unknown as LatLng[]),
    null,
  );

  const withNaN = makeTrack(309);
  withNaN[10] = { lat: Number.NaN, lng: -115 };
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, withNaN), null);

  const withInfinity = makeTrack(309);
  withInfinity[10] = { lat: 35, lng: Number.POSITIVE_INFINITY };
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, withInfinity), null);

  const withOutOfRangeLat = makeTrack(309);
  withOutOfRangeLat[200] = { lat: 91, lng: -115 };
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, withOutOfRangeLat), null);

  const withOutOfRangeLng = makeTrack(309);
  withOutOfRangeLng[200] = { lat: 35, lng: -181 };
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, withOutOfRangeLng), null);

  const withNullPoint = makeTrack(309);
  withNullPoint[5] = null as unknown as LatLng;
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, withNullPoint), null);

  const throwingGeometry = makeTrack(309);
  Object.defineProperty(throwingGeometry, 50, {
    get() {
      throw new Error('boom');
    },
  });
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, throwingGeometry), null);
});

test('resolveReviewedMapPins fails closed on mismatched geometry digest for all three configured routes', async () => {
  assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, makeTrack(309)), null);
  assert.equal(await resolveReviewedMapPins(NEW_CASTLE_ID, makeTrack(1899)), null);
  assert.equal(await resolveReviewedMapPins(RUCKER_ID, makeTrack(2327)), null);
});

test('resolveReviewedMapPins handles pre-abort, mid-digest abort, missing crypto, and digest rejection', async () => {
  const track = makeTrack(309);
  const originalSubtle = globalThis.crypto.subtle;
  const originalDigest = originalSubtle.digest.bind(originalSubtle);

  // Pre-aborted signal skips digest
  let preAbortCalls = 0;
  try {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, input: BufferSource) => {
        preAbortCalls += 1;
        return originalDigest(algorithm, input);
      },
    });
    const preAborted = new AbortController();
    preAborted.abort();
    assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, track, preAborted.signal), null);
    assert.equal(preAbortCalls, 0);
  } finally {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: originalDigest,
    });
  }

  // Abort during digest
  const midController = new AbortController();
  try {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, input: BufferSource) => {
        const result = await originalDigest(algorithm, input);
        midController.abort();
        return result;
      },
    });
    assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, track, midController.signal), null);
  } finally {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: originalDigest,
    });
  }

  // Rejecting digest does not throw
  try {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: async () => {
        throw new Error('digest failed');
      },
    });
    assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, track), null);
  } finally {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: originalDigest,
    });
  }

  // Missing crypto.subtle
  const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  try {
    Object.defineProperty(globalThis, 'crypto', {
      configurable: true,
      value: undefined,
    });
    assert.equal(await resolveReviewedMapPins(WALKER_LAKE_ID, track), null);
  } finally {
    if (originalCrypto) {
      Object.defineProperty(globalThis, 'crypto', originalCrypto);
    }
  }
});

test('reviewedRoutePins manifest entries guard road guidance by title and bidirectional waypoints', () => {
  const existingExpectedSources = new Map<string, string>([
    ['7338b7e8-e97d-4eaa-8f8f-9cb0146100c1', 'https://www.data.gouv.fr/datasets/bd-topo-r'],
    ['7ff8e544-a103-467c-89b8-60b2852fe3ae', 'https://www.nps.gov/grba/planyourvisit/conditions.htm?fullweb=1'],
    ['6061844f-82e1-4ad3-b67b-af32f10c3855', 'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1'],
    ['8edec430-a892-460b-abbe-6ddacf19a1c8', 'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1'],
  ]);

  for (const [id, entry] of Object.entries(reviewedRoutePins)) {
    const forward = entry.waypoints.map((p) => ({ lat: p.lat, lng: p.lng }));
    const reversed = [...forward].reverse();
    const stale = forward.map((p, i) => (i === 0 ? { lat: p.lat + 0.001, lng: p.lng } : p));

    const forwardOnly = entry.forwardOnly;
    const forwardGuidance = reviewedRoadGuidance({ id, title: entry.title, waypoints: forward });
    assert.ok(forwardGuidance, `expected guidance for ${id} (${entry.title})`);
    assert.ok(forwardGuidance.text.includes(entry.notice), `expected notice in guidance for ${id}`);
    assert.equal(forwardGuidance.hideReviewedPins, undefined, `expected visible pins on forward order for ${id}`);

    const reverseGuidance = reviewedRoadGuidance({ id, title: entry.title, waypoints: reversed });
    assert.ok(reverseGuidance, `expected reversed guidance for ${id} (${entry.title})`);
    assert.ok(reverseGuidance.text.includes(entry.notice), `expected notice in reversed guidance for ${id}`);
    if (forwardOnly) {
      assert.equal(reverseGuidance.hideReviewedPins, true, `expected hidden pins on reversed forwardOnly route ${id}`);
      assert.deepEqual(reverseGuidance, { ...forwardGuidance, hideReviewedPins: true });
    } else {
      assert.deepEqual(reverseGuidance, forwardGuidance);
    }

    const expectedSourceUrl = existingExpectedSources.get(id);
    if (expectedSourceUrl) {
      assert.ok(
        forwardGuidance.sources.some((s) => s.url === expectedSourceUrl),
        `expected preserved source ${expectedSourceUrl} for ${id}`,
      );
      assert.ok(forwardGuidance.text.length > entry.notice.length, `expected preserved advisory text for ${id}`);
    } else {
      assert.equal(forwardGuidance.reviewedAt, '2026-12-25T16:36:00Z');
      assert.equal(forwardGuidance.text, entry.notice);
      assert.deepEqual(forwardGuidance.sources, []);
    }

    assert.equal(reviewedRoadGuidance({ id, title: `${entry.title} (wrong)`, waypoints: forward }), null);
    if (entry.title === 'Wheeler Peak Scenic Drive') {
      const alert = reviewedRoadGuidance({ id, title: entry.title, waypoints: stale });
      assert.equal(alert?.hideReviewedPins, true);
      assert.match(alert?.text ?? '', /National Park Service/);
      assert.equal(reviewedRoadGuidance({ id, title: entry.title })?.hideReviewedPins, true);
      continue;
    }
    assert.equal(reviewedRoadGuidance({ id, title: entry.title, waypoints: stale }), null);
    assert.equal(reviewedRoadGuidance({ id, title: entry.title }), null);
  }
});

test('reviewedRoutePins manifest entries are registered and hash-guarded in resolveReviewedMapPins', async () => {
  const originalSubtle = globalThis.crypto.subtle;
  const originalDigest = originalSubtle.digest.bind(originalSubtle);
  let digestCalls = 0;

  try {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, input: BufferSource) => {
        digestCalls += 1;
        return originalDigest(algorithm, input);
      },
    });

    for (const [id, entry] of Object.entries(reviewedRoutePins)) {
      assert.match(entry.hash, /^[0-9a-f]{64}$/, `expected lowercase SHA-256 hex for ${id}`);
      assert.ok(entry.indexes.length > 0, `expected non-empty indexes for ${id}`);
      const maxIndex = Math.max(...entry.indexes);
      assert.ok(Number.isInteger(maxIndex) && maxIndex >= 0, `expected valid maxIndex for ${id}`);

      const callsBefore = digestCalls;
      assert.equal(await resolveReviewedMapPins(id, makeTrack(maxIndex)), null);
      assert.equal(digestCalls, callsBefore, `expected short track to skip digest for ${id}`);

      assert.equal(await resolveReviewedMapPins(id, makeTrack(maxIndex + 1)), null);
      assert.equal(digestCalls, callsBefore + 1, `expected mismatched full-length track to hit digest guard for ${id}`);
    }
  } finally {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: originalDigest,
    });
  }
});
