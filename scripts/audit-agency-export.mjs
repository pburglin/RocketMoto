#!/usr/bin/env node
// Offline only: node scripts/audit-agency-export.mjs --track track.json --agency features.json
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { compareAgencyPath } from './compare-agency-path.mjs';

function requireWgs84(reference) {
  const ids = [reference?.wkid, reference?.latestWkid].filter(id => id !== undefined);
  if (!ids.length || ids.some(id => id !== 4326)) {
    throw new Error('Expected WGS84 spatialReference (WKID 4326)');
  }
}

function validateExport(agency) {
  if (agency?.error || agency?.errors?.length) throw new Error('Esri error response');
  if (agency?.exceededTransferLimit) throw new Error('Incomplete Esri export (exceededTransferLimit)');
  requireWgs84(agency?.spatialReference);
  if (!Array.isArray(agency.features) || !agency.features.length) throw new Error('Missing Esri features');
  const seen = new Set();
  for (const feature of agency.features) {
    if (feature?.geometry?.spatialReference !== undefined) requireWgs84(feature.geometry.spatialReference);
    const { OBJECTID, objectid, FID } = feature?.attributes ?? {};
    const id = objectid ?? OBJECTID ?? FID;
    if (!(Number.isSafeInteger(id) || (typeof id === 'string' && /^\d+$/.test(id))) ||
        (objectid != null && OBJECTID != null && String(objectid) !== String(OBJECTID))) {
      throw new Error('Missing or invalid Esri object ID');
    }
    const key = String(BigInt(id));
    if (seen.has(key)) throw new Error('Duplicate Esri object ID');
    seen.add(key);
  }
  return agency.features;
}

try {
  const { values } = parseArgs({ options: { track: { type: 'string' }, agency: { type: 'string' } } });
  if (!values.track || !values.agency) throw new Error('Require --track and --agency JSON files');
  const read = path => JSON.parse(readFileSync(path, 'utf8'));
  const summary = compareAgencyPath(read(values.track), validateExport(read(values.agency)));
  console.log(JSON.stringify(summary));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
