export const HOME_REFRESH_COOLDOWN_MS = 1000;

export type HomeRefreshTimerHandle = ReturnType<typeof setTimeout> | number;

export interface QueueFreshnessSnapshot {
  revision: number;
  updatedAt: string | null;
}

/**
 * Accepts a queue snapshot only if it is strictly newer than the current one
 * (higher revision, or same revision with a strictly newer valid timestamp).
 */
export function shouldAcceptQueueSnapshot(
  current: QueueFreshnessSnapshot,
  incoming: QueueFreshnessSnapshot,
): boolean {
  if (incoming.revision < current.revision) return false;
  if (incoming.revision === current.revision) {
    if (incoming.updatedAt === current.updatedAt) return false;
    const incomingMs = incoming.updatedAt ? Date.parse(incoming.updatedAt) : NaN;
    const currentMs = current.updatedAt ? Date.parse(current.updatedAt) : NaN;
    if (
      !Number.isFinite(incomingMs) ||
      (Number.isFinite(currentMs) && incomingMs <= currentMs)
    ) {
      return false;
    }
  }
  return true;
}

export interface HomeRefreshCoalescerOptions {
  cooldownMs?: number;
  run: () => void | Promise<unknown>;
  canRun?: () => boolean;
  now?: () => number;
  setTimeout?: (callback: () => void, ms: number) => HomeRefreshTimerHandle;
  clearTimeout?: (handle: HomeRefreshTimerHandle) => void;
}

export interface HomeRefreshCoalescer {
  /** Request a refresh. Coalesces bursts and schedules a trailing run if in-flight or inside cooldown. */
  trigger: () => void;
  /** Record that a refresh just completed/started so subsequent bursts respect the cooldown. */
  markRefreshed: (at?: number) => void;
  /** Cancel any scheduled trailing refresh without permanently disabling future triggers. */
  cancelPending: () => void;
  /** Cancel any pending trailing refresh and ignore all future triggers and in-flight continuations. */
  dispose: () => void;
  readonly hasPending: boolean;
  readonly isInFlight: boolean;
}

/**
 * Creates a trailing coalescer for silent Home refreshes.
 *
 * - Bursts of focus/visibility/pageshow events collapse into a single run.
 * - Events arriving during cooldown or while a refresh is in flight are NEVER
 *   dropped: one trailing run is scheduled after cooldown elapses.
 * - `dispose()` cancels pending timers and prevents in-flight completions from
 *   scheduling follow-up runs after unmount, route change, or user change.
 */
export function createHomeRefreshCoalescer(
  options: HomeRefreshCoalescerOptions,
): HomeRefreshCoalescer {
  const cooldownMs = Math.max(0, options.cooldownMs ?? HOME_REFRESH_COOLDOWN_MS);
  const nowFn = options.now ?? (() => Date.now());
  const setTimer =
    options.setTimeout ??
    ((cb: () => void, ms: number) => globalThis.setTimeout(cb, ms));
  const clearTimer =
    options.clearTimeout ??
    ((handle: HomeRefreshTimerHandle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>));

  let disposed = false;
  let inFlight = false;
  let pending = false;
  let timer: HomeRefreshTimerHandle | null = null;
  let lastRefreshAt: number | null = null;

  const clearScheduledTimer = () => {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
  };

  const remainingCooldownMs = (): number => {
    if (lastRefreshAt === null) return 0;
    const elapsed = nowFn() - lastRefreshAt;
    return elapsed >= cooldownMs ? 0 : Math.max(0, cooldownMs - elapsed);
  };

  const scheduleTrailing = () => {
    if (disposed) return;
    pending = true;
    if (inFlight || timer !== null) return;
    const waitMs = remainingCooldownMs();
    timer = setTimer(() => {
      timer = null;
      flush();
    }, waitMs);
  };

  const finishRun = () => {
    inFlight = false;
    if (!disposed && pending) {
      scheduleTrailing();
    }
  };

  const flush = () => {
    if (disposed) return;
    if (inFlight) {
      pending = true;
      return;
    }
    if (options.canRun && !options.canRun()) {
      pending = false;
      clearScheduledTimer();
      return;
    }
    const waitMs = remainingCooldownMs();
    if (waitMs > 0) {
      scheduleTrailing();
      return;
    }

    pending = false;
    clearScheduledTimer();
    inFlight = true;
    lastRefreshAt = nowFn();

    try {
      const result = options.run();
      if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
        Promise.resolve(result).then(finishRun, finishRun);
        return;
      }
      finishRun();
    } catch {
      finishRun();
    }
  };

  return {
    trigger() {
      if (disposed) return;
      if (options.canRun && !options.canRun()) {
        return;
      }
      if (inFlight) {
        pending = true;
        return;
      }
      if (remainingCooldownMs() > 0) {
        scheduleTrailing();
        return;
      }
      flush();
    },
    markRefreshed(at?: number) {
      if (disposed) return;
      lastRefreshAt = at ?? nowFn();
    },
    cancelPending() {
      pending = false;
      clearScheduledTimer();
    },
    dispose() {
      disposed = true;
      pending = false;
      clearScheduledTimer();
    },
    get hasPending() {
      return pending;
    },
    get isInFlight() {
      return inFlight;
    },
  };
}

export interface HomeRefreshEventTarget {
  addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
  removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => void;
}

export interface HomeRefreshDocumentTarget extends HomeRefreshEventTarget {
  visibilityState: string;
}

/**
 * Attaches focus, visibilitychange, and bfcache pageshow listeners for silent
 * Home refreshes. Ignores hidden tabs and non-persisted pageshow events.
 */
export function attachHomeRefreshListeners(
  onRefresh: () => void,
  targets?: {
    windowTarget?: HomeRefreshEventTarget;
    documentTarget?: HomeRefreshDocumentTarget;
  },
): () => void {
  const win = targets?.windowTarget ?? window;
  const doc = targets?.documentTarget ?? document;

  const triggerIfVisible = () => {
    if (doc.visibilityState !== 'visible') return;
    onRefresh();
  };

  const onFocus: EventListener = () => {
    triggerIfVisible();
  };
  const onVisibilityChange: EventListener = () => {
    triggerIfVisible();
  };
  const onPageShow: EventListener = (event) => {
    if (!(event as PageTransitionEvent).persisted) return;
    triggerIfVisible();
  };

  win.addEventListener('focus', onFocus);
  doc.addEventListener('visibilitychange', onVisibilityChange);
  win.addEventListener('pageshow', onPageShow);

  return () => {
    win.removeEventListener('focus', onFocus);
    doc.removeEventListener('visibilitychange', onVisibilityChange);
    win.removeEventListener('pageshow', onPageShow);
  };
}
