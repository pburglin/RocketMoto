import assert from 'node:assert/strict';
import test from 'node:test';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import {
  ELEVATION_SOURCE,
  ELEVATION_SOURCE_URL,
  IGN_ELEVATION_SOURCE,
  IGN_ELEVATION_SOURCE_URL,
  IGN_SOURCE_TAG,
  THREE_DEP_ELEVATION_SOURCE,
  THREE_DEP_ELEVATION_SOURCE_URL,
  THREE_DEP_SOURCE_TAG,
  hasWorldTerrainEntry,
  isTerrainFallbackEligible,
  isWorldTerrainTag,
  resolveTerrainFallback,
} from '../src/lib/terrainFallback.ts';
import { applyReviewedBriefingFallbacks, loadBundledTerrainData } from '../scripts/catalog-reconcile.mjs';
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

test('resolveTerrainFallback returns provenance metadata for matching hash and valid samples', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const samples = [1000, 1050, 1100, 1120, 1100];
  const distanceKm = 1.0; // spacing = 0.25 km <= 0.251 km; max grade = 37.5 m (~123 ft)
  const controller = new AbortController();

  const result = await resolveTerrainFallback(
    { 'route-123': [hash, samples] },
    'route-123',
    SAMPLE_GEOMETRY,
    distanceKm,
    controller.signal,
  );

  assert.ok(result);
  assert.equal(result.elevationSource, ELEVATION_SOURCE);
  assert.equal(result.elevationSourceUrl, ELEVATION_SOURCE_URL);
  assert.deepEqual(result.sources, [ELEVATION_SOURCE_URL]);
  assert.ok(result.elevationProfile);
  assert.equal(result.elevationProfile.length, samples.length);
  assert.equal(result.elevationProfile[0].distanceKm, 0);
  assert.equal(result.elevationProfile[result.elevationProfile.length - 1].distanceKm, distanceKm);
  assert.deepEqual(
    result.elevationProfile.map((pt) => pt.distanceKm),
    [0, 0.25, 0.5, 0.75, 1.0],
  );
  assert.deepEqual(
    result.elevationProfile.map((pt) => pt.elevationFt),
    samples,
  );
});

test('resolveTerrainFallback fails closed on stale geometry or mismatched hash', async () => {
  const staleGeometry: LatLng[] = [
    { lat: 33.4484, lng: -112.074 },
    { lat: 33.4501, lng: -112.071 },
    { lat: 33.455, lng: -112.065 },
  ];
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const controller = new AbortController();

  const staleResult = await resolveTerrainFallback(
    { 'route-123': [hash, [1000, 1020, 1040]] },
    'route-123',
    staleGeometry,
    0.5,
    controller.signal,
  );
  assert.equal(staleResult, null);

  // Uppercase SHA-256 hex must be rejected
  const uppercaseResult = await resolveTerrainFallback(
    { 'route-123': [hash.toUpperCase(), [1000, 1020, 1040]] },
    'route-123',
    SAMPLE_GEOMETRY,
    0.5,
    controller.signal,
  );
  assert.equal(uppercaseResult, null);
});

test('resolveTerrainFallback returns null when aborted before or during hashing', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const preAborted = new AbortController();
  preAborted.abort();

  const preResult = await resolveTerrainFallback(
    { 'route-123': [hash, [1000, 1020, 1040]] },
    'route-123',
    SAMPLE_GEOMETRY,
    0.5,
    preAborted.signal,
  );
  assert.equal(preResult, null);

  // Abort mid-digest by wrapping crypto.subtle.digest
  const originalSubtle = globalThis.crypto.subtle;
  const originalDigest = originalSubtle.digest.bind(originalSubtle);
  const midController = new AbortController();
  try {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: async (algorithm: AlgorithmIdentifier, data: BufferSource) => {
        const result = await originalDigest(algorithm, data);
        midController.abort();
        return result;
      },
    });

    const midResult = await resolveTerrainFallback(
      { 'route-123': [hash, [1000, 1020, 1040]] },
      'route-123',
      SAMPLE_GEOMETRY,
      0.5,
      midController.signal,
    );
    assert.equal(midResult, null);
  } finally {
    Object.defineProperty(originalSubtle, 'digest', {
      configurable: true,
      value: originalDigest,
    });
  }
});

