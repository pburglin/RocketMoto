import { formatDistance } from './geo.ts';
import { isValidLatLng } from './routeConfidence.ts';
import { USABLE_FUEL_RANGE_FACTOR, type RouteStop, type StopLayer } from './stopsWeather.ts';
import type { DistanceUnit, LatLng } from '../types.ts';

export type FuelPlanStatus = 'no_range' | 'direct' | 'need_data' | 'refuel' | 'unreachable';

export interface FuelPlanLeg {
  stop: RouteStop;
  travelKm: number;
  marginKm: number;
}

export interface FuelPlan {
  status: FuelPlanStatus;
  usableKm: number;
  arrivalMarginKm: number | null;
  legs: FuelPlanLeg[];
  lastReachableKm: number;
  nextGapKm: number | null;
}

const FUEL_LAYER: StopLayer = 'fuel';

function isValidFuelStop(stop: RouteStop | null | undefined, routeDistanceKm: number): stop is RouteStop {
  if (!stop || typeof stop !== 'object') return false;
  if (stop.layer !== FUEL_LAYER) return false;
  const coords: LatLng = { lat: stop.lat, lng: stop.lng };
  if (!isValidLatLng(coords)) return false;
  if (typeof stop.name !== 'string' || !stop.name.trim()) return false;
  if (!Number.isFinite(stop.distanceAlongKm) || stop.distanceAlongKm <= 0 || stop.distanceAlongKm >= routeDistanceKm) {
    return false;
  }
  if (!Number.isFinite(stop.offsetFromRouteKm) || stop.offsetFromRouteKm < 0) {
    return false;
  }
  return true;
}

/**
 * Deduplicate stations sitting at the exact same distanceAlongKm by keeping
 * the smallest offsetFromRouteKm (strictly dominates larger offsets at the same
 * route position). Preserves order sorted by ascending distanceAlongKm.
 */
function prepareFuelCandidates(
  stops: readonly RouteStop[],
  routeDistanceKm: number,
  usableKm: number,
): RouteStop[] {
  if (!Array.isArray(stops) || stops.length === 0) return [];

  const valid: RouteStop[] = [];
  for (let i = 0; i < stops.length; i += 1) {
    const s = stops[i];
    if (!isValidFuelStop(s, routeDistanceKm)) continue;
    // A station whose one-way offset alone exceeds usable range cannot be entered or exited.
    if (s.offsetFromRouteKm > usableKm) continue;
    valid.push(s);
  }

  valid.sort((a, b) => a.distanceAlongKm - b.distanceAlongKm || a.offsetFromRouteKm - b.offsetFromRouteKm);

  const deduped: RouteStop[] = [];
  for (let i = 0; i < valid.length; i += 1) {
    const curr = valid[i];
    const prev = deduped.length > 0 ? deduped[deduped.length - 1] : null;
    if (prev && prev.distanceAlongKm === curr.distanceAlongKm) {
      // Sorted by ascending offsetFromRouteKm, so prev already has the minimal offset.
      continue;
    }
    deduped.push(curr);
  }

  return deduped;
}

/**
 * Formats a canonical kilometer value for UI display in the rider's selected unit.
 */
export function formatFuelPlanDistance(km: number, unit: DistanceUnit, decimals = 1): string {
  return formatDistance(km, unit, decimals);
}

/**
 * Computes a minimum-refuel, then minimum-detour fuel plan starting full with a
 * 20% safety reserve (80% usable range). All calculations use unrounded km.
 */
