import test from 'node:test';
import assert from 'node:assert/strict';
import { encodePolyline5 } from '../src/lib/polyline.ts';
import { auditDutchSigns } from '../scripts/audit-dutch-signs.mjs';

const BASE_LAT = 52.18;
const BASE_LNG_START = 5.91;
const BASE_LNG_END = 5.93;

function makeDraft(overrides: Record<string, unknown> = {}) {
  const polyline = encodePolyline5([
    { lat: BASE_LAT, lng: BASE_LNG_START },
    { lat: BASE_LAT, lng: BASE_LNG_END },
  ]);
  return {
    title: 'Synthetic Veluwe Test',
    highway: 'NL-N302',
    roadCache: { polyline },
    ...overrides,
  };
}

function makeNwbFeature(
  wvkId: string,
  {
    wegnummer = 'N302',
    bst_code = 'HR',
    stt_naam = 'Otterloseweg',
    lat = BASE_LAT,
    lngStart = BASE_LNG_START,
    lngEnd = BASE_LNG_END,
  } = {},
) {
  return {
    type: 'Feature',
    properties: {
      wvk_id: wvkId,
      wegnummer,
      bst_code,
      stt_naam,
    },
    geometry: {
      type: 'MultiLineString',
      coordinates: [
        [
          [lngStart, lat],
          [lngEnd, lat],
        ],
      ],
    },
  };
}

function makeSignFeature(
  id: string,
  {
    rvvCode = 'C1',
    bearing = 90,
    roadSectionId = null as string | number | null,
    lat = BASE_LAT + 0.0002,
    lng = 5.92,
  } = {},
) {
  return {
    type: 'Feature',
    id,
    properties: {
      rvvCode,
      bearing,
      roadSectionId,
    },
    geometry: {
      type: 'Point',
      coordinates: [lng, lat],
    },
  };
}

function makeSignCollection(features: unknown[]) {
  return {
    type: 'FeatureCollection',
    features,
  };
}

test('deduplicates repeated sign IDs within and across FeatureCollections', () => {
  const draft = makeDraft();
  const nwb = [makeNwbFeature('1001')];
  const col1 = makeSignCollection([
    makeSignFeature('sign-dup', { rvvCode: 'C1', roadSectionId: '1001', lat: BASE_LAT + 0.0002 }),
    makeSignFeature('sign-dup', { rvvCode: 'G11', roadSectionId: null, lat: BASE_LAT + 0.0001 }),
    makeSignFeature('sign-unique', { rvvCode: 'G12a', roadSectionId: '1001', lat: BASE_LAT + 0.0003 }),
  ]);
  const col2 = makeSignCollection([
    makeSignFeature('sign-dup', { rvvCode: 'C15', roadSectionId: null, lat: BASE_LAT + 0.0004 }),
  ]);

  const report = auditDutchSigns(draft, nwb, [col1, col2]);

  assert.equal(report.totalSignFeaturesRead, 4);
  assert.equal(report.dedupedDuplicates, 2);
  assert.equal(report.uniqueSignCount, 2);
  assert.equal(report.reportedCount, 2);
  assert.equal(report.requiresManualReview, true);

  const dup = report.signs.find((s: { id: string }) => s.id === 'sign-dup');
  assert.ok(dup);
  assert.equal(dup.rvvCode, 'C1');
  assert.equal(dup.roadSectionId, '1001');
  assert.equal(dup.reason, 'within_60m_and_matching_mainline');
});