test('resolveTerrainFallback rejects missing IDs, prototype keys, and invalid geometry or metrics', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const data = { 'route-123': [hash, [1000, 1020, 1040]] };
  const signal = new AbortController().signal;

  assert.equal(await resolveTerrainFallback(data, 'missing', SAMPLE_GEOMETRY, 0.5, signal), null);
  assert.equal(await resolveTerrainFallback(data, '', SAMPLE_GEOMETRY, 0.5, signal), null);
  assert.equal(await resolveTerrainFallback(data, 'toString', SAMPLE_GEOMETRY, 0.5, signal), null);
  assert.equal(await resolveTerrainFallback(null, 'route-123', SAMPLE_GEOMETRY, 0.5, signal), null);
  assert.equal(await resolveTerrainFallback([], 'route-123', SAMPLE_GEOMETRY, 0.5, signal), null);

  assert.equal(await resolveTerrainFallback(data, 'route-123', SAMPLE_GEOMETRY, 0, signal), null);
  assert.equal(await resolveTerrainFallback(data, 'route-123', SAMPLE_GEOMETRY, -1, signal), null);
  assert.equal(await resolveTerrainFallback(data, 'route-123', SAMPLE_GEOMETRY, Number.NaN, signal), null);
  assert.equal(
    await resolveTerrainFallback(data, 'route-123', SAMPLE_GEOMETRY, Number.POSITIVE_INFINITY, signal),
    null,
  );

  // Invalid coordinates
  assert.equal(
    await resolveTerrainFallback(data, 'route-123', [{ lat: 91, lng: 0 }, { lat: 0, lng: 0 }], 0.5, signal),
    null,
  );
  assert.equal(
    await resolveTerrainFallback(data, 'route-123', [{ lat: 0, lng: -181 }, { lat: 0, lng: 0 }], 0.5, signal),
    null,
  );
  assert.equal(
    await resolveTerrainFallback(data, 'route-123', [{ lat: Number.NaN, lng: 0 }, { lat: 0, lng: 0 }], 0.5, signal),
    null,
  );
  assert.equal(
    await resolveTerrainFallback(data, 'route-123', [{ lat: 33.4, lng: -112.0 }], 0.2, signal),
    null,
  );
});

test('resolveTerrainFallback enforces sample bounds, integers, spacing <= 0.251 km, and 15% max grade', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const signal = new AbortController().signal;

  // Fewer than 2 samples
  assert.equal(
    await resolveTerrainFallback({ 'r': [hash, [1000]] }, 'r', SAMPLE_GEOMETRY, 0.2, signal),
    null,
  );

  // More than 10,000 samples
  const tooMany = new Array<number>(10_001).fill(1000);
  assert.equal(
    await resolveTerrainFallback({ 'r': [hash, tooMany] }, 'r', SAMPLE_GEOMETRY, 1000, signal),
    null,
  );

  // Non-integer elevation
  assert.equal(
    await resolveTerrainFallback({ 'r': [hash, [1000, 1000.5, 1001]] }, 'r', SAMPLE_GEOMETRY, 0.5, signal),
    null,
  );

  // Spacing exceeds 0.251 km (0.504 / 2 = 0.252)
  assert.equal(
    await resolveTerrainFallback({ 'r': [hash, [1000, 1000, 1000]] }, 'r', SAMPLE_GEOMETRY, 0.504, signal),
    null,
  );

  // Exact boundary spacing = 0.251 km passes
  const boundaryOk = await resolveTerrainFallback(
    { 'r': [hash, [1000, 1000, 1000]] },
    'r',
    SAMPLE_GEOMETRY,
    0.502,
    signal,
  );
  assert.ok(boundaryOk);
  assert.equal(boundaryOk.elevationProfile?.[2].distanceKm, 0.502);

  // Adjacent change > 15% of spacing fails:
  // spacing = 0.25 km (250 m), 15% = 37.5 m (~123.03 ft)
  // 123 ft = 37.4904 m (passes); 124 ft = 37.7952 m (fails)
  const gradeOk = await resolveTerrainFallback(
    { 'r': [hash, [1000, 1123]] },
    'r',
    SAMPLE_GEOMETRY,
    0.25,
    signal,
  );
  assert.ok(gradeOk);

  const gradeTooSteep = await resolveTerrainFallback(
    { 'r': [hash, [1000, 1124]] },
    'r',
    SAMPLE_GEOMETRY,
    0.25,
    signal,
  );
  assert.equal(gradeTooSteep, null);
});

