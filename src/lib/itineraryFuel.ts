import { planFuel, type FuelPlan } from './fuelPlan.ts';
import type { CorridorItinerary } from './corridorItinerary.ts';
import type { RouteStop } from './stopsWeather.ts';

function isPriorSelectedVisit(selected: RouteStop, candidate: RouteStop): boolean {
  if (selected.distanceAlongKm !== candidate.distanceAlongKm) {
    return selected.distanceAlongKm < candidate.distanceAlongKm;
  }
  if (selected.offsetFromRouteKm !== candidate.offsetFromRouteKm) {
    return selected.offsetFromRouteKm < candidate.offsetFromRouteKm;
  }
  return selected.id < candidate.id;
}

/**
 * Adapts planFuel for a corridor itinerary with rider-selected visits.
 *
 * - When no visits are selected, delegates directly to planFuel unchanged.
 * - Uses itinerary.totalKm for range calculations so selected detours are accounted for.
 * - For selected fuel visits in visibleStops, sets distanceAlongKm to row.totalKm and
 *   offsetFromRouteKm to 0 because the itinerary already includes their detour offsets.
 * - For other candidate fuel stations in visibleStops, adds twice the offsetFromRouteKm
 *   of all strictly prior selected visits in route order to distanceAlongKm.
 * - Restores the original RouteStop data on resulting legs by id while keeping the
 *   calculated travelKm and marginKm.
 * - Never includes stations absent from visibleStops (e.g. dismissed stations).
 */
export function planItineraryFuel(
  distanceKm: number,
  rangeKm: number | null,
  visibleStops: readonly RouteStop[],
  fuelLoaded: boolean,
  itinerary: CorridorItinerary,
): FuelPlan {
  if (itinerary.rows.length === 0) {
    return planFuel(distanceKm, rangeKm, visibleStops, fuelLoaded);
  }

  const selectedRowById = new Map<string, CorridorItinerary['rows'][number]>();
  for (const row of itinerary.rows) {
    selectedRowById.set(row.stop.id, row);
  }

  const originalById = new Map<string, RouteStop>();
  const transformedStops: RouteStop[] = [];

  for (const stop of visibleStops) {
    if (!stop || stop.layer !== 'fuel') continue;
    if (!originalById.has(stop.id)) {
      originalById.set(stop.id, stop);
    }

    const selectedRow = selectedRowById.get(stop.id);
    if (selectedRow) {
      transformedStops.push({
        ...stop,
        distanceAlongKm: selectedRow.totalKm,
        offsetFromRouteKm: 0,
      });
      continue;
    }

    let priorDetourKm = 0;
    for (const row of itinerary.rows) {
      if (isPriorSelectedVisit(row.stop, stop)) {
        const offsetKm =
          Number.isFinite(row.stop.offsetFromRouteKm) && row.stop.offsetFromRouteKm > 0
            ? row.stop.offsetFromRouteKm
            : 0;
        priorDetourKm += 2 * offsetKm;
      }
    }

    transformedStops.push({
      ...stop,
      distanceAlongKm: stop.distanceAlongKm + priorDetourKm,
    });
  }

  const plan = planFuel(itinerary.totalKm, rangeKm, transformedStops, fuelLoaded);
  if (plan.legs.length === 0) return plan;

  return {
    ...plan,
    legs: plan.legs.map((leg) => ({
      ...leg,
      stop: originalById.get(leg.stop.id) ?? leg.stop,
    })),
  };
}
