import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewSummerInventory } from '../scripts/catalog-white-mountains.mjs';

function inventory(ids = ['201', '201.1']) {
  return {
    spatialReference: { wkid: 4326 },
    geometryType: 'esriGeometryPolyline',
    features: ids.map((id, i) => ({
      attributes: {
        ROUTE_PLAN_ID: id,
        ROUTE_PRMRY_NM: id === '027' ? 'Trail Creek Trail' : id === '029' ? "Lee's Cabin Spurs"
          : id.startsWith('2') ? 'Quartz Creek Trail' : 'Wickersham Creek Trail',
        ADM_UNIT_CD: 'AKF02000',
        NEPA_DOC_NUM: 'DOI-BLM-AK-F020-2019-0015-EA',
        PLAN_ROUTE_DSGNTN_AUTH: 'BLM',
        PLAN_OHV_ROUTE_DSGNTN: 'Limited',
        OHV_ROUTE_DSGNTN_LIM: 'Limited by Type of Vehicle and Season',
        PLAN_ACCESS_RSTRCT: 'None',
        PLAN_SEASON_RSTRCT_CODE: 'YES',
        PLAN_MODE_TRNSPRT: 'Motorized',
        PLAN_ALLOW_MODE_TRNSPRT: 'MTC_ATV_UTV_SHARED',
        EXSTNG_AUTH_CODE: 'YES',
        OHV_USE_SUMMER: 'Use is limited to OHVs weighing 1500 pounds or less Curb Weight and up to 64 inches wide',
      },
      geometry: { paths: [[[-147, 65.2 + i / 1000], [-147, 65.2 + (i + 1) / 1000]]] },
    })),
  };
}

test('Quartz mainline is review-only even when both designations and raw joins match', () => {
  const data = inventory();
  data.features.reverse();
  const report = reviewSummerInventory(data, 'quartz');
  assert.equal(report.status, 'needs_review');
  assert.equal(report.segments[1].joinM, 0);
  assert.deepEqual(report.segments.flatMap(s => s.issues), []);
  assert.doesNotMatch(JSON.stringify(report), /polyline|paths|coordinates/i);
});

test('summer restrictions and missing motorcycle evidence survive continuous Wickersham geometry', () => {
  const data = inventory(['011', '016', '023', '023.1', '023.2', '027', '029']);
  data.features[5].attributes.OHV_USE_SUMMER = 'Non-motorized and mechanized use only';
  data.features[6].attributes.PLAN_ALLOW_MODE_TRNSPRT = 'UNK';
  const { segments } = reviewSummerInventory(data, 'wickersham');
  assert.deepEqual(segments[5].issues, ['OHV_USE_SUMMER']);
  assert.deepEqual(segments[6].issues, ['PLAN_ALLOW_MODE_TRNSPRT']);
});

test('inventory never fills missing links or reverses a source segment to force a join', () => {
  const data = inventory();
  data.features[1].geometry.paths[0].reverse();
  const { segments } = reviewSummerInventory(data, 'quartz');
  assert.ok(segments[1].joinM > 110);
  assert.ok(segments[1].lengthM < 112);
  assert.deepEqual(segments[1].issues, ['disconnected']);
});

test('reject incomplete, ambiguous, wrong-trail, multipart or malformed data', () => {
  const data = inventory();
  for (const bad of [{ ...data, exceededTransferLimit: true }, { ...data, spatialReference: { wkid: 3857 } },
    inventory(['201']), inventory(['201', '201', '201.1'])]) {
    assert.throws(() => reviewSummerInventory(bad, 'quartz'));
  }
  data.features[0].geometry.paths.push([]);
  assert.throws(() => reviewSummerInventory(data, 'quartz'), /single line/);
  data.features[0].geometry.paths.pop();
  data.features[0].geometry.paths[0][0][0] = NaN;
  assert.throws(() => reviewSummerInventory(data, 'quartz'), /coordinate/);
  data.features[0].attributes.ROUTE_PRMRY_NM = 'Spur';
  assert.throws(() => reviewSummerInventory(data, 'quartz'), /Unexpected trail/);
});
