import assert from 'node:assert/strict';
import test from 'node:test';
import { formatDistance } from '../src/lib/geo.ts';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import {
  formatTechnicalFallbackSections,
  loadTechnicalFallback,
  resolveTechnicalFallback,
  TECHNICAL_ALL_ROADS_SOURCE_URL,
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

const EXPECTED_ALL_ROADS_ENTRIES = [
  {
    id: '06873e1d-93ec-403f-88dd-22554f357d6a',
    hash: 'ed40e1d1e2057aa92d31929235e7c8475ad0bf33cbf6f876844f7f121eeb201b',
    reviewedDistanceKm: 57.95,
    ranges: [
      [53.5, 54.0],
      [56.4, 56.8],
    ],
  },
  {
    id: '0f5d0981-107a-4db3-8cc1-12a0240caee3',
    hash: '91dba92f1673e11f7303cba54f19530003b07139e1e512f3c5a82f716960ab9e',
    reviewedDistanceKm: 68.71,
    ranges: [
      [36.9, 37.3],
      [44.0, 44.4],
    ],
  },
  {
    id: '1ae124fa-ebea-4daa-9c99-4b7c6e25b3dc',
    hash: '8f04ac732268af8afc4a2d09db5e4574d2a9c0488ae423c06a9b17d1654654ef',
    reviewedDistanceKm: 16.29,
    ranges: [
      [8.5, 8.9],
      [13.0, 14.2],
    ],
  },
  {
    id: '2045e686-04fb-4856-97f2-3c8fb12c82ac',
    hash: 'f6a7acdb29263e6cbfa1eb9df4295ee020e951cee98a137ae0716ba5f8cb0729',
    reviewedDistanceKm: 54.13,
    ranges: [
      [15.6, 16.8],
      [24.7, 25.1],
    ],
  },
  {
    id: '25163671-5f17-4f3f-a18a-27b59b37d491',
    hash: 'a3ecb74af5f8574a3a5a6e8f2309ee2457639cffd91efacfd98c6d2f49653e0e',
    reviewedDistanceKm: 33.2,
    ranges: [
      [23.3, 24.6],
      [30.9, 31.3],
    ],
  },
  {
    id: '383e8112-80d7-414b-bd85-e99dcec09cb9',
    hash: '64204abb3b82ff4d4e07f0e5e01199e53705a2b49abadd9d9ce5854f76a83db6',
    reviewedDistanceKm: 43.39,
    ranges: [
      [21.0, 21.4],
      [23.3, 23.7],
    ],
  },
  {
    id: '6bda0352-863f-4457-99c0-869b3891a655',
    hash: '7c3c6e35039e242082a76fdd1b2693b8e8f6d93a141b8b017e015d6528f8c7e8',
    reviewedDistanceKm: 5.99,
    ranges: [
      [3.7, 4.1],
      [5.0, 5.4],
    ],
  },
  {
    id: 'ade28889-53a3-4b2b-b0e5-b21dfd3b1177',
    hash: 'd6375097c78222a9a8fac8a91a20f6332ba09495c1daed8d5a667d10b58550f3',
    reviewedDistanceKm: 9.46,
    ranges: [
      [6.0, 6.4],
      [7.1, 7.5],
    ],
  },
  {
    id: 'ddfd0d3c-a0c8-4198-ba24-a791d51122ff',
    hash: '1c820f4c239667483b44bc1bd2512dbe1f3ac3183ebb9a149b32a02a29d5201a',
    reviewedDistanceKm: 69.77,
    ranges: [
      [1.3, 1.7],
      [13.2, 13.6],
    ],
  },
] as const;

test('TECHNICAL_FALLBACK_DATA defines only the eleven expected public roads with distinct labels and no mileposts or difficulty', () => {
  const routeIds = Object.keys(TECHNICAL_FALLBACK_DATA).sort();
  assert.deepEqual(
    routeIds,
    [
      'af7a1540-5980-4676-a2be-c293038b7706',
      'bcaea0c6-8a5c-4d1f-ac91-4259731839cb',
      ...EXPECTED_ALL_ROADS_ENTRIES.map((e) => e.id),
    ].sort(),
  );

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

  for (const expected of EXPECTED_ALL_ROADS_ENTRIES) {
    const entry = TECHNICAL_FALLBACK_DATA[expected.id];
    assert.ok(entry);
    assert.equal(entry.hash, expected.hash);
    assert.equal(entry.reviewedDistanceKm, expected.reviewedDistanceKm);
    assert.equal(entry.sourceUrl, TECHNICAL_ALL_ROADS_SOURCE_URL);
    assert.deepEqual(
      entry.sections.map((s) => [s.startKm, s.endKm]),
      expected.ranges.map(([startKm, endKm]) => [startKm, endKm]),
    );
    assert.equal(entry.sections[0].endKm < entry.sections[1].startKm, true);
    assert.equal(entry.sections[1].endKm <= expected.reviewedDistanceKm, true);
    for (const sec of entry.sections) {
      assert.doesNotMatch(
        sec.description,
        /\b(mph|km\/h|speed|safe|guaranteed|open|closed|permit|paved|asphalt|gravel|dirt|unpaved|surface|north|south|east|west|uphill|downhill|climb|descend)\b/i,
      );
    }
  }

  const allLabels = new Set<string>();
  const allIds = new Set<string>();
  for (const entry of Object.values(TECHNICAL_FALLBACK_DATA)) {
    for (let i = 0; i < entry.sections.length; i += 1) {
      const label = entry.sections[i].label.toLowerCase();
      for (let j = 0; j < entry.sections.length; j += 1) {
        if (i !== j) {
          assert.equal(entry.sections[j].label.toLowerCase().includes(label), false);
        }
      }
    }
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

test('loadTechnicalFallback suppresses changed tracks and distance drift across all new allowlisted routes', async () => {
  const signal = new AbortController().signal;
  for (const expected of EXPECTED_ALL_ROADS_ENTRIES) {
    assert.equal(
      await loadTechnicalFallback(expected.id, SAMPLE_GEOMETRY, expected.reviewedDistanceKm, signal),
      null,
    );
    assert.equal(
      await loadTechnicalFallback(expected.id, SAMPLE_GEOMETRY, expected.reviewedDistanceKm + 0.5, signal),
      null,
    );
  }
});

test('formatTechnicalFallbackSections reverses offsets and units for all new ADOT All Roads entries', () => {
  for (const expected of EXPECTED_ALL_ROADS_ENTRIES) {
    const entry = TECHNICAL_FALLBACK_DATA[expected.id];
    const fallback: ResolvedTechnicalFallback = {
      sourceUrl: entry.sourceUrl,
      sections: entry.sections,
    };
    const [firstRange, secondRange] = expected.ranges;

    const reversedKm = formatTechnicalFallbackSections(
      fallback,
      expected.reviewedDistanceKm,
      'km',
      true,
    );
    assert.ok(reversedKm);
    assert.equal(reversedKm.technicalSourceUrl, TECHNICAL_ALL_ROADS_SOURCE_URL);
    assert.deepEqual(
      reversedKm.technicalSections.map((s) => s.id),
      [entry.sections[1].id, entry.sections[0].id],
    );
    assert.match(
      reversedKm.technicalSections[0].description ?? '',
      new RegExp(
        `Est\\. ${formatDistance(expected.reviewedDistanceKm - secondRange[1], 'km')}–${formatDistance(expected.reviewedDistanceKm - secondRange[0], 'km')} from current start\\.`,
      ),
    );
    assert.match(
      reversedKm.technicalSections[1].description ?? '',
      new RegExp(
        `Est\\. ${formatDistance(expected.reviewedDistanceKm - firstRange[1], 'km')}–${formatDistance(expected.reviewedDistanceKm - firstRange[0], 'km')} from current start\\.`,
      ),
    );

    const reversedMi = formatTechnicalFallbackSections(
      fallback,
      expected.reviewedDistanceKm,
      'mi',
      true,
    );
    assert.ok(reversedMi);
    assert.match(
      reversedMi.technicalSections[0].description ?? '',
      new RegExp(
        `Est\\. ${formatDistance(expected.reviewedDistanceKm - secondRange[1], 'mi')}–${formatDistance(expected.reviewedDistanceKm - secondRange[0], 'mi')} from current start\\.`,
      ),
    );
  }
});