test('filters near vs far signs, mainline HR matching, and non-C/G codes', () => {
  const draft = makeDraft({ highway: ' nl-n 302 ' });
  const nwb = [
    makeNwbFeature('hr-match', { wegnummer: 'N302', bst_code: 'HR', lat: BASE_LAT }),
    makeNwbFeature('par-same-num', { wegnummer: 'N302', bst_code: 'PAR', lat: BASE_LAT + 0.0015 }),
    makeNwbFeature('hr-other-num', { wegnummer: 'N304', bst_code: 'HR', lat: BASE_LAT + 0.0015 }),
  ];

  const col = makeSignCollection([
    // Within 60 m (~22 m), C sign, matching HR mainline
    makeSignFeature('near-c-mainline', {
      rvvCode: 'c1',
      roadSectionId: 'hr-match',
      lat: BASE_LAT + 0.0002,
      lng: 5.92,
    }),
    // Within 60 m (~11 m), G sign, no mainline match
    makeSignFeature('near-g-only', {
      rvvCode: 'G11',
      roadSectionId: 'hr-other-num',
      lat: BASE_LAT + 0.0001,
      lng: 5.92,
    }),
    // Within 60 m (~22 m), non-C/G code -> excluded from report, counted in uniqueSignCount
    makeSignFeature('near-b-ignored', {
      rvvCode: 'B1',
      roadSectionId: 'hr-match',
      lat: BASE_LAT + 0.0002,
      lng: 5.92,
    }),
    // Far (~167 m), C sign, matching HR mainline -> included as matching_mainline
    makeSignFeature('far-c-mainline', {
      rvvCode: 'C15',
      roadSectionId: 'hr-match',
      lat: BASE_LAT + 0.0015,
      lng: 5.92,
    }),
    // Far (~167 m), G sign, matching HR mainline -> excluded (only C matches mainline)
    makeSignFeature('far-g-mainline', {
      rvvCode: 'G13',
      roadSectionId: 'hr-match',
      lat: BASE_LAT + 0.0015,
      lng: 5.92,
    }),
    // Far (~167 m), C sign, same road number but PAR (not HR) -> excluded
    makeSignFeature('far-c-par', {
      rvvCode: 'C1',
      roadSectionId: 'par-same-num',
      lat: BASE_LAT + 0.0015,
      lng: 5.92,
    }),
    // Far (~167 m), C sign, different road number -> excluded
    makeSignFeature('far-c-other', {
      rvvCode: 'C1',
      roadSectionId: 'hr-other-num',
      lat: BASE_LAT + 0.0015,
      lng: 5.92,
    }),
  ]);

  const report = auditDutchSigns(draft, nwb, [col]);

  assert.equal(report.normalizedRoadNumber, 'N302');
  assert.equal(report.totalSignFeaturesRead, 7);
  assert.equal(report.uniqueSignCount, 7);
  assert.equal(report.reportedCount, 3);

  assert.deepEqual(
    report.signs.map((s: { id: string; reason: string }) => [s.id, s.reason]),
    [
      ['near-g-only', 'within_60m'],
      ['near-c-mainline', 'within_60m_and_matching_mainline'],
      ['far-c-mainline', 'matching_mainline'],
    ],
  );

  assert.equal(report.signs[0].withinProximity, true);
  assert.equal(report.signs[0].matchedMainline, false);
  assert.equal(report.signs[1].withinProximity, true);
  assert.equal(report.signs[1].matchedMainline, true);
  assert.equal(report.signs[2].withinProximity, false);
  assert.equal(report.signs[2].matchedMainline, true);
});

test('assigns nearestRoad when roadSectionId is null, blank, or missing from NWB', () => {
  const draft = makeDraft();
  const nwb = [
    makeNwbFeature('sec-close', {
      wegnummer: 'N302',
      bst_code: 'HR',
      stt_naam: 'Close Lane',
      lat: BASE_LAT + 0.0001,
    }),
    makeNwbFeature('sec-far', {
      wegnummer: 'N304',
      bst_code: 'PAR',
      stt_naam: 'Far Lane',
      lat: BASE_LAT + 0.0008,
    }),
  ];

  const col = makeSignCollection([
    makeSignFeature('unassigned-null', {
      rvvCode: 'C1',
      roadSectionId: null,
      lat: BASE_LAT + 0.0002,
      lng: 5.92,
    }),
    makeSignFeature('unassigned-blank', {
      rvvCode: 'G11',
      roadSectionId: '   ',
      lat: BASE_LAT + 0.0002,
      lng: 5.92,
    }),
    makeSignFeature('unassigned-unknown', {
      rvvCode: 'C6',
      roadSectionId: '999999',
      lat: BASE_LAT + 0.0002,
      lng: 5.92,
    }),
    makeSignFeature('assigned-known', {
      rvvCode: 'C1',
      roadSectionId: 'sec-close',
      lat: BASE_LAT + 0.0002,
      lng: 5.92,
    }),
  ]);

  const report = auditDutchSigns(draft, nwb, [col]);
  assert.equal(report.reportedCount, 4);

  for (const id of ['unassigned-null', 'unassigned-blank', 'unassigned-unknown']) {
    const sign = report.signs.find((s: { id: string }) => s.id === id);
    assert.ok(sign);
    assert.equal(sign.road, null);
    assert.ok(sign.nearestRoad);
    assert.equal(sign.nearestRoad.wvk_id, 'sec-close');
    assert.equal(sign.nearestRoad.stt_naam, 'Close Lane');
    assert.equal(typeof sign.nearestRoad.distanceMeters, 'number');
    assert.ok(sign.nearestRoad.distanceMeters < 20);
  }

  const assigned = report.signs.find((s: { id: string }) => s.id === 'assigned-known');
  assert.ok(assigned);
  assert.ok(assigned.road);
  assert.equal(assigned.road.wvk_id, 'sec-close');
  assert.equal(assigned.nearestRoad, null);
});

