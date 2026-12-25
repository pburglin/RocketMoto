/**
 * Pure shared helper for detecting extreme route detours relative to an
 * ordered waypoint chain (RM-003).
 *
 * Accepts a distanceMeters(a, b) callback instead of importing from
 * catalog-corridors.mjs to avoid a module cycle
 * (catalog-corridors -> catalog-validate-candidates -> catalog-detour).
 */

const EXTREME_DETOUR_RATIO_THRESHOLD = 4;
const EXTREME_DETOUR_EXCESS_METERS = 10_000;

function isValidLatLng(point) {
  return (
    point !== null &&
    typeof point === 'object' &&
    Number.isFinite(point.lat) &&
    Number.isFinite(point.lng) &&
    Math.abs(point.lat) <= 90 &&
    Math.abs(point.lng) <= 180
  );
}

/**
 * Evaluates whether a routed distance represents an extreme detour relative to
 * the cumulative straight-line distance along an ordered waypoint chain.
 *
 * Returns safe zero/null values for malformed, missing, or degenerate inputs.
 */
function evaluateExtremeDetour(waypoints, routeDistanceMeters, distanceMeters, options = {}) {
  const empty = {
    straightLineChainMeters: 0,
    ratio: null,
    excessMeters: null,
    isExtremeDetour: false,
    flag: null,
  };

  if (typeof distanceMeters !== 'function') return empty;
  if (!Array.isArray(waypoints) || waypoints.length < 2) return empty;
  if (!waypoints.every(isValidLatLng)) return empty;

  const ratioThreshold =
    Number.isFinite(options.ratioThreshold) && options.ratioThreshold > 0
      ? options.ratioThreshold
      : EXTREME_DETOUR_RATIO_THRESHOLD;
  const excessThresholdMeters =
    Number.isFinite(options.excessThresholdMeters) && options.excessThresholdMeters >= 0
      ? options.excessThresholdMeters
      : EXTREME_DETOUR_EXCESS_METERS;

  let straightLineChainMeters = 0;
  for (let i = 1; i < waypoints.length; i += 1) {
    const seg = distanceMeters(waypoints[i - 1], waypoints[i]);
    if (!Number.isFinite(seg) || seg < 0) return empty;
    straightLineChainMeters += seg;
  }

  if (
    straightLineChainMeters <= 0 ||
    !Number.isFinite(routeDistanceMeters) ||
    routeDistanceMeters <= 0
  ) {
    return { ...empty, straightLineChainMeters: straightLineChainMeters > 0 ? straightLineChainMeters : 0 };
  }

  const excessMeters = routeDistanceMeters - straightLineChainMeters;
  const ratio = routeDistanceMeters / straightLineChainMeters;
  const isExtremeDetour =
    routeDistanceMeters > straightLineChainMeters * ratioThreshold &&
    routeDistanceMeters > straightLineChainMeters + excessThresholdMeters;
  const flag = isExtremeDetour ? `extreme_detour_review:${Math.round(ratio)}x` : null;

  return {
    straightLineChainMeters,
    ratio,
    excessMeters,
    isExtremeDetour,
    flag,
  };
}

export {
  EXTREME_DETOUR_EXCESS_METERS,
  EXTREME_DETOUR_RATIO_THRESHOLD,
  evaluateExtremeDetour,
};