test('resolveTerrainFallback accepts exact 3dep source tag and returns USGS 3DEP attribution', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const samples = [1000, 1050, 1100, 1120, 1100];
  const distanceKm = 1.0;
  const controller = new AbortController();

  const result = await resolveTerrainFallback(
    { 'route-3dep': [hash, samples, THREE_DEP_SOURCE_TAG] },
    'route-3dep',
    SAMPLE_GEOMETRY,
    distanceKm,
    controller.signal,
  );

  assert.ok(result);
  assert.equal(
    result.elevationSource,
    'USGS 3DEP · 1/3 arc-second terrain estimate · December 2026',
  );
  assert.equal(result.elevationSource, THREE_DEP_ELEVATION_SOURCE);
  assert.equal(result.elevationSourceUrl, 'https://www.usgs.gov/3d-elevation-program');
  assert.equal(result.elevationSourceUrl, THREE_DEP_ELEVATION_SOURCE_URL);
  assert.deepEqual(result.sources, [THREE_DEP_ELEVATION_SOURCE_URL]);
  assert.ok(result.elevationProfile);
  assert.deepEqual(
    result.elevationProfile.map((pt) => pt.distanceKm),
    [0, 0.25, 0.5, 0.75, 1.0],
  );
  assert.deepEqual(
    result.elevationProfile.map((pt) => pt.elevationFt),
    samples,
  );
});

test('resolveTerrainFallback accepts exact ign-bdtopo tag and returns IGN road attribution', async () => {
  assert.equal(IGN_SOURCE_TAG, 'ign-bdtopo');
  assert.equal(IGN_ELEVATION_SOURCE, '© IGN BD TOPO · road elevation estimate · December 2026');
  assert.equal(IGN_ELEVATION_SOURCE_URL, 'https://www.data.gouv.fr/datasets/bd-topo-r');

  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const result = await resolveTerrainFallback(
    { r: [hash, [1000, 1123, 1000], IGN_SOURCE_TAG] },
    'r', SAMPLE_GEOMETRY, 0.5, new AbortController().signal,
  );
  assert.ok(result);
  assert.equal(result.elevationSource, IGN_ELEVATION_SOURCE);
  assert.equal(result.elevationSourceUrl, IGN_ELEVATION_SOURCE_URL);
  assert.deepEqual(result.sources, [IGN_ELEVATION_SOURCE_URL]);
  assert.deepEqual(result.elevationProfile, [
    { distanceKm: 0, elevationFt: 1000 },
    { distanceKm: 0.25, elevationFt: 1123 },
    { distanceKm: 0.5, elevationFt: 1000 },
  ]);
});

test('resolveTerrainFallback rejects IGN climbs and descents above 15% grade', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const signal = new AbortController().signal;
  for (const samples of [[1000, 1124], [1124, 1000]]) {
    assert.equal(
      await resolveTerrainFallback({ r: [hash, samples, IGN_SOURCE_TAG] }, 'r', SAMPLE_GEOMETRY, 0.25, signal),
      null,
    );
  }
});

test('bundled terrain entries use only supported source tags', () => {
  for (const [id, entry] of Object.entries(loadBundledTerrainData())) {
    assert.ok(Array.isArray(entry) && (entry.length === 2 || entry.length === 3), id);
    if (entry.length === 3) {
      const tag = entry[2];
      assert.ok(tag === THREE_DEP_SOURCE_TAG || tag === IGN_SOURCE_TAG || isWorldTerrainTag(tag), id);
    }
  }
});

