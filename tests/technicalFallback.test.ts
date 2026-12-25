import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDistance } from '../src/lib/geo.ts';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import {
  formatTechnicalFallbackSections,
  loadTechnicalFallback,
  resolveTechnicalFallback,
  TECHNICAL_FALLBACK_DATA,
  TECHNICAL_SOURCE_URL,
  type ResolvedTechnicalFallback,
} from '../src/lib/technicalFallback.ts';
import type { LatLng } from '../src/types.ts';

async function sha256Hex(value: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

const SAMPLE_GEOMETRY: LatLng[] = [
  { lat: 33.4484, lng: -112.074 },
  { lat: 33.4501, lng: -112.071 },
  { lat: 33.452, lng: -112.068 },
];

test('TECHNICAL_FALLBACK_DATA defines only the two expected public roads with distinct labels and no mileposts or difficulty', () => {
  const routeIds = Object.keys(TECHNICAL_FALLBACK_DATA).sort();
  assert.deepEqual(routeIds, [
    'af7a1540-5980-4676-a2be-c293038b7706',
    'bcaea0c6-8a5c-4d1f-ac91-4259731839cb',
  ]);

  const sr88 = TECHNICAL_FALLBACK_DATA['af7a1540-5980-4676-a2be-c293038b7706'];
  assert.equal(sr88.hash, '2ef1be427acefcf5ebcd6f39f48f48c9baeffcfae6cd6b0ed259971eeac4a340');
  assert.equal(sr88.sourceUrl, TECHNICAL_SOURCE_URL);
  assert.deepEqual(
    sr88.sections.map((s) => [s.startKm, s.endKm]),
    [
      [13.4, 14.6],
      [16.2, 17.2],
    ],
  );

  const sr89 = TECHNICAL_FALLBACK_DATA['bcaea0c6-8a5c-4d1f-ac91-4259731839cb'];
  assert.equal(sr89.hash, '02699f2881b6f6adac215b8606a9517c05702cd8d703aece92f943e42b98cc3c');
  assert.equal(sr89.sourceUrl, TECHNICAL_SOURCE_URL);
  assert.deepEqual(
    sr89.sections.map((s) => [s.startKm, s.endKm]),
    [
      [79.5, 80.2],
      [84.1, 85.7],
    ],
  );

  const allLabels = new Set<string>();
  const allIds = new Set<string>();
  for (const entry of Object.values(TECHNICAL_FALLBACK_DATA)) {
    for (const sec of entry.sections) {
      assert.equal(allLabels.has(sec.label), false);
      assert.equal(allIds.has(sec.id), false);
      allLabels.add(sec.label);
      allIds.add(sec.id);
      assert.equal('milepost' in sec, false);
      assert.equal('difficulty' in sec, false);
      assert.doesNotMatch(sec.description, /\b(mph|km\/h|safe|guaranteed)\b/i);
    }
  }
});

test('resolveTechnicalFallback returns derived sections for matching hash and valid bounds', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const data = {
    'route-1': {
      hash,
      reviewedDistanceKm: 25,
      sourceUrl: TECHNICAL_SOURCE_URL,
      sections: [
        { id: 's1', label: 'Section A', description: 'Tight curves.', startKm: 13.4, endKm: 14.6 },
        { id: 's2', label: 'Section B', description: 'Bend series.', startKm: 16.2, endKm: 17.2 },
      ],
    },
  };

  const result = await resolveTechnicalFallback(
    data,
    'route-1',
    SAMPLE_GEOMETRY,
    25,
    new AbortController().signal,
  );

  assert.ok(result);
  assert.equal(await resolveTechnicalFallback(data, "route-1", SAMPLE_GEOMETRY, 26), null);
  assert.equal(result.sourceUrl, TECHNICAL_SOURCE_URL);
  assert.equal(result.sections.length, 2);
  assert.equal(result.sections[0].startKm, 13.4);
  assert.equal(result.sections[1].endKm, 17.2);
});

