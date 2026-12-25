#!/usr/bin/env node
// Offline, read-only RM-002/003/107 audit for Dutch routes vs. NDW traffic signs and NWB road sections.
// Usage:
//   node scripts/audit-dutch-signs.mjs <draft-json> <row-index> <nwb-features-json> <sign-geojson...>
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePolyline5 } from './catalog-corridors.mjs';
import { projectPointToSegment } from './catalog-reconcile.mjs';

const PROXIMITY_LIMIT_METERS = 60;

function isValidLatLng(lat, lng) {
  return (
    typeof lat === 'number' &&
    typeof lng === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    Math.abs(lat) <= 90 &&
    Math.abs(lng) <= 180
  );
}

function normalizeRoadNumber(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const normalized = String(value)
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    .replace(/^NL-/, '');
  return normalized || null;
}

function isMainlineBstCode(bstCode) {
  return typeof bstCode === 'string' && bstCode.trim().toUpperCase() === 'HR';
}

function roundMeters(value) {
  return Math.round(value * 100) / 100;
}

function roadAttrs(props) {
  return {
    wvk_id: props.wvk_id,
    wegnummer: props.wegnummer ?? null,
    bst_code: props.bst_code ?? null,
    stt_naam: props.stt_naam ?? null,
  };
}

function minDistanceToLines(point, lines) {
  let nearest = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const { distanceMeters } = projectPointToSegment(point, line[i - 1], line[i]);
      if (distanceMeters < nearest) nearest = distanceMeters;
    }
  }
  return nearest;
}

function parseNwbFeatures(nwbFeatures) {
  if (!Array.isArray(nwbFeatures) || nwbFeatures.length === 0) {
    throw new Error('Invalid NWB input: expected a non-empty JSON array of GeoJSON Features');
  }

  const byId = new Map();
  const sections = [];

  for (let i = 0; i < nwbFeatures.length; i += 1) {
    const feature = nwbFeatures[i];
    const props = feature?.properties;
    if (!props || typeof props !== 'object' || Array.isArray(props)) {
      throw new Error(`Invalid NWB feature properties at index ${i}`);
    }
    if (props.wvk_id == null || String(props.wvk_id).trim() === '') {
      throw new Error(`Missing NWB properties.wvk_id at index ${i}`);
    }
    const geometry = feature?.geometry;
    if (geometry?.type !== 'MultiLineString' || !Array.isArray(geometry.coordinates) || geometry.coordinates.length === 0) {
      throw new Error(`Invalid NWB MultiLineString geometry for wvk_id ${props.wvk_id}`);
    }

    const lines = geometry.coordinates.map((lineCoords, lineIdx) => {
      if (!Array.isArray(lineCoords) || lineCoords.length < 2) {
        throw new Error(`Invalid NWB line ${lineIdx} for wvk_id ${props.wvk_id}`);
      }
      return lineCoords.map((coord, coordIdx) => {
        if (!Array.isArray(coord) || coord.length < 2 || !isValidLatLng(coord[1], coord[0])) {
          throw new Error(`Invalid NWB coordinate at wvk_id ${props.wvk_id} line ${lineIdx} index ${coordIdx}`);
        }
        return { lat: coord[1], lng: coord[0] };
      });
    });

    const attrs = roadAttrs(props);
    const section = { id: String(props.wvk_id), attrs, lines };
    byId.set(section.id, section);
    sections.push(section);
  }

  return { byId, sections };
}

function findNearestSection(point, sections) {
  let best = null;
  let bestDistance = Infinity;
  for (const section of sections) {
    const distanceMeters = minDistanceToLines(point, section.lines);
    if (distanceMeters < bestDistance) {
      bestDistance = distanceMeters;
      best = section;
    }
  }
  return best ? { ...best.attrs, distanceMeters: roundMeters(bestDistance) } : null;
}

function parseSignCollections(signCollections) {
  if (!Array.isArray(signCollections) || signCollections.length === 0) {
    throw new Error('Expected at least one NDW sign GeoJSON FeatureCollection');
  }

  const seenIds = new Set();
  const uniqueSigns = [];
  let totalRead = 0;
  let dedupedDuplicates = 0;

  for (let colIdx = 0; colIdx < signCollections.length; colIdx += 1) {
    const collection = signCollections[colIdx];
    if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
      throw new Error(`Invalid sign input at index ${colIdx}: expected GeoJSON FeatureCollection`);
    }

    for (let featIdx = 0; featIdx < collection.features.length; featIdx += 1) {
      totalRead += 1;
      const feature = collection.features[featIdx];
      if (!feature || typeof feature !== 'object' || Array.isArray(feature)) {
        throw new Error(`Invalid sign feature at collection ${colIdx} index ${featIdx}`);
      }
      if (feature.id == null || String(feature.id).trim() === '') {
        throw new Error(`Missing sign feature.id at collection ${colIdx} index ${featIdx}`);
      }

      const id = String(feature.id);
      if (seenIds.has(id)) {
        dedupedDuplicates += 1;
        continue;
      }

      const props = feature.properties;
      if (!props || typeof props !== 'object' || Array.isArray(props)) {
        throw new Error(`Invalid sign properties for feature ${id}`);
      }
      if (typeof props.rvvCode !== 'string' || !props.rvvCode.trim()) {
        throw new Error(`Missing properties.rvvCode for sign ${id}`);
      }
      if (props.bearing != null && (typeof props.bearing !== 'number' || !Number.isFinite(props.bearing))) {
        throw new Error(`Invalid properties.bearing for sign ${id}`);
      }

      const geometry = feature.geometry;
      if (
        geometry?.type !== 'Point' ||
        !Array.isArray(geometry.coordinates) ||
        geometry.coordinates.length < 2 ||
        !isValidLatLng(geometry.coordinates[1], geometry.coordinates[0])
      ) {
        throw new Error(`Invalid Point geometry for sign ${id}`);
      }

      seenIds.add(id);
      const rawRoadSectionId = props.roadSectionId;
      const roadSectionId =
        rawRoadSectionId != null && String(rawRoadSectionId).trim() !== ''
          ? rawRoadSectionId
          : null;

      uniqueSigns.push({
        id,
        rvvCode: props.rvvCode.trim().toUpperCase(),
        bearing: props.bearing ?? null,
        roadSectionId,
        coords: { lat: geometry.coordinates[1], lng: geometry.coordinates[0] },
      });
    }
  }

  return { totalRead, dedupedDuplicates, uniqueSigns };
}