test('resolveTerrainFallback rejects invalid source tags and unexpected tuple lengths', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const samples = [1000, 1020, 1040];
  const distanceKm = 0.5;
  const signal = new AbortController().signal;

  const invalidEntries: unknown[] = [
    [hash],
    [hash, samples, '3DEP'],
    [hash, samples, ' 3dep'],
    [hash, samples, '3dep '],
    [hash, samples, 'IGN-BDTOPO'],
    [hash, samples, ' ign-bdtopo'],
    [hash, samples, 'ign-bdtopo '],
    [hash, samples, 'ign-bd-topo'],
    [hash, samples, 'ign-bdtopo', 'extra'],
    [hash, samples, 'mapzen'],
    [hash, samples, ''],
    [hash, samples, undefined],
    [hash, samples, null],
    [hash, samples, 3],
    [hash, samples, {}],
    [hash, samples, THREE_DEP_SOURCE_TAG, 'extra'],
  ];

  for (const entry of invalidEntries) {
    assert.equal(
      await resolveTerrainFallback({ 'r': entry }, 'r', SAMPLE_GEOMETRY, distanceKm, signal),
      null,
    );
  }
});

test('resolveTerrainFallback accepts canonical world tags in fixed order with Mapzen attribution', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const samples = [1000, 1050, 1100, 1120, 1100];
  const distanceKm = 1.0;
  const signal = new AbortController().signal;

  const cases: ReadonlyArray<[string, string]> = [
    [
      'world:eudem',
      'Mapzen Terrain Tiles · estimate · Produced using Copernicus data and information funded by the European Union - EU-DEM layers',
    ],
    ['world:uk_lidar', 'Mapzen Terrain Tiles · estimate · United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved.'],
    ['world:ned,arcticdem', 'Mapzen Terrain Tiles · estimate · USGS 3DEP (NED), ArcticDEM · Polar Geospatial Center (NSF-OPP awards 1043681, 1559691, 1542736, 1810976 and 2129685)'],
    ['world:srtm', 'Mapzen Terrain Tiles · estimate · USGS SRTM'],
    ['world:gmted', 'Mapzen Terrain Tiles · estimate · USGS GMTED2010'],
    ['world:etopo', 'Mapzen Terrain Tiles · estimate · NOAA ETOPO1'],
    [
      'world:eudem,srtm',
      'Mapzen Terrain Tiles · estimate · Produced using Copernicus data and information funded by the European Union - EU-DEM layers, USGS SRTM',
    ],
    [
      'world:srtm,gmted,etopo',
      'Mapzen Terrain Tiles · estimate · USGS SRTM, USGS GMTED2010, NOAA ETOPO1',
    ],
    [
      'world:eudem,srtm,gmted,etopo',
      'Mapzen Terrain Tiles · estimate · Produced using Copernicus data and information funded by the European Union - EU-DEM layers, USGS SRTM, USGS GMTED2010, NOAA ETOPO1',
    ],
  ];

  for (const [tag, expectedSource] of cases) {
    assert.equal(isWorldTerrainTag(tag), true, `expected valid tag: ${tag}`);
    const result = await resolveTerrainFallback(
      { 'route-world': [hash, samples, tag] },
      'route-world',
      SAMPLE_GEOMETRY,
      distanceKm,
      signal,
    );

    assert.ok(result, `expected resolution for tag: ${tag}`);
    assert.equal(result.elevationSource, expectedSource);
    assert.equal(result.elevationSourceUrl, ELEVATION_SOURCE_URL);
    assert.deepEqual(result.sources, [ELEVATION_SOURCE_URL]);
    assert.deepEqual(
      result.elevationProfile?.map((pt) => pt.distanceKm),
      [0, 0.25, 0.5, 0.75, 1.0],
    );
    assert.deepEqual(
      result.elevationProfile?.map((pt) => pt.elevationFt),
      samples,
    );
  }
});