test('resolveTechnicalFallback fails closed on stale geometry, uppercase hash, or unknown route', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const data = {
    'route-1': {
      hash,
      sourceUrl: TECHNICAL_SOURCE_URL,
      sections: [
        { id: 's1', label: 'Section A', description: 'Tight curves.', startKm: 1.0, endKm: 2.0 },
      ],
    },
  };
  const signal = new AbortController().signal;

  const staleGeometry: LatLng[] = [
    { lat: 33.4484, lng: -112.074 },
    { lat: 33.4501, lng: -112.071 },
    { lat: 33.46, lng: -112.06 },
  ];
  assert.equal(await resolveTechnicalFallback(data, 'route-1', staleGeometry, 10, signal), null);
  assert.equal(
    await resolveTechnicalFallback(
      { 'route-1': { ...data['route-1'], hash: hash.toUpperCase() } },
      'route-1',
      SAMPLE_GEOMETRY,
      10,
      signal,
    ),
    null,
  );
  assert.equal(await resolveTechnicalFallback(data, 'unknown', SAMPLE_GEOMETRY, 10, signal), null);
  assert.equal(await resolveTechnicalFallback(data, 'toString', SAMPLE_GEOMETRY, 10, signal), null);
  assert.equal(await loadTechnicalFallback('private-route-id', SAMPLE_GEOMETRY, 10, signal), null);
});

test('resolveTechnicalFallback rejects invalid geometry, out-of-bounds ranges, and duplicate labels/IDs', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const signal = new AbortController().signal;
  const base = {
    hash,
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: [
      { id: 's1', label: 'Section A', description: 'Tight curves.', startKm: 2.0, endKm: 5.0 },
    ],
  };

  // Invalid geometry
  assert.equal(
    await resolveTechnicalFallback({ r: base }, 'r', [{ lat: 33.4, lng: -112.0 }], 10, signal),
    null,
  );
  assert.equal(
    await resolveTechnicalFallback(
      { r: base },
      'r',
      [{ lat: 95, lng: -112.0 }, { lat: 33.4, lng: -112.0 }],
      10,
      signal,
    ),
    null,
  );
  assert.equal(
    await resolveTechnicalFallback(
      { r: base },
      'r',
      [{ lat: Number.NaN, lng: -112.0 }, { lat: 33.4, lng: -112.0 }],
      10,
      signal,
    ),
    null,
  );

  // Invalid distance / bounds
  assert.equal(await resolveTechnicalFallback({ r: base }, 'r', SAMPLE_GEOMETRY, 0, signal), null);
  assert.equal(await resolveTechnicalFallback({ r: base }, 'r', SAMPLE_GEOMETRY, Number.NaN, signal), null);
  assert.equal(await resolveTechnicalFallback({ r: base }, 'r', SAMPLE_GEOMETRY, 4.9, signal), null);

  // Inverted range and negative start
  assert.equal(
    await resolveTechnicalFallback(
      { r: { ...base, sections: [{ id: 's1', label: 'A', description: 'D', startKm: 5.0, endKm: 2.0 }] } },
      'r',
      SAMPLE_GEOMETRY,
      10,
      signal,
    ),
    null,
  );
  assert.equal(
    await resolveTechnicalFallback(
      { r: { ...base, sections: [{ id: 's1', label: 'A', description: 'D', startKm: -0.1, endKm: 2.0 }] } },
      'r',
      SAMPLE_GEOMETRY,
      10,
      signal,
    ),
    null,
  );

  // Duplicate label
  assert.equal(
    await resolveTechnicalFallback(
      {
        r: {
          ...base,
          sections: [
            { id: 's1', label: 'Same', description: 'D1', startKm: 1.0, endKm: 2.0 },
            { id: 's2', label: 'Same', description: 'D2', startKm: 3.0, endKm: 4.0 },
          ],
        },
      },
      'r',
      SAMPLE_GEOMETRY,
      10,
      signal,
    ),
    null,
  );
});