/**
 * Offline, read-only review of NDW C/G traffic signs against a decoded draft polyline and NWB sections.
 * Produces review metrics only and never issues an access verdict.
 */
export function auditDutchSigns(draft, nwbFeatures, signCollections) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) {
    throw new Error('Invalid draft row: expected a JSON object');
  }
  const encodedPolyline = draft?.roadCache?.polyline;
  if (typeof encodedPolyline !== 'string' || encodedPolyline.length === 0) {
    throw new Error('Missing or empty draft.roadCache.polyline');
  }
  const track = decodePolyline5(encodedPolyline);
  if (track.length < 2) {
    throw new Error('Invalid draft.roadCache.polyline: failed to decode at least 2 points');
  }

  const normalizedRoadNumber = normalizeRoadNumber(draft.highway);
  const nwb = parseNwbFeatures(nwbFeatures);
  const { totalRead, dedupedDuplicates, uniqueSigns } = parseSignCollections(signCollections);

  const reported = [];
  for (const sign of uniqueSigns) {
    const isC = sign.rvvCode.startsWith('C');
    const isG = sign.rvvCode.startsWith('G');
    if (!isC && !isG) continue;

    const distanceMeters = minDistanceToLines(sign.coords, [track]);
    const withinProximity = distanceMeters <= PROXIMITY_LIMIT_METERS;

    const mappedSection = sign.roadSectionId != null ? nwb.byId.get(String(sign.roadSectionId)) ?? null : null;
    const roadNum = mappedSection ? normalizeRoadNumber(mappedSection.attrs.wegnummer) : null;
    const matchedMainline =
      isC &&
      Boolean(mappedSection) &&
      Boolean(normalizedRoadNumber) &&
      roadNum === normalizedRoadNumber &&
      isMainlineBstCode(mappedSection.attrs.bst_code);

    if (!withinProximity && !matchedMainline) continue;

    const reason =
      withinProximity && matchedMainline
        ? 'within_60m_and_matching_mainline'
        : withinProximity
          ? 'within_60m'
          : 'matching_mainline';

    reported.push({
      id: sign.id,
      rvvCode: sign.rvvCode,
      bearing: sign.bearing,
      coords: sign.coords,
      distanceMeters: roundMeters(distanceMeters),
      withinProximity,
      matchedMainline,
      reason,
      roadSectionId: sign.roadSectionId,
      road: mappedSection ? mappedSection.attrs : null,
      nearestRoad: mappedSection ? null : findNearestSection(sign.coords, nwb.sections),
    });
  }

  reported.sort((a, b) => a.distanceMeters - b.distanceMeters || a.id.localeCompare(b.id));

  return {
    title: typeof draft.title === 'string' ? draft.title : null,
    highway: typeof draft.highway === 'string' ? draft.highway : null,
    normalizedRoadNumber,
    trackPoints: track.length,
    proximityLimitMeters: PROXIMITY_LIMIT_METERS,
    nwbFeatureCount: nwb.sections.length,
    totalSignFeaturesRead: totalRead,
    dedupedDuplicates,
    uniqueSignCount: uniqueSigns.length,
    reportedCount: reported.length,
    requiresManualReview: true,
    signs: reported,
  };
}

function readJsonFile(filePath, label) {
  let raw;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch (error) {
    throw new Error(`Failed to read ${label} file "${filePath}": ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid JSON in ${label} file "${filePath}": ${error instanceof Error ? error.message : String(error)}`);
  }
}

function isDirectExecution(metaUrl) {
  if (typeof process.argv[1] !== 'string' || !process.argv[1]) return false;
  try {
    return realpathSync(resolve(process.argv[1])) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return resolve(process.argv[1]) === fileURLToPath(metaUrl);
  }
}

if (isDirectExecution(import.meta.url)) {
  try {
    const argv = process.argv.slice(2);
    if (argv.length < 4) {
      throw new Error(
        'Usage: node scripts/audit-dutch-signs.mjs <draft-json> <row-index> <nwb-features-json> <sign-geojson...>',
      );
    }

    const [draftPath, rowIndexArg, nwbPath, ...signPaths] = argv;
    if (!/^\d+$/.test(rowIndexArg)) {
      throw new Error(`Invalid row-index "${rowIndexArg}": expected a non-negative integer`);
    }
    const rowIndex = Number.parseInt(rowIndexArg, 10);

    const drafts = readJsonFile(draftPath, 'draft');
    if (!Array.isArray(drafts)) {
      throw new Error(`Invalid draft file "${draftPath}": expected a JSON array of draft rows`);
    }
    if (rowIndex < 0 || rowIndex >= drafts.length) {
      throw new Error(`row-index ${rowIndex} out of bounds for draft array of length ${drafts.length}`);
    }

    const nwbFeatures = readJsonFile(nwbPath, 'NWB');
    const signCollections = signPaths.map((p) => readJsonFile(p, 'sign GeoJSON'));

    const report = auditDutchSigns(drafts[rowIndex], nwbFeatures, signCollections);
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