export function planFuel(
  distanceKm: number,
  rangeKm: number | null,
  stops: readonly RouteStop[],
  loaded: boolean,
): FuelPlan {
  if (typeof rangeKm !== 'number' || !Number.isFinite(rangeKm) || rangeKm <= 0) {
    return {
      status: 'no_range',
      usableKm: 0,
      arrivalMarginKm: null,
      legs: [],
      lastReachableKm: 0,
      nextGapKm: null,
    };
  }

  if (typeof distanceKm !== 'number' || !Number.isFinite(distanceKm) || distanceKm <= 0) {
    return {
      status: 'no_range',
      usableKm: 0,
      arrivalMarginKm: null,
      legs: [],
      lastReachableKm: 0,
      nextGapKm: null,
    };
  }

  const usableKm = rangeKm * USABLE_FUEL_RANGE_FACTOR;

  // Direct route fits within usable range even if fuel stops have not been loaded.
  if (distanceKm <= usableKm) {
    return {
      status: 'direct',
      usableKm,
      arrivalMarginKm: usableKm - distanceKm,
      legs: [],
      lastReachableKm: distanceKm,
      nextGapKm: null,
    };
  }

  if (!loaded) {
    return {
      status: 'need_data',
      usableKm,
      arrivalMarginKm: null,
      legs: [],
      lastReachableKm: usableKm,
      nextGapKm: distanceKm - usableKm,
    };
  }

  const candidates = prepareFuelCandidates(stops, distanceKm, usableKm);
  const n = candidates.length;
  const finishIdx = n + 1;
  const nodeCount = n + 2;

  const dist = new Float64Array(nodeCount);
  const offset = new Float64Array(nodeCount);
  dist[0] = 0;
  offset[0] = 0;
  for (let i = 0; i < n; i += 1) {
    dist[i + 1] = candidates[i].distanceAlongKm;
    offset[i + 1] = candidates[i].offsetFromRouteKm;
  }
  dist[finishIdx] = distanceKm;
  offset[finishIdx] = 0;

  const bestStops = new Float64Array(nodeCount);
  const bestDetour = new Float64Array(nodeCount);
  const prevNode = new Int32Array(nodeCount);
  const prevTravel = new Float64Array(nodeCount);

  bestStops.fill(Infinity);
  bestDetour.fill(Infinity);
  prevNode.fill(-1);

  bestStops[0] = 0;
  bestDetour[0] = 0;
  prevTravel[0] = 0;

  for (let j = 1; j <= finishIdx; j += 1) {
    const dj = dist[j];
    const oj = offset[j];
    const isStation = j < finishIdx;
    const addStop = isStation ? 1 : 0;
    const addDetour = isStation ? 2 * oj : 0;

    let minS = Infinity;
    let minD = Infinity;
    let bestI = -1;
    let bestT = 0;

    for (let i = j - 1; i >= 0; i -= 1) {
      const along = dj - dist[i];
      // Sorted by distanceAlongKm; all offsets are >= 0, so no earlier node can reach j.
      if (along > usableKm) break;

      const prevS = bestStops[i];
      if (prevS === Infinity) continue;

      const candS = prevS + addStop;
      if (candS > minS) continue;

      const travel = along + offset[i] + oj;
      if (travel > usableKm) continue;

      const candD = bestDetour[i] + addDetour;
      if (candS < minS || candD < minD) {
        minS = candS;
        minD = candD;
        bestI = i;
        bestT = travel;
      }
    }

    if (bestI >= 0) {
      bestStops[j] = minS;
      bestDetour[j] = minD;
      prevNode[j] = bestI;
      prevTravel[j] = bestT;
    }
  }

  const buildLegsToNode = (endIdx: number): FuelPlanLeg[] => {
    const reversed: FuelPlanLeg[] = [];
    let curr = endIdx;
    while (curr > 0) {
      const travelKm = prevTravel[curr];
      reversed.push({
        stop: candidates[curr - 1],
        travelKm,
        marginKm: usableKm - travelKm,
      });
      curr = prevNode[curr];
    }
    reversed.reverse();
    return reversed;
  };

  if (bestStops[finishIdx] < Infinity) {
    const lastStationIdx = prevNode[finishIdx];
    const finalTravelKm = prevTravel[finishIdx];
    return {
      status: 'refuel',
      usableKm,
      arrivalMarginKm: usableKm - finalTravelKm,
      legs: buildLegsToNode(lastStationIdx),
      lastReachableKm: distanceKm,
      nextGapKm: null,
    };
  }

  // Unreachable: find reachable node with the furthest on-route point before reserve.
  let bestEnd = 0;
  let bestReach = dist[0] - offset[0] + usableKm;

  for (let i = 1; i <= n; i += 1) {
    if (bestStops[i] === Infinity) continue;
    const reach = dist[i] - offset[i] + usableKm;
    const isBetter =
      reach > bestReach ||
      (reach === bestReach && bestStops[i] < bestStops[bestEnd]) ||
      (reach === bestReach && bestStops[i] === bestStops[bestEnd] && bestDetour[i] < bestDetour[bestEnd]);
    if (isBetter) {
      bestEnd = i;
      bestReach = reach;
    }
  }

  const lastReachableKm = Math.min(distanceKm, Math.max(0, bestReach));

  let minExtraKm = Infinity;
  for (let j = bestEnd + 1; j <= finishIdx; j += 1) {
    const travel = (dist[j] - dist[bestEnd]) + offset[bestEnd] + offset[j];
    const extraKm = travel - usableKm;
    if (extraKm > 0 && extraKm < minExtraKm) {
      minExtraKm = extraKm;
    }
  }

  return {
    status: 'unreachable',
    usableKm,
    arrivalMarginKm: null,
    legs: buildLegsToNode(bestEnd),
    lastReachableKm,
    nextGapKm: Number.isFinite(minExtraKm) ? minExtraKm : Math.max(0, distanceKm - lastReachableKm),
  };
}