test('resolveTechnicalFallback handles abort and missing crypto gracefully', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const data = {
    r: {
      hash,
      sourceUrl: TECHNICAL_SOURCE_URL,
      sections: [
        { id: 's1', label: 'Section A', description: 'Tight curves.', startKm: 1.0, endKm: 2.0 },
      ],
    },
  };

  const preAborted = new AbortController();
  preAborted.abort();
  assert.equal(await resolveTechnicalFallback(data, 'r', SAMPLE_GEOMETRY, 10, preAborted.signal), null);

  // Abort during digest
  const originalSubtle = globalThis.crypto.subtle;
  const originalDigest = originalSubtle.digest.bind(originalSubtle);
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
    assert.equal(await resolveTechnicalFallback(data, 'r', SAMPLE_GEOMETRY, 10, midController.signal), null);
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
    assert.equal(await resolveTechnicalFallback(data, 'r', SAMPLE_GEOMETRY, 10), null);
  } finally {
    if (originalCrypto) {
      Object.defineProperty(globalThis, 'crypto', originalCrypto);
    }
  }
});

test('formatTechnicalFallbackSections formats km and mi units and omits milepost and difficulty', () => {
  const fallback: ResolvedTechnicalFallback = {
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: TECHNICAL_FALLBACK_DATA['af7a1540-5980-4676-a2be-c293038b7706'].sections,
  };
  const distanceKm = 30;

  const kmResult = formatTechnicalFallbackSections(fallback, distanceKm, 'km', false);
  assert.ok(kmResult);
  assert.equal(kmResult.technicalSourceUrl, TECHNICAL_SOURCE_URL);
  assert.deepEqual(
    kmResult.technicalSections.map((s) => s.id),
    ['sr88-linked-tight-curves', 'sr88-bend-series'],
  );
  assert.match(
    kmResult.technicalSections[0].description ?? '',
    new RegExp(`Est\\. ${formatDistance(13.4, 'km')}–${formatDistance(14.6, 'km')} from current start\\.`),
  );
  assert.equal(kmResult.technicalSections[0].milepost, undefined);
  assert.equal(kmResult.technicalSections[0].difficulty, undefined);

  const miResult = formatTechnicalFallbackSections(fallback, distanceKm, 'mi', false);
  assert.ok(miResult);
  assert.match(
    miResult.technicalSections[0].description ?? '',
    new RegExp(`Est\\. ${formatDistance(13.4, 'mi')}–${formatDistance(14.6, 'mi')} from current start\\.`),
  );
  assert.match(
    miResult.technicalSections[1].description ?? '',
    new RegExp(`Est\\. ${formatDistance(16.2, 'mi')}–${formatDistance(17.2, 'mi')} from current start\\.`),
  );
});

test('formatTechnicalFallbackSections reverses order and remaps bounds from reversed start', () => {
  const fallback: ResolvedTechnicalFallback = {
    sourceUrl: TECHNICAL_SOURCE_URL,
    sections: TECHNICAL_FALLBACK_DATA['bcaea0c6-8a5c-4d1f-ac91-4259731839cb'].sections,
  };
  const distanceKm = 100;

  const reversedKm = formatTechnicalFallbackSections(fallback, distanceKm, 'km', true);
  assert.ok(reversedKm);
  assert.deepEqual(
    reversedKm.technicalSections.map((s) => s.id),
    ['sr89-closely-spaced-curves', 'sr89-bend-series'],
  );
  assert.match(
    reversedKm.technicalSections[0].description ?? '',
    new RegExp(`Est\\. ${formatDistance(100 - 85.7, 'km')}–${formatDistance(100 - 84.1, 'km')} from current start\\.`),
  );
  assert.match(
    reversedKm.technicalSections[1].description ?? '',
    new RegExp(`Est\\. ${formatDistance(100 - 80.2, 'km')}–${formatDistance(100 - 79.5, 'km')} from current start\\.`),
  );

  const reversedMi = formatTechnicalFallbackSections(fallback, distanceKm, 'mi', true);
  assert.ok(reversedMi);
  assert.match(
    reversedMi.technicalSections[0].description ?? '',
    new RegExp(`Est\\. ${formatDistance(100 - 85.7, 'mi')}–${formatDistance(100 - 84.1, 'mi')} from current start\\.`),
  );

  // Out-of-bounds distance returns null
  assert.equal(formatTechnicalFallbackSections(fallback, 85.6, 'km', true), null);
  assert.equal(formatTechnicalFallbackSections(fallback, 0, 'km', false), null);
});
