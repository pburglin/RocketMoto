#!/usr/bin/env node
// Offline, read-only RM-003 checker for Nevada DOT ALRS alignment.
// Usage:
//   node scripts/check-nevada-alignment.mjs --input payload.json
//   node scripts/check-nevada-alignment.mjs payload.json
//   cat payload.json | node scripts/check-nevada-alignment.mjs
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareAgencyPath } from './compare-agency-path.mjs';
import { haversineMeters } from './catalog-corridors.mjs';
import { projectPointToSegment } from './catalog-reconcile.mjs';

function isValidLatLng(point) {
  return (
    point !== null &&
    typeof point === 'object' &&
    typeof point.lat === 'number' &&
    typeof point.lng === 'number' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

function lineLengthMeters(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    total += haversineMeters(points[i - 1], points[i]);
  }
  return total;
}

function validateTrack(points, label) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new Error(`Invalid ${label}: expected at least 2 points`);
  }
  for (let i = 0; i < points.length; i += 1) {
    if (!isValidLatLng(points[i])) {
      throw new Error(`Invalid ${label} coordinate at ${i}`);
    }
  }
  const length = lineLengthMeters(points);
  if (!(length > 0)) {
    throw new Error(`Invalid ${label}: length must be greater than zero`);
  }
  return length;
}

function validateStops(stops, label) {
  if (!Array.isArray(stops) || stops.length === 0) {
    throw new Error(`Invalid ${label}: expected at least 1 stop`);
  }
  for (let i = 0; i < stops.length; i += 1) {
    if (!isValidLatLng(stops[i])) {
      throw new Error(`Invalid ${label} coordinate at ${i}`);
    }
  }
}

function validateAndExtractFeatureLines(features) {
  if (!Array.isArray(features) || features.length === 0) {
    throw new Error('Missing or empty Esri NDOT features');
  }
  const validated = [];
  for (let idx = 0; idx < features.length; idx += 1) {
    const feature = features[idx];
    const attributes = feature?.attributes;
    if (!attributes || typeof attributes !== 'object') {
      throw new Error(`Invalid Esri feature attributes at index ${idx}`);
    }
    const objectid = attributes.objectid ?? attributes.OBJECTID ?? attributes.FID;
    if (objectid == null) {
      throw new Error(`Missing Esri object ID at index ${idx}`);
    }
    const paths = feature?.geometry?.paths;
    if (!Array.isArray(paths) || paths.length === 0) {
      throw new Error(`Missing or empty Esri geometry paths for feature ${objectid}`);
    }
    const lines = paths.map((path, pathIdx) => {
      if (!Array.isArray(path) || path.length < 2) {
        throw new Error(`Invalid Esri path ${pathIdx} for feature ${objectid}`);
      }
      const line = path.map((coord, coordIdx) => {
        if (
          !Array.isArray(coord) ||
          coord.length < 2 ||
          typeof coord[0] !== 'number' ||
          typeof coord[1] !== 'number'
        ) {
          throw new Error(`Invalid Esri coordinate at feature ${objectid} path ${pathIdx} index ${coordIdx}`);
        }
        const pt = { lng: coord[0], lat: coord[1] };
        if (!isValidLatLng(pt)) {
          throw new Error(`Out-of-range Esri coordinate at feature ${objectid} path ${pathIdx} index ${coordIdx}`);
        }
        return pt;
      });
      if (!(lineLengthMeters(line) > 0)) {
        throw new Error(`Zero-length Esri path ${pathIdx} for feature ${objectid}`);
      }
      return line;
    });
    validated.push({ feature, lines });
  }
  return validated;
}

function collectRouteIds(features) {
  const seen = new Set();
  for (const feature of features) {
    const raw = feature?.attributes?.RouteID;
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed) seen.add(trimmed);
    } else if (typeof raw === 'number' && Number.isFinite(raw)) {
      seen.add(String(raw));
    }
  }
  return Array.from(seen).sort();
}

function measurePointToLinesMeters(point, lines) {
  let nearest = Infinity;
  for (const line of lines) {
    for (let i = 1; i < line.length; i += 1) {
      const { distanceMeters } = projectPointToSegment(point, line[i - 1], line[i]);
      if (distanceMeters < nearest) nearest = distanceMeters;
    }
  }
  return nearest;
}

function measureStopOffsets(stops, track, agencyLines) {
  return stops.map((stop, index) => ({
    index,
    point: { lat: stop.lat, lng: stop.lng },
    trackOffsetMeters: measurePointToLinesMeters(stop, [track]),
    agencyOffsetMeters: measurePointToLinesMeters(stop, agencyLines),
  }));
}

/**
 * Offline, read-only alignment check against Esri NDOT ALRS features.
 * Never approves or modifies routes; outputs metrics for manual review only.
 */