test('throws on malformed draft, NWB, and sign inputs', () => {
  const validDraft = makeDraft();
  const validNwb = [makeNwbFeature('1001')];
  const validSigns = [makeSignCollection([makeSignFeature('s1')])];

  // Draft validation
  assert.throws(() => auditDutchSigns(null, validNwb, validSigns), /Invalid draft row/);
  assert.throws(() => auditDutchSigns([], validNwb, validSigns), /Invalid draft row/);
  assert.throws(() => auditDutchSigns({ title: 'No polyline' }, validNwb, validSigns), /roadCache\.polyline/);
  assert.throws(
    () =>
      auditDutchSigns(
        makeDraft({ roadCache: { polyline: encodePolyline5([{ lat: BASE_LAT, lng: BASE_LNG_START }]) } }),
        validNwb,
        validSigns,
      ),
    /at least 2 points/,
  );

  // NWB validation
  assert.throws(() => auditDutchSigns(validDraft, [], validSigns), /Invalid NWB input/);
  assert.throws(
    () => auditDutchSigns(validDraft, [{ type: 'Feature', properties: null, geometry: null }], validSigns),
    /Invalid NWB feature properties/,
  );
  assert.throws(
    () => auditDutchSigns(validDraft, [{ type: 'Feature', properties: { wvk_id: ' ' }, geometry: null }], validSigns),
    /Missing NWB properties\.wvk_id/,
  );
  assert.throws(
    () =>
      auditDutchSigns(
        validDraft,
        [{ type: 'Feature', properties: { wvk_id: '1' }, geometry: { type: 'LineString', coordinates: [] } }],
        validSigns,
      ),
    /MultiLineString/,
  );
  assert.throws(
    () =>
      auditDutchSigns(
        validDraft,
        [
          {
            type: 'Feature',
            properties: { wvk_id: '1' },
            geometry: { type: 'MultiLineString', coordinates: [[[5.91, 52.18]]] },
          },
        ],
        validSigns,
      ),
    /Invalid NWB line/,
  );
  assert.throws(
    () =>
      auditDutchSigns(
        validDraft,
        [
          {
            type: 'Feature',
            properties: { wvk_id: '1' },
            geometry: {
              type: 'MultiLineString',
              coordinates: [
                [
                  [5.91, 95],
                  [5.92, 52.18],
                ],
              ],
            },
          },
        ],
        validSigns,
      ),
    /Invalid NWB coordinate/,
  );

  // Sign validation
  assert.throws(() => auditDutchSigns(validDraft, validNwb, []), /at least one NDW sign/);
  assert.throws(
    () => auditDutchSigns(validDraft, validNwb, [{ type: 'Feature', features: [] }]),
    /FeatureCollection/,
  );
  assert.throws(
    () => auditDutchSigns(validDraft, validNwb, [makeSignCollection([{ id: '', properties: {}, geometry: {} }])]),
    /Missing sign feature\.id/,
  );
  assert.throws(
    () =>
      auditDutchSigns(validDraft, validNwb, [
        makeSignCollection([
          {
            type: 'Feature',
            id: 'no-rvv',
            properties: { rvvCode: ' ' },
            geometry: { type: 'Point', coordinates: [5.92, 52.18] },
          },
        ]),
      ]),
    /Missing properties\.rvvCode/,
  );
  assert.throws(
    () =>
      auditDutchSigns(validDraft, validNwb, [
        makeSignCollection([
          {
            type: 'Feature',
            id: 'bad-bearing',
            properties: { rvvCode: 'C1', bearing: Number.NaN },
            geometry: { type: 'Point', coordinates: [5.92, 52.18] },
          },
        ]),
      ]),
    /Invalid properties\.bearing/,
  );
  assert.throws(
    () =>
      auditDutchSigns(validDraft, validNwb, [
        makeSignCollection([
          {
            type: 'Feature',
            id: 'bad-geom',
            properties: { rvvCode: 'C1' },
            geometry: { type: 'Point', coordinates: [190, 52.18] },
          },
        ]),
      ]),
    /Invalid Point geometry/,
  );
});