test('resolveTerrainFallback rejects non-canonical world tags and mismatched hashes', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const samples = [1000, 1020, 1040];
  const distanceKm = 0.5;
  const signal = new AbortController().signal;

  const invalidTags: unknown[] = [
    'world:',
    'world:,',
    'world:eudem,',
    'world:,eudem',
    'world:eudem,,srtm',
    'world:srtm,eudem',
    'world:etopo,gmted,srtm,eudem',
    'world:eudem,eudem',
    'world:eudem,srtm,eudem',
    'world:EUDEM',
    'WORLD:eudem',
    ' world:eudem',
    'world:eudem ',
    'world: eudem',
    'world:eudem, srtm',
    'world:arcticdem,ned',
    'world:3dep',
    'world:ign-bdtopo',
    'world:eudem,unknown',
    'world:copernicus',
    'eudem',
  ];

  for (const tag of invalidTags) {
    assert.equal(isWorldTerrainTag(tag), false, `expected invalid tag: ${String(tag)}`);
    assert.equal(
      await resolveTerrainFallback({ 'r': [hash, samples, tag] }, 'r', SAMPLE_GEOMETRY, distanceKm, signal),
      null,
      `expected null for tag: ${String(tag)}`,
    );
  }

  // Extra tuple element must still be rejected
  assert.equal(
    await resolveTerrainFallback(
      { 'r': [hash, samples, 'world:eudem', 'extra'] },
      'r',
      SAMPLE_GEOMETRY,
      distanceKm,
      signal,
    ),
    null,
  );

  // Hash mismatch must still be rejected for valid world tags
  const otherGeometry: LatLng[] = [
    { lat: 46.5, lng: 11.3 },
    { lat: 46.505, lng: 11.31 },
  ];
  assert.equal(
    await resolveTerrainFallback(
      { 'r': [hash, samples, 'world:eudem,srtm'] },
      'r',
      otherGeometry,
      distanceKm,
      signal,
    ),
    null,
  );
});

test('hasWorldTerrainEntry checks own tuple entries with valid world tags only', async () => {
  const hash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const data = {
    worldOk: [hash, [100, 120], 'world:eudem,srtm'],
    untagged: [hash, [100, 120]],
    threeDep: [hash, [100, 120], THREE_DEP_SOURCE_TAG],
    badTag: [hash, [100, 120], 'world:srtm,eudem'],
    badLen: [hash, [100, 120], 'world:eudem', 'extra'],
  };

  assert.equal(hasWorldTerrainEntry(data, 'worldOk'), true);
  assert.equal(hasWorldTerrainEntry(data, 'untagged'), false);
  assert.equal(hasWorldTerrainEntry(data, 'threeDep'), false);
  assert.equal(hasWorldTerrainEntry(data, 'badTag'), false);
  assert.equal(hasWorldTerrainEntry(data, 'badLen'), false);
  assert.equal(hasWorldTerrainEntry(data, 'missing'), false);
  assert.equal(hasWorldTerrainEntry(data, 'toString'), false);
  assert.equal(hasWorldTerrainEntry(null, 'worldOk'), false);
  assert.equal(hasWorldTerrainEntry([], 'worldOk'), false);
});

