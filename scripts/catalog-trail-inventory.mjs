// Non-navigable TrailNFS management review. A management record is not a travel order.
import { haversineMeters } from './catalog-corridors.mjs';

const layer = 'https://apps.fs.usda.gov/ArcX/rest/services/EDW/EDW_TrailNFSPublish_01/MapServer/0';
const alabama = {
  '268A': '3278010402', '268B': '3279010402',
  '6K1': '5034.005781', '6K2': '5035.005781', '6K3': '3283010402',
  '6K4': '3284010402', '6K5': '3285010402',
};

function checkReference(ref) {
  if (ref?.wkid !== 4326 || (ref.latestWkid !== undefined && ref.latestWkid !== 4326)) {
    throw Error('Expected WGS84 coordinates');
  }
}

function readLine(feature) {
  const { paths, spatialReference } = feature.geometry ?? {};
  if (spatialReference) checkReference(spatialReference);
  if (!Array.isArray(paths) || paths.length !== 1 || !Array.isArray(paths[0]) || paths[0].length < 2) {
    throw Error('Expected a single continuous trail line');
  }
  return paths[0].map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2 || !pair.every(Number.isFinite) ||
        Math.abs(pair[0]) > 180 || Math.abs(pair[1]) > 90) throw Error('Invalid trail coordinate');
    return { lng: pair[0], lat: pair[1] };
  });
}

function distance(line) {
  return line.slice(1).reduce((sum, point, i) => sum + haversineMeters(line[i], point), 0);
}

export function reviewTrailInventory(data, identities) {
  checkReference(data?.spatialReference);
  if (data.error || data.exceededTransferLimit || data.transform ||
      data.geometryType !== 'esriGeometryPolyline' || !Array.isArray(data.features)) {
    throw Error('Expected complete trail inventory');
  }
  return Object.entries(identities).map(([id, control]) => {
    const matches = data.features.filter(f => f.attributes?.trail_no === id && f.attributes.trail_cn === control);
    if (matches.length !== 1) throw Error('Missing or ambiguous trail ' + id);
    const a = matches[0].attributes;
    const line = readLine(matches[0]);
    const restricted = a.motorcycle_restricted?.trim();
    const managed = a.motorcycle_managed?.trim();
    const review = restricted ? 'restriction' : a.terra_motorized === 'Y' && managed ? 'managed' : 'unconfirmed';
    return {
      id, review, restricted, managed, status: 'needs_review',
      vertices: line.length, lengthM: distance(line), gapM: haversineMeters(line[0], line.at(-1)),
    };
  });
}

// Measure only the existing line between unambiguous junctions. Never add a connector.
export function inspectJunctions(main, branch) {
  const line = readLine(main);
  const spur = readLine(branch);
  // The repeated first vertex of a ring is one junction, not two.
  const closed = line[0].lng === line.at(-1).lng && line[0].lat === line.at(-1).lat;
  const vertices = closed ? line.slice(0, -1) : line;
  const matches = [spur[0], spur.at(-1)].map(p =>
    vertices.flatMap((q, index) => haversineMeters(p, q) <= 1 ? [index] : []));
  if (matches.some(m => m.length !== 1) || matches[0][0] === matches[1][0]) return null;
  const indices = matches.map(m => m[0]);
  const sectionM = distance(line.slice(Math.min(...indices), Math.max(...indices) + 1));
  if (!closed) return { indices, sectionM };

  // Neither arc implies signed traffic flow. Report both, without adding a chord
  // or silently bridging any sub-meter discrepancies at the junctions.
  const branchM = distance(spur);
  const arcsM = [sectionM, distance(line) - sectionM].sort((a, b) => a - b);
  const junctionOffsetsM = indices.map((index, i) => haversineMeters(line[index], i ? spur.at(-1) : spur[0]));
  return { indices, sectionM, junctionOffsetsM, arcsM, branchPlusArcM: arcsM.map(m => branchM + m) };
}

// RoadBasic describes maintenance and geometry, not legal motorcycle access.
// Keep split records separate even when the same road number spans a gap.
export function inspectRoadSegments(data, adminOrg, roadId) {
  checkReference(data?.spatialReference);
  if (!/^\d{6}$/.test(adminOrg) || !roadId || data.error || data.exceededTransferLimit ||
      data.transform || data.geometryType !== 'esriGeometryPolyline' || !Array.isArray(data.features)) {
    throw Error('Expected complete road inventory');
  }
  const segments = data.features.filter(({ attributes: a }) =>
    a?.admin_org === adminOrg && a.id === roadId);
  if (!segments.length) throw Error('Missing road ' + roadId);
  const records = segments.map(feature => {
    const a = feature.attributes;
    if (!a.rte_cn || ![a.bmp, a.emp].every(Number.isFinite) || a.bmp < 0 || a.emp <= a.bmp) {
      throw Error('Invalid road measures');
    }
    const line = readLine(feature);
    const lengthM = distance(line);
    if (!(lengthM > 0)) throw Error('Empty road segment');
    return { line, record: {
      id: roadId, control: a.rte_cn, status: 'needs_review',
      fromMi: a.bmp, toMi: a.emp, lengthM, vertices: line.length,
      surface: a.surface_type, maintenance: a.oper_maint_level,
    } };
  }).sort((a, b) => a.record.fromMi - b.record.fromMi);
  return records.map(({ line, record }, i) => {
    if (!i) return record;
    const prior = records[i - 1];
    if (prior.record.toMi > record.fromMi) throw Error('Overlapping road measures');
    return { ...record, measureGapMi: record.fromMi - prior.record.toMi,
      endpointGapM: haversineMeters(prior.line.at(-1), line[0]) };
  });
}

if (import.meta.main) {
  const road = process.argv.includes('--skyway');
  const url = new URL((road ? layer.replace('EDW_TrailNFSPublish_01', 'EDW_RoadBasic_01') : layer) + '/query');
  url.search = new URLSearchParams({
    where: road ? "admin_org='080106' AND id IN ('600-1','600-2')" :
      "security_id='0801' AND trail_no IN (" + Object.keys(alabama).map(id => "'" + id + "'").join(',') + ')',
    outFields: '*', outSR: '4326', f: 'json', returnGeometry: 'true',
  }).toString();
  const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw Error('TrailNFS HTTP ' + res.status);
  const data = await res.json();
  if (road) {
    console.log(JSON.stringify(['600-1', '600-2'].flatMap(id => inspectRoadSegments(data, '080106', id)), null, 2));
  } else {
    const records = reviewTrailInventory(data, alabama);
    const get = id => data.features.find(f => f.attributes.trail_cn === alabama[id] && f.attributes.trail_no === id);
    console.log(JSON.stringify({ records, flintCreek: inspectJunctions(get('268A'), get('268B')) }, null, 2));
  }
}
