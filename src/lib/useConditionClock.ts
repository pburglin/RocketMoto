import { useEffect, useMemo, useState } from 'react';
import {
  getConditionBoundariesKey,
  startConditionClock,
  type ConditionClockEntry,
} from './conditionClock';

/**
 * Returns `nowMs` updated at the exact next condition expiry (`expiresAt`) or
 * report (`reportedAt`) boundary, and whenever the tab regains visibility or
 * window focus. Uses one-shot timers only (no polling interval), chunks long
 * delays safely, and cleans up timers and listeners on unmount.
 */
export function useConditionClock(
  conditions: readonly ConditionClockEntry[] | undefined,
): number {
  const boundariesKey = getConditionBoundariesKey(conditions);
  const boundaries = useMemo(
    () => (boundariesKey ? boundariesKey.split(',').map(Number) : []),
    [boundariesKey],
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const sync = (nextNow: number) => {
      setNowMs((prev) => (prev === nextNow ? prev : nextNow));
    };
    sync(Date.now());

    return startConditionClock({
      boundaries,
      onTick: sync,
      windowTarget: typeof window !== 'undefined' ? window : null,
      documentTarget: typeof document !== 'undefined' ? document : null,
    });
  }, [boundaries]);

  return nowMs;
}