test('applyReviewedBriefingFallbacks preserves US bounds for untagged/3dep and allows matching world tags', async () => {
  const intlGeometry: LatLng[] = [
    { lat: 46.5, lng: 11.3 },
    { lat: 46.502, lng: 11.304 },
    { lat: 46.504, lng: 11.308 },
  ];
  const intlHash = await sha256Hex(encodePolyline5(intlGeometry));
  const usHash = await sha256Hex(encodePolyline5(SAMPLE_GEOMETRY));
  const samples = [1000, 1020, 1040];

  const terrainData = {
    'intl-world': [intlHash, samples, 'world:eudem,srtm'],
    'intl-untagged': [intlHash, samples],
    'intl-3dep': [intlHash, samples, THREE_DEP_SOURCE_TAG],
    'intl-bad-tag': [intlHash, samples, 'world:srtm,eudem'],
    'intl-bad-hash': [usHash, samples, 'world:eudem'],
    'us-untagged': [usHash, samples],
    'us-3dep': [usHash, samples, THREE_DEP_SOURCE_TAG],
  };

  const routes = [
    { id: 'intl-world', cacheAligned: true, decodedGeometry: intlGeometry, cacheDistanceKm: 0.5 },
    { id: 'intl-untagged', cacheAligned: true, decodedGeometry: intlGeometry, cacheDistanceKm: 0.5 },
    { id: 'intl-3dep', cacheAligned: true, decodedGeometry: intlGeometry, cacheDistanceKm: 0.5 },
    { id: 'intl-bad-tag', cacheAligned: true, decodedGeometry: intlGeometry, cacheDistanceKm: 0.5 },
    { id: 'intl-bad-hash', cacheAligned: true, decodedGeometry: intlGeometry, cacheDistanceKm: 0.5 },
    { id: 'us-untagged', cacheAligned: true, decodedGeometry: SAMPLE_GEOMETRY, cacheDistanceKm: 0.5 },
    { id: 'us-3dep', cacheAligned: true, decodedGeometry: SAMPLE_GEOMETRY, cacheDistanceKm: 0.5 },
  ];

  const result = await applyReviewedBriefingFallbacks(routes, {
    terrainData,
    technicalData: {},
  });
  const byId = new Map(result.map((r) => [r.id, r]));

  assert.equal(byId.get('intl-world')?.elevationProfile?.length, samples.length);
  assert.equal(byId.get('intl-untagged')?.elevationProfile, undefined);
  assert.equal(byId.get('intl-3dep')?.elevationProfile, undefined);
  assert.equal(byId.get('intl-bad-tag')?.elevationProfile, undefined);
  assert.equal(byId.get('intl-bad-hash')?.elevationProfile, undefined);
  assert.equal(byId.get('us-untagged')?.elevationProfile?.length, samples.length);
  assert.equal(byId.get('us-3dep')?.elevationProfile?.length, samples.length);
});

const corsica = [
  { lat: 41.92, lng: 8.73 },
  { lat: 41.922, lng: 8.731 },
];

test('terrain eligibility keeps IGN separate from world and US sources', () => {
  const data = {
    ign: ['hash', [100, 110], IGN_SOURCE_TAG],
    world: ['hash', [100, 110], 'world:eudem'],
    us: ['hash', [100, 110], THREE_DEP_SOURCE_TAG],
  };
  assert.equal(hasWorldTerrainEntry(data, 'ign'), false);
  assert.equal(isTerrainFallbackEligible(data, 'world', corsica), true);
  assert.equal(isTerrainFallbackEligible(data, 'us', corsica), false);
  assert.equal(isTerrainFallbackEligible(data, 'us', SAMPLE_GEOMETRY), true);
  assert.equal(isTerrainFallbackEligible(data, 'ign', SAMPLE_GEOMETRY), false);
  assert.equal(isTerrainFallbackEligible(data, 'ign', [
    { lat: 41, lng: -5.5 }, { lat: 51.5, lng: 10 },
  ]), true);
  for (const point of [
    { lat: 40.999, lng: 8 }, { lat: 51.501, lng: 8 },
    { lat: 45, lng: -5.501 }, { lat: 45, lng: 10.001 },
  ]) {
    assert.equal(isTerrainFallbackEligible(data, 'ign', [corsica[0], point, corsica[1]]), false);
  }
});

test('reconciliation accepts Corsica and rejects matching IGN hashes outside France', async () => {
  for (const geometry of [corsica, SAMPLE_GEOMETRY, [...corsica, { lat: 42, lng: 10.01 }]]) {
    const hash = await sha256Hex(encodePolyline5(geometry));
    const [route] = await applyReviewedBriefingFallbacks(
      [{ id: 'ign', cacheAligned: true, decodedGeometry: geometry, cacheDistanceKm: 0.25 }],
      { terrainData: { ign: [hash, [100, 110], IGN_SOURCE_TAG] }, technicalData: {} },
    );
    assert.equal(route.elevationProfile?.length, geometry === corsica ? 2 : undefined);
  }
});
