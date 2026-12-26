// RM-004. Read-only summer inventory review. Never export a navigable track.
import { haversineMeters } from './catalog-corridors.mjs';

const layer = 'https://gis.blm.gov/akarcgis/rest/services/transportation/BLM_AK_Ground_Transportation_Linear_Features_GTLF/MapServer/0';
const candidates = {
  quartz: ['201', '201.1'],
  wickersham: ['011', '016', '023', '023.1', '023.2', '027', '029'],
};
const designation = {
  ADM_UNIT_CD: 'AKF02000',
  NEPA_DOC_NUM: 'DOI-BLM-AK-F020-2019-0015-EA',
  PLAN_ROUTE_DSGNTN_AUTH: 'BLM',
  PLAN_OHV_ROUTE_DSGNTN: 'Limited',
  OHV_ROUTE_DSGNTN_LIM: 'Limited by Type of Vehicle and Season',
  PLAN_ACCESS_RSTRCT: 'None',
  PLAN_SEASON_RSTRCT_CODE: 'YES',
  PLAN_MODE_TRNSPRT: 'Motorized',
  EXSTNG_AUTH_CODE: 'YES',
  OHV_USE_SUMMER: 'Use is limited to OHVs weighing 1500 pounds or less Curb Weight and up to 64 inches wide',
};

function trailName(id) {
  if (id === '027') return 'Trail Creek Trail';
  if (id === '029') return "Lee's Cabin Spurs";
  return id.startsWith('2') ? 'Quartz Creek Trail' : 'Wickersham Creek Trail';
}

export function reviewSummerInventory(data, candidate) {
  if (!Object.hasOwn(candidates, candidate)) throw Error('Unknown candidate');
  if (data?.error || data?.exceededTransferLimit || data?.spatialReference?.wkid !== 4326 ||
      data.geometryType !== 'esriGeometryPolyline' || data.transform || !Array.isArray(data.features)) {
    throw Error('Expected complete WGS84 line inventory');
  }
  let previous;
  const segments = candidates[candidate].map(id => {
    const matches = data.features.filter(f => f.attributes?.ROUTE_PLAN_ID === id);
    if (matches.length !== 1) throw Error('Missing or ambiguous plan ID ' + id);
    const [{ attributes: a, geometry }] = matches;
    if (a.ROUTE_PRMRY_NM !== trailName(id)) throw Error('Unexpected trail ' + id);
    const issues = Object.keys(designation).filter(key => a[key] !== designation[key]);
    if (a.PLAN_ALLOW_MODE_TRNSPRT !== 'MTC_ATV_UTV_SHARED') issues.push('PLAN_ALLOW_MODE_TRNSPRT');
    const paths = geometry?.paths;
    if (paths?.length !== 1 || !Array.isArray(paths[0]) || paths[0].length < 2 ||
        (geometry.spatialReference && geometry.spatialReference.wkid !== 4326)) {
      throw Error('Expected single line for ' + id);
    }
    let lengthM = 0, maxStepM = 0, joinM = null;
    for (const [i, pair] of paths[0].entries()) {
      if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite) ||
          pair[0] < -148.3 || pair[0] > -146.2 || pair[1] < 65.1 || pair[1] > 65.65) {
        throw Error('Unexpected White Mountains coordinate ' + id);
      }
      const point = { lng: pair[0], lat: pair[1] };
      if (previous) {
        const step = haversineMeters(previous, point);
        if (i === 0) joinM = step;
        else {
          lengthM += step;
          maxStepM = Math.max(step, maxStepM);
        }
      }
      previous = point;
    }
    if (joinM > 1) issues.push('disconnected');
    if (maxStepM > 250 || lengthM === 0) issues.push('geometry');
    return { id, vertices: paths[0].length, lengthM, joinM, maxStepM, issues };
  });
  return { candidate, status: 'needs_review', segments };
}

if (import.meta.main) {
  const url = new URL(layer + '/query');
  const ids = Object.values(candidates).flat().map(id => "'" + id + "'").join(',');
  url.search = new URLSearchParams({
    where: "ADM_UNIT_CD='AKF02000' AND ROUTE_PLAN_ID IN (" + ids + ')',
    outFields: '*', outSR: '4326', returnGeometry: 'true', f: 'json',
  }).toString();
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw Error('BLM HTTP ' + res.status);
  const data = await res.json();
  console.log(JSON.stringify(Object.keys(candidates).map(k => reviewSummerInventory(data, k)), null, 2));
}