export function checkNevadaAlignment(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Expected JSON object with features and rides');
  }

  const spacingMeters = input.spacingMeters ?? 100;
  if (typeof spacingMeters !== 'number' || !Number.isFinite(spacingMeters) || spacingMeters <= 0) {
    throw new Error('Invalid spacingMeters');
  }

  const validatedFeatures = validateAndExtractFeatureLines(input.features);

  if (!Array.isArray(input.rides) || input.rides.length === 0) {
    throw new Error('Missing or empty rides array');
  }

  return input.rides.map((ride, rideIndex) => {
    if (!ride || typeof ride !== 'object' || Array.isArray(ride)) {
      throw new Error(`Invalid ride at index ${rideIndex}`);
    }
    if (typeof ride.title !== 'string' || !ride.title.trim()) {
      throw new Error(`Missing or empty ride title at index ${rideIndex}`);
    }
    if (typeof ride.highway !== 'string' || !ride.highway.trim()) {
      throw new Error(`Missing or empty ride highway for "${ride.title}"`);
    }

    const savedLengthMeters = validateTrack(ride.track, `track for "${ride.title}"`);
    validateStops(ride.stops, `stops for "${ride.title}"`);

    const hasCandidateTrack = ride.candidateTrack !== undefined;
    const hasCandidateStops = ride.candidateStops !== undefined;
    const candidateLengthMeters = hasCandidateTrack
      ? validateTrack(ride.candidateTrack, `candidateTrack for "${ride.title}"`)
      : null;
    if (hasCandidateStops) {
      validateStops(ride.candidateStops, `candidateStops for "${ride.title}"`);
    }

    // Exact RouteNameFull filter — no fuzzy or case-insensitive matching.
    const matched = validatedFeatures.filter(
      ({ feature }) => feature.attributes.RouteNameFull === ride.highway,
    );
    if (matched.length === 0) {
      throw new Error(`No NDOT features match RouteNameFull "${ride.highway}" for "${ride.title}"`);
    }

    const matchedFeatures = matched.map(({ feature }) => feature);
    const agencyLines = matched.flatMap(({ lines }) => lines);
    const routeIds = collectRouteIds(matchedFeatures);

    const savedCoverage = compareAgencyPath(ride.track, matchedFeatures, { spacingMeters });
    const savedStopOffsets = measureStopOffsets(ride.stops, ride.track, agencyLines);

    let candidate = null;
    if (hasCandidateTrack || hasCandidateStops) {
      const candidateCoverage = hasCandidateTrack
        ? compareAgencyPath(ride.candidateTrack, matchedFeatures, { spacingMeters })
        : null;
      const stopTrack = hasCandidateTrack ? ride.candidateTrack : ride.track;
      const candidateStopOffsets = hasCandidateStops
        ? measureStopOffsets(ride.candidateStops, stopTrack, agencyLines)
        : null;
      const endpointMovement = hasCandidateTrack
        ? {
            startMeters: haversineMeters(ride.track[0], ride.candidateTrack[0]),
            endMeters: haversineMeters(ride.track.at(-1), ride.candidateTrack.at(-1)),
          }
        : null;
      const lengthDeltaMeters =
        candidateLengthMeters !== null ? candidateLengthMeters - savedLengthMeters : null;

      candidate = {
        lengthMeters: candidateLengthMeters,
        lengthKm: candidateLengthMeters !== null ? candidateLengthMeters / 1000 : null,
        lengthDeltaMeters,
        lengthDeltaKm: lengthDeltaMeters !== null ? lengthDeltaMeters / 1000 : null,
        endpointMovement,
        coverage: candidateCoverage,
        stopOffsets: candidateStopOffsets,
      };
    }

    return {
      title: ride.title,
      highway: ride.highway,
      routeIds,
      matchedFeatureCount: matchedFeatures.length,
      autoApproved: false,
      requiresManualReview: true,
      saved: {
        lengthMeters: savedLengthMeters,
        lengthKm: savedLengthMeters / 1000,
        coverage: savedCoverage,
        stopOffsets: savedStopOffsets,
      },
      candidate,
    };
  });
}

function readInputPathFromArgs(argv) {
  let inputPath = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--input') {
      const next = argv[i + 1];
      if (!next) throw new Error('Flag --input requires a file path or "-"');
      inputPath = next;
      i += 1;
    } else if (arg === '-' || !arg.startsWith('-')) {
      if (inputPath !== null) throw new Error(`Unexpected argument: ${arg}`);
      inputPath = arg;
    } else {
      throw new Error(`Unsupported argument: ${arg}`);
    }
  }
  return inputPath;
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
    const inputPath = readInputPathFromArgs(process.argv.slice(2));
    const raw =
      !inputPath || inputPath === '-'
        ? readFileSync(0, 'utf8')
        : readFileSync(inputPath, 'utf8');
    const reports = checkNevadaAlignment(JSON.parse(raw));
    process.stdout.write(`${JSON.stringify(reports, null, 2)}\n`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
