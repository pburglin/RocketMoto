import assert from 'node:assert/strict';
import test from 'node:test';
import { ignBends } from '../src/data/ignBends.ts';
import { formatDistance } from '../src/lib/geo.ts';
import type { TechnicalSection } from '../src/lib/routeConfidence.ts';
import { readFileSync } from 'node:fs';
import { decodePolyline5, encodePolyline5 } from '../src/lib/polyline.ts';
import {
  formatTechnicalFallbackSections,
  loadTechnicalFallback,
  resolveTechnicalFallback,
  TECHNICAL_ALL_ROADS_SOURCE_URL,
  TECHNICAL_FALLBACK_DATA,
  TECHNICAL_NDOT_SOURCE_URL,
  TECHNICAL_SOURCE_URL,
  TECHNICAL_UDOT_SOURCE_URL,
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

const EXPECTED_NDOT_SOURCE_URL =
  'https://gis.dot.nv.gov/arcgis/rest/services/ArcGISOnline/ALRS_Download/FeatureServer/1';

const EXPECTED_NDOT_ENTRIES = [
  {
    title: 'Kingsbury Grade (NV-207)',
    id: '06b5ef34-6d52-4719-ab95-d4420b136386',
    reviewedDistanceKm: 22.16,
    hash: '8f9efc2e6eaeb70e019a139a8da0283dae3047dbc0d9444c685c8288ae5fc3c1',
    ranges: [
      [2.5, 2.8],
      [4.1, 4.4],
    ],
  },
  {
    title: 'Mount Rose Highway',
    id: '328d5741-5528-4473-b268-bf4ca85f995b',
    reviewedDistanceKm: 42.148,
    hash: 'c36511d6a1a9de6cd69ddaf208904566ea2cd6e3d0df433a33abf5871995a1f8',
    ranges: [
      [17.6, 17.9],
      [19.5, 19.9],
    ],
  },
  {
    title: 'Denio Junction and the Sheldon refuge',
    id: '7314546c-95c1-4f36-8036-cd88ee51d8e8',
    reviewedDistanceKm: 176.98,
    hash: 'aed270f66db5964980f5cc65e82c589123befc44ca1bc99c6ddead6488857d32',
    ranges: [[105.2, 105.5]],
  },
  {
    title: 'Deer Creek Road',
    id: '82f7aa1e-7d69-48da-b306-e2d38f21f548',
    reviewedDistanceKm: 14.26,
    hash: '7774aa87134511b9263c3b9894d5c08444555272edecde7b441fca1e8786368a',
    ranges: [[0, 0.2]],
  },
  {
    title: 'Angel Lake Scenic Byway',
    id: 'e31e8961-0ddf-4ef8-ae57-5b87f27bcd70',
    reviewedDistanceKm: 20.71,
    hash: '23ba618face8df2b233dfa28ef897753bb893ecf31dfc1603832eb37c7cc180b',
    ranges: [
      [14.1, 14.4],
      [16.8, 17.9],
    ],
  },
] as const;

const EXPECTED_UDOT_SOURCE_URL =
  'https://services.arcgis.com/pA2nEVnB6tquxgOW/arcgis/rest/services/UDOT_Routes_ALRS/FeatureServer/0';

const EXPECTED_UDOT_ENTRIES = [
  {
    title: 'Parowan to Panguitch via Brian Head',
    id: '11fae06e-74a0-4e28-a827-94bc8544e4f2',
    reviewedDistanceKm: 75.79,
    hash: 'ae4a5dd4087a882ecdf48559a0c1777bfa1214d4c37d11c5014e32be46f537c8',
    ranges: [[16.4, 16.9]],
  },
  {
    title: 'Colorado River Scenic Byway',
    id: '239071f0-77ab-4b21-93f4-321e1668c13a',
    reviewedDistanceKm: 96.26,
    hash: '5a58b41a629ff3f4f0761eb5ed25ffcebb0b3632df04a24f30e1a93323263db5',
    ranges: [[92, 92.3]],
  },
  {
    title: 'Monument Valley Highway',
    id: '28c099d3-9151-4038-980c-e4322f6c1e58',
    reviewedDistanceKm: 80.54,
    hash: 'b3903b838a4e15ca72f0ecf1158d3d829f022f4d0b5b607c45f8a2c54b4e05ec',
    ranges: [[39.9, 40.2]],
  },
  {
    title: 'Scenic Byway 12',
    id: '9c7c3aba-fc63-4d9f-a909-6affd0cdb37f',
    reviewedDistanceKm: 200.87,
    hash: '22a442e8f3c861f8a792aea9080a38267e16b74edda838f2e4ae015ed8783aba',
    ranges: [[120.5, 120.9]],
  },
  {
    title: 'Flaming Gorge-Uintas Byway',
    id: 'd1d4942a-f344-4eeb-8c6a-acf9f3675745',
    reviewedDistanceKm: 121.76,
    hash: 'e2495130c853ce9feb24e5958214a83023efddd26901722b15131c546bbc3952',
    ranges: [[93.7, 94]],
  },
  {
    title: 'Utah State Route 44 (Sheep Creek)',
    id: 'd4b71019-bce6-448f-a459-d7e3d52dd0dd',
    reviewedDistanceKm: 48.33,
    hash: '48a0295aef86b65ebc1c088581d75b43694c83fc214fb9ccc8c4570ffdd06fba',
    ranges: [[1.4, 1.7]],
  },
  {
    title: 'Alpine Loop Scenic Byway',
    id: 'dd57e43a-0fca-4b2c-b675-59ccd49cdd98',
    reviewedDistanceKm: 38.77,
    hash: '90036435f50c4da15c8fd6259747d0da9f98c0ed77fdbe5a181fdec0641a8538',
    ranges: [
      [7.6, 8.6],
      [14.2, 16.2],
      [17.4, 18.5],
      [20.3, 21.4],
      [22.1, 23.3],
      [25.8, 27.5],
    ],
  },
  {
    title: 'Moki Dugway',
    id: 'ed55d92b-6c39-4930-9d28-e45805a50836',
    reviewedDistanceKm: 64.56,
    hash: '2e3b980b78becff1fd902b7dd79e06d83964b8137b5a89892887614f70f59c02',
    ranges: [
      [44.3, 45.5],
      [45.7, 46.8],
      [47.3, 47.6],
    ],
  },
] as const;

const EXPECTED_IGN_IDS = [
  '053966aa-8fbb-4fce-a1aa-b71d1c764f00',
  '13fc232b-6c34-470d-9f02-d03d2026677f',
  '285ac939-3939-41d2-a08f-3f67ca7d7467',
  '3030a588-b48c-49bf-baae-19199e1aebc7',
  '3405b3d8-bdb8-43e8-bda3-3a896f9f7600',
  '4ed48587-4b51-428a-82a3-bfc7a679794d',
  '577e28e0-0067-4e07-9073-5f6097bdfe66',
  '7338b7e8-e97d-4eaa-8f8f-9cb0146100c1',
  '9597968c-e170-42d9-b0a5-002e553542b4',
  'bccf6ba5-5231-41ba-bbf8-8bf4f326ae13',
  'c57a8368-a017-4da0-a210-85d56a71bd6d',
  'e1136515-6d78-4d1a-af85-8819ba5f174a',
  'ecef3784-cf70-4a5d-819e-8d2668428f65',
  'f2734df6-0215-4df9-9757-225e94a40bab',
  'fc6d2315-b8f0-4cda-88d0-39189f59be29',
];

const indianaIds = {
  morgan: "72ca7907-e7a3-4fc6-816c-80561b0e6c60",
  brown: "12e35be0-9afa-4d8d-b7ac-0cd8444747a8",
  nineveh: "0e320ab0-5a55-4582-a86c-0cd588a42249",
  "sugar": "cd4fbefc-a33f-48dd-bf2a-ee47a3899f3d",
  "bass": "874de169-038e-4441-9913-3c8695112ea4",
  "monroe": "0217e489-bcb6-440b-927f-5b37f4fe1edf"
};
const idahoIds = {
  elkcity: '07404e0c-4551-40ed-8ba1-8b70fcbe536e',
  clearwater: '1c19946e-1bdf-4717-b2b0-e27b3e00888c',
  losttrail: 'e7dfe3ef-caab-4244-88e2-7875184482d1',
};
const connecticutIds = { marsh: '044f2c5d-3630-4216-b291-a61c1d4db0d1' };
const alabamaIds = {
  rim: '7a538dad-a198-4225-ae30-2981228a1780',
  sky: '758a9b00-7233-4650-9d02-f62f6b893962',
  dragon: '9483df98-75c5-4a82-9315-bc27cbc372ba',
};

const arkansasIds = {
  "ar154": "2ef8813d-71e1-4cd4-a5fd-9cf2e9491a74",
  "ar23": "da6d5bc9-8290-4fa2-bf55-a3fd6c60aa41",
  "ar309": "4cdfc191-cec5-4f2d-b06f-62fa033708a0",
  "ar7": "558af16e-0988-4dc9-b4ad-e74caa8135d4",
  "ar88": "8cddde33-319b-48f2-a6f8-52d09b8ca16b",
  "spring": "251cd9a7-5fcd-4c49-922c-2a55da0a9564",
  "st-francis": "94e3d146-d49b-48c0-bf59-c6c33fb5f990"
};

test('TECHNICAL_FALLBACK_DATA defines only the expected public roads with distinct labels and no mileposts or difficulty', () => {
  const routeIds = Object.keys(TECHNICAL_FALLBACK_DATA).sort();
  assert.deepEqual(
    routeIds,
    [
      'af7a1540-5980-4676-a2be-c293038b7706',
      'bcaea0c6-8a5c-4d1f-ac91-4259731839cb',
      ...EXPECTED_ALL_ROADS_ENTRIES.map((e) => e.id),
      ...EXPECTED_NDOT_ENTRIES.map((e) => e.id),
      ...EXPECTED_IGN_IDS,
      ...Object.values(indianaIds),
      ...Object.values(idahoIds),
      ...Object.values(connecticutIds),
      ...Object.values(alabamaIds),
      ...Object.values(arkansasIds),
      ...EXPECTED_UDOT_ENTRIES.map((e) => e.id),
    ].sort(),
  );

  assert.equal(TECHNICAL_NDOT_SOURCE_URL, EXPECTED_NDOT_SOURCE_URL);
  assert.equal(TECHNICAL_UDOT_SOURCE_URL, EXPECTED_UDOT_SOURCE_URL);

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

  for (const expected of EXPECTED_NDOT_ENTRIES) {
    const entry = TECHNICAL_FALLBACK_DATA[expected.id];
    assert.ok(entry, expected.title);
    assert.equal(entry.hash, expected.hash);
    assert.equal(entry.reviewedDistanceKm, expected.reviewedDistanceKm);
    assert.equal(entry.sourceUrl, TECHNICAL_NDOT_SOURCE_URL);
    assert.deepEqual(
      entry.sections.map((s) => [s.startKm, s.endKm]),
      expected.ranges.map(([startKm, endKm]) => [startKm, endKm]),
    );
    assert.equal(entry.sections[0].startKm >= 0, true);
    for (let i = 0; i < entry.sections.length - 1; i += 1) {
      assert.equal(entry.sections[i].endKm < entry.sections[i + 1].startKm, true);
    }
    assert.equal(
      entry.sections[entry.sections.length - 1].endKm <= expected.reviewedDistanceKm,
      true,
    );
    for (const sec of entry.sections) {
      assert.doesNotMatch(
        sec.description,
        /\b(mph|km\/h|speed|safe|guaranteed|open|closed|permit|paved|asphalt|gravel|dirt|unpaved|surface|north|south|east|west|uphill|downhill|climb|descend)\b/i,
      );
    }
  }

  for (const expected of EXPECTED_UDOT_ENTRIES) {
    const entry = TECHNICAL_FALLBACK_DATA[expected.id];
    assert.ok(entry, expected.title);
    assert.equal(entry.hash, expected.hash);
    assert.equal(entry.reviewedDistanceKm, expected.reviewedDistanceKm);
    assert.equal(entry.sourceUrl, TECHNICAL_UDOT_SOURCE_URL);
    assert.deepEqual(
      entry.sections.map((s) => [s.startKm, s.endKm]),
      expected.ranges.map(([startKm, endKm]) => [startKm, endKm]),
    );
    assert.equal(entry.sections[0].startKm >= 0, true);
    for (let i = 0; i < entry.sections.length - 1; i += 1) {
      assert.equal(entry.sections[i].endKm < entry.sections[i + 1].startKm, true);
    }
    assert.equal(
      entry.sections[entry.sections.length - 1].endKm <= expected.reviewedDistanceKm,
      true,
    );
    for (const sec of entry.sections) {
      assert.doesNotMatch(
        sec.description,
        /\b(mph|km\/h|speed|safe|guaranteed|open|closed|permit|paved|asphalt|gravel|dirt|unpaved|surface|north|south|east|west|uphill|downhill|climb|descend)\b/i,
      );
      if (
        expected.id === 'd1d4942a-f344-4eeb-8c6a-acf9f3675745' ||
        expected.id === 'd4b71019-bce6-448f-a459-d7e3d52dd0dd'
      ) {
        assert.match(`${sec.label} ${sec.description}`, /\bUS[\s-]?191\b/i);
        assert.doesNotMatch(`${sec.label} ${sec.description}`, /\bSR[\s-]?44\b/i);
      }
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
  for (const expected of [
    ...EXPECTED_ALL_ROADS_ENTRIES,
    ...EXPECTED_NDOT_ENTRIES,
    ...EXPECTED_UDOT_ENTRIES,
    ...ignBends.map(({ id, distance }) => ({ id, reviewedDistanceKm: distance })),
  ]) {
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

test('formatTechnicalFallbackSections formats forward and reversed offsets and units for all new NDOT entries', () => {
  for (const expected of EXPECTED_NDOT_ENTRIES) {
    const entry = TECHNICAL_FALLBACK_DATA[expected.id];
    assert.ok(entry, expected.title);
    const fallback: ResolvedTechnicalFallback = {
      sourceUrl: entry.sourceUrl,
      sections: entry.sections,
    };

    for (const unit of ['km', 'mi'] as const) {
      const forward = formatTechnicalFallbackSections(
        fallback,
        expected.reviewedDistanceKm,
        unit,
        false,
      );
      assert.ok(forward, `${expected.title} forward ${unit}`);
      assert.equal(forward.technicalSourceUrl, TECHNICAL_NDOT_SOURCE_URL);
      assert.deepEqual(
        forward.technicalSections.map((s) => s.id),
        entry.sections.map((s) => s.id),
      );
      for (let i = 0; i < expected.ranges.length; i += 1) {
        const [startKm, endKm] = expected.ranges[i];
        const sec: TechnicalSection = forward.technicalSections[i];
        assert.match(
          sec.description ?? '',
          new RegExp(
            `Est\\. ${formatDistance(startKm, unit)}–${formatDistance(endKm, unit)} from current start\\.`,
          ),
        );
        assert.equal(sec.milepost, undefined);
        assert.equal(sec.difficulty, undefined);
      }

      const reversed = formatTechnicalFallbackSections(
        fallback,
        expected.reviewedDistanceKm,
        unit,
        true,
      );
      assert.ok(reversed, `${expected.title} reversed ${unit}`);
      assert.equal(reversed.technicalSourceUrl, TECHNICAL_NDOT_SOURCE_URL);
      assert.deepEqual(
        reversed.technicalSections.map((s) => s.id),
        [...entry.sections].reverse().map((s) => s.id),
      );
      const reversedRanges = [...expected.ranges].reverse();
      for (let i = 0; i < reversedRanges.length; i += 1) {
        const [startKm, endKm] = reversedRanges[i];
        const sec: TechnicalSection = reversed.technicalSections[i];
        assert.match(
          sec.description ?? '',
          new RegExp(
            `Est\\. ${formatDistance(expected.reviewedDistanceKm - endKm, unit)}–${formatDistance(expected.reviewedDistanceKm - startKm, unit)} from current start\\.`,
          ),
        );
        assert.equal(sec.milepost, undefined);
        assert.equal(sec.difficulty, undefined);
      }
    }
  }
});

test('formatTechnicalFallbackSections formats forward and reversed offsets and units for all new UDOT entries', () => {
  for (const expected of EXPECTED_UDOT_ENTRIES) {
    const entry = TECHNICAL_FALLBACK_DATA[expected.id];
    assert.ok(entry, expected.title);
    const fallback: ResolvedTechnicalFallback = {
      sourceUrl: entry.sourceUrl,
      sections: entry.sections,
    };

    for (const unit of ['km', 'mi'] as const) {
      const forward = formatTechnicalFallbackSections(
        fallback,
        expected.reviewedDistanceKm,
        unit,
        false,
      );
      assert.ok(forward, `${expected.title} forward ${unit}`);
      assert.equal(forward.technicalSourceUrl, TECHNICAL_UDOT_SOURCE_URL);
      assert.deepEqual(
        forward.technicalSections.map((s) => s.id),
        entry.sections.map((s) => s.id),
      );
      for (let i = 0; i < expected.ranges.length; i += 1) {
        const [startKm, endKm] = expected.ranges[i];
        const sec: TechnicalSection = forward.technicalSections[i];
        assert.match(
          sec.description ?? '',
          new RegExp(
            `Est\\. ${formatDistance(startKm, unit)}–${formatDistance(endKm, unit)} from current start\\.`,
          ),
        );
        assert.equal(sec.milepost, undefined);
        assert.equal(sec.difficulty, undefined);
      }

      const reversed = formatTechnicalFallbackSections(
        fallback,
        expected.reviewedDistanceKm,
        unit,
        true,
      );
      assert.ok(reversed, `${expected.title} reversed ${unit}`);
      assert.equal(reversed.technicalSourceUrl, TECHNICAL_UDOT_SOURCE_URL);
      assert.deepEqual(
        reversed.technicalSections.map((s) => s.id),
        [...entry.sections].reverse().map((s) => s.id),
      );
      const reversedRanges = [...expected.ranges].reverse();
      for (let i = 0; i < reversedRanges.length; i += 1) {
        const [startKm, endKm] = reversedRanges[i];
        const sec: TechnicalSection = reversed.technicalSections[i];
        assert.match(
          sec.description ?? '',
          new RegExp(
            `Est\\. ${formatDistance(expected.reviewedDistanceKm - endKm, unit)}–${formatDistance(expected.reviewedDistanceKm - startKm, unit)} from current start\\.`,
          ),
        );
        assert.equal(sec.milepost, undefined);
        assert.equal(sec.difficulty, undefined);
      }
    }
  }
});

test('IGN registers two measured bends per reviewed ride and mirrors offsets from either start', () => {
  const source = 'https://www.data.gouv.fr/datasets/bd-topo-r';
  assert.deepEqual(ignBends.map(({ id }) => id).sort(), EXPECTED_IGN_IDS);
  for (const { id, title, hash, distance, sections } of ignBends) {
    const entry = TECHNICAL_FALLBACK_DATA[id];
    assert.ok(entry, title);
    assert.equal(entry.hash, hash);
    assert.equal(entry.reviewedDistanceKm, distance);
    assert.equal(entry.sourceUrl, source);
    assert.equal(sections.length, 2);
    assert.equal(entry.sections.length, 2);
    assert.ok(sections[0].endKm < sections[1].startKm);
    for (const [index, bend] of sections.entries()) {
      const registered = entry.sections[index];
      assert.equal(registered.startKm, bend.startKm);
      assert.equal(registered.endKm, bend.endKm);
      assert.ok(0 <= bend.startKm && bend.startKm < bend.km);
      assert.ok(bend.km < bend.endKm && bend.endKm <= distance);
      assert.equal(bend.angle, Math.round(bend.trackTurn / 5) * 5);
      assert.ok(Math.abs(bend.trackTurn - bend.roadTurn) <= 6);
      assert.ok(bend.offsetM >= 0 && bend.offsetM <= 10);
    }

    for (const reversed of [false, true]) {
      const ordered = reversed ? [...sections].reverse() : sections;
      for (const unit of ['km', 'mi'] as const) {
        const result = formatTechnicalFallbackSections(entry, distance, unit, reversed);
        assert.ok(result, title);
        assert.equal(result.technicalSourceUrl, source);
        assert.equal(result.technicalSections.length, 2);
        for (const [i, bend] of ordered.entries()) {
          const section: TechnicalSection = result.technicalSections[i];
          const start = reversed ? distance - bend.endKm : bend.startKm;
          const end = reversed ? distance - bend.startKm : bend.endKm;
          assert.equal(section.label, bend.label);
          const text = section.description ?? '';
          assert.ok(text.startsWith(`Est. ${formatDistance(start, unit)}–${formatDistance(end, unit)} from current start.`), text);
          assert.ok(text.includes(`${bend.angle}°`), text);
          assert.equal(/winter closure/i.test(text), bend.winter, bend.label);
        }
      }
    }
  }
});

for (const [state, ids] of Object.entries({ indiana: indianaIds, idaho: idahoIds, connecticut: connecticutIds, alabama: alabamaIds, arkansas: arkansasIds })) {
  test(state + ' bends match the saved tracks and follow rider direction and units', async () => {
    for (const [name, id] of Object.entries(ids)) {
      const path = new URL('../docs/catalog/' + state + '-' + name + '.json', import.meta.url);
      const [draft] = JSON.parse(readFileSync(path, 'utf8'));
      const geometry = decodePolyline5(draft.roadCache.polyline);
      const distance = draft.distanceKm;
      const entry = await loadTechnicalFallback(id, geometry, distance);
      assert.ok(entry, name);
      assert.equal(entry.sourceUrl, draft.details.surfaceSourceUrl ?? draft.sources[state === 'indiana' ? 2 : 1]);
      if (state === 'indiana') {
        const centers: Record<string, [number, number][][]> = {
          brown: [[[5.56, 17.8758]]],
          nineveh: [[[4.2522, 25.2819]]],
          morgan: [[[20.0347, 22.3774]], [[26.396, 16.0161]]],
          sugar: [[[33.6874, 25.1023], [33.9557, 24.834]], [[45.0126, 13.7771]]],
          bass: [[[18.4402, 42.2126]]],
          monroe: [[[37.9827, 18.8301]]],
        };
        assert.equal(entry.sections.length, centers[name].length);
        for (const [index, section] of entry.sections.entries()) {
          for (const [km, reverseKm] of centers[name][index]) {
            assert.ok(section.startKm < km && km < section.endKm);
            assert.ok(distance - section.endKm < reverseKm && reverseKm < distance - section.startKm);
          }
        }
      }
      if (state === 'idaho') {
        const centers: Record<string, [number, number]> = {
          clearwater: [25.7927, 16.5939],
          losttrail: [66.7794, 7.4125],
          elkcity: [76.019, 3.617],
        };
        const [forward, reverse] = centers[name];
        assert.equal(entry.sections.length, 1);
        const [{ startKm, endKm }] = entry.sections;
        assert.ok(startKm < forward && forward < endKm);
        assert.ok(distance - endKm < reverse && reverse < distance - startKm);
      }
      if (state === 'connecticut') {
        assert.equal(entry.sections.length, 1);
        const [{ startKm, endKm }] = entry.sections;
        assert.ok(startKm < 7.3071 && 7.3071 < endKm);
        assert.ok(distance - endKm < 7.1928 && 7.1928 < distance - startKm);
      }
      if (state === 'alabama') {
        assert.equal(entry.sections.length, { rim: 5, sky: 1, dragon: 3 }[name]);
      }
      assert.equal(await loadTechnicalFallback(id, geometry, distance + 1), null);
      assert.equal(await loadTechnicalFallback(id, geometry.slice(1), distance), null);
      for (const reversed of [false, true]) {
        const ordered = reversed ? [...entry.sections].reverse() : entry.sections;
        for (const unit of ['km', 'mi'] as const) {
          const result = formatTechnicalFallbackSections(entry, distance, unit, reversed);
          assert.ok(result);
          for (const [i, bend] of ordered.entries()) {
            const section = result.technicalSections[i];
            assert.equal(section.label, bend.label);
            assert.ok(section.description?.includes(formatDistance(reversed ? distance - bend.endKm : bend.startKm, unit)));
          }
        }
      }
    }
  });
}
