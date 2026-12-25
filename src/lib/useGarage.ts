import { useMemo } from 'react';
import { useRiderPrefs } from './useRiderPrefs';

export interface ActiveGarageBike {
  name: string;
  rangeKm: number;
  terrain: string[];
  skill: string;
}

/**
 * Planner-facing hook returning the active rider's selected motorcycle specs,
 * or null when signed out or no garage bike is configured.
 */
export function useGarage(): { activeBike: ActiveGarageBike | null } {
  const { activeBike } = useRiderPrefs();

  return useMemo(
    () => ({
      activeBike: activeBike
        ? {
            name: activeBike.name,
            rangeKm: activeBike.rangeKm,
            terrain: [...activeBike.terrain],
            skill: activeBike.skill,
          }
        : null,
    }),
    [activeBike],
  );
}
