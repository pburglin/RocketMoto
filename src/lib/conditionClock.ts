export const MAX_CONDITION_TIMEOUT_MS = 2_147_483_647;

export interface ConditionClockEntry {
  expiresAt: string;
  reportedAt?: string;
}

export interface ClockEventTarget {
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

export interface ClockDocumentTarget extends ClockEventTarget {
  visibilityState?: string;
}

export interface StartConditionClockOptions<TTimer = ReturnType<typeof globalThis.setTimeout>> {
  boundaries: readonly number[];
  onTick: (nowMs: number) => void;
  now?: () => number;
  setTimer?: (callback: () => void, delayMs: number) => TTimer;
  clearTimer?: (handle: TTimer) => void;
  windowTarget?: ClockEventTarget | null;
  documentTarget?: ClockDocumentTarget | null;
  maxTimeoutMs?: number;
}

function parseFiniteTimestamp(value: string | undefined): number | null {
  if (typeof value !== 'string' || !value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Extracts sorted, unique, finite millisecond timestamps from condition
 * `expiresAt` and optional `reportedAt` fields.
 */
export function parseConditionBoundaryTimestamps(
  conditions: readonly ConditionClockEntry[] | undefined,
): number[] {
  if (!Array.isArray(conditions) || conditions.length === 0) return [];
  const seen = new Set<number>();
  for (const condition of conditions) {
    if (!condition) continue;
    const expiresMs = parseFiniteTimestamp(condition.expiresAt);
    if (expiresMs !== null) seen.add(expiresMs);
    const reportedMs = parseFiniteTimestamp(condition.reportedAt);
    if (reportedMs !== null) seen.add(reportedMs);
  }
  return Array.from(seen).sort((a, b) => a - b);
}

/**
 * Returns a stable string key representing all valid condition boundary
 * timestamps, allowing hooks to ignore unrelated array reference churn.
 */
export function getConditionBoundariesKey(
  conditions: readonly ConditionClockEntry[] | undefined,
): string {
  return parseConditionBoundaryTimestamps(conditions).join(',');
}

/**
 * Returns the earliest finite boundary timestamp strictly after `nowMs`,
 * or `null` if no future boundary exists.
 */
export function getNextConditionBoundaryMs(
  boundaries: readonly number[],
  nowMs: number,
): number | null {
  let next: number | null = null;
  for (const ts of boundaries) {
    if (!Number.isFinite(ts) || ts <= nowMs) continue;
    if (next === null || ts < next) {
      next = ts;
    }
  }
  return next;
}

/**
 * Computes the next one-shot `setTimeout` delay, capped at `maxTimeoutMs`
 * (defaulting to the 32-bit signed integer limit) to avoid overflow.
 */
export function getNextConditionDelayMs(
  nextBoundaryMs: number | null,
  nowMs: number,
  maxTimeoutMs: number = MAX_CONDITION_TIMEOUT_MS,
): number | null {
  if (nextBoundaryMs === null || !Number.isFinite(nextBoundaryMs)) return null;
  if (nextBoundaryMs <= nowMs) return 0;
  const safeMax = Number.isFinite(maxTimeoutMs) && maxTimeoutMs > 0
    ? Math.floor(maxTimeoutMs)
    : MAX_CONDITION_TIMEOUT_MS;
  return Math.min(nextBoundaryMs - nowMs, safeMax);
}

/**
 * Schedules a single one-shot timer for the next condition boundary and
 * refreshes on tab visibility/focus resume. Returns a cleanup function that
 * clears any pending timer and detaches all listeners.
 */
export function startConditionClock<TTimer = ReturnType<typeof globalThis.setTimeout>>(
  options: StartConditionClockOptions<TTimer>,
): () => void {
  const now = options.now ?? (() => Date.now());
  const runSetTimer =
    options.setTimer ??
    ((cb: () => void, ms: number) => globalThis.setTimeout(cb, ms) as unknown as TTimer);
  const runClearTimer =
    options.clearTimer ??
    ((handle: TTimer) => {
      globalThis.clearTimeout(handle as unknown as ReturnType<typeof globalThis.setTimeout>);
    });
  const maxTimeoutMs =
    typeof options.maxTimeoutMs === 'number' &&
    Number.isFinite(options.maxTimeoutMs) &&
    options.maxTimeoutMs > 0
      ? Math.floor(options.maxTimeoutMs)
      : MAX_CONDITION_TIMEOUT_MS;

  let disposed = false;
  let activeHandle: TTimer | null = null;
  let hasActiveHandle = false;

  const clearActive = () => {
    if (!hasActiveHandle) return;
    const handle = activeHandle as TTimer;
    activeHandle = null;
    hasActiveHandle = false;
    runClearTimer(handle);
  };

  const scheduleForTarget = (targetMs: number, currentNow: number) => {
    if (disposed) return;
    clearActive();
    const delayMs = getNextConditionDelayMs(targetMs, currentNow, maxTimeoutMs);
    if (delayMs === null) return;

    const handle = runSetTimer(() => {
      activeHandle = null;
      hasActiveHandle = false;
      if (disposed) return;
      const tickNow = now();
      if (tickNow < targetMs) {
        // Long delay chunk completed or OS timer woke early; wait for the rest.
        scheduleForTarget(targetMs, tickNow);
        return;
      }
      options.onTick(tickNow);
      scheduleNext(tickNow);
    }, delayMs);

    if (disposed) {
      runClearTimer(handle);
      return;
    }
    activeHandle = handle;
    hasActiveHandle = true;
  };

  const scheduleNext = (currentNow: number) => {
    if (disposed) return;
    clearActive();
    const nextBoundary = getNextConditionBoundaryMs(options.boundaries, currentNow);
    if (nextBoundary === null) return;
    scheduleForTarget(nextBoundary, currentNow);
  };

  const handleResume = () => {
    if (disposed) return;
    const resumeNow = now();
    options.onTick(resumeNow);
    scheduleNext(resumeNow);
  };

  const handleVisibilityChange = () => {
    if (options.documentTarget?.visibilityState === 'hidden') return;
    handleResume();
  };

  scheduleNext(now());

  options.documentTarget?.addEventListener('visibilitychange', handleVisibilityChange);
  options.windowTarget?.addEventListener('focus', handleResume);

  return () => {
    disposed = true;
    clearActive();
    options.documentTarget?.removeEventListener('visibilitychange', handleVisibilityChange);
    options.windowTarget?.removeEventListener('focus', handleResume);
  };
}
