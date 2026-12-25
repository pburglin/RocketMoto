import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CONDITION_TIMEOUT_MS,
  getConditionBoundariesKey,
  getNextConditionBoundaryMs,
  getNextConditionDelayMs,
  parseConditionBoundaryTimestamps,
  startConditionClock,
  type ClockDocumentTarget,
  type ClockEventTarget,
} from '../src/lib/conditionClock.ts';

interface ScheduledTimer {
  id: number;
  callback: () => void;
  delayMs: number;
  cleared: boolean;
}

class FakeClock {
  nowMs: number;
  private nextId = 1;
  timers: ScheduledTimer[] = [];

  constructor(initialNowMs: number) {
    this.nowMs = initialNowMs;
  }

  now = (): number => this.nowMs;

  setTimer = (callback: () => void, delayMs: number): number => {
    const id = this.nextId++;
    this.timers.push({ id, callback, delayMs, cleared: false });
    return id;
  };

  clearTimer = (id: number): void => {
    const timer = this.timers.find((t) => t.id === id);
    if (timer) timer.cleared = true;
  };

  activeTimers(): ScheduledTimer[] {
    return this.timers.filter((t) => !t.cleared);
  }

  fireNext(): ScheduledTimer {
    const active = this.activeTimers();
    assert.ok(active.length > 0, 'Expected an active scheduled timer');
    const timer = active[0];
    timer.cleared = true;
    this.nowMs += timer.delayMs;
    timer.callback();
    return timer;
  }
}

class FakeEventTarget implements ClockEventTarget {
  private listeners = new Map<string, Set<() => void>>();

  addEventListener(type: string, listener: () => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: () => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatch(type: string): void {
    const set = this.listeners.get(type);
    if (!set) return;
    for (const listener of Array.from(set)) {
      listener();
    }
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

class FakeDocumentTarget extends FakeEventTarget implements ClockDocumentTarget {
  visibilityState: string;

  constructor(initialVisibility = 'visible') {
    super();
    this.visibilityState = initialVisibility;
  }
}

test('parseConditionBoundaryTimestamps extracts sorted unique finite expiresAt and reportedAt values', () => {
  assert.deepEqual(parseConditionBoundaryTimestamps(undefined), []);
  assert.deepEqual(parseConditionBoundaryTimestamps([]), []);

  const parsed = parseConditionBoundaryTimestamps([
    { expiresAt: '2026-12-25T12:00:00Z', reportedAt: '2026-12-25T10:00:00Z' },
    { expiresAt: '2026-12-25T10:00:00Z', reportedAt: 'not-a-date' },
    { expiresAt: '' },
    { expiresAt: '2026-12-25T11:30:00Z' },
  ]);

  assert.deepEqual(parsed, [
    Date.parse('2026-12-25T10:00:00Z'),
    Date.parse('2026-12-25T11:30:00Z'),
    Date.parse('2026-12-25T12:00:00Z'),
  ]);

  assert.equal(
    getConditionBoundariesKey([
      { expiresAt: '2026-12-25T12:00:00Z' },
      { expiresAt: '2026-12-25T10:00:00Z' },
    ]),
    getConditionBoundariesKey([
      { expiresAt: '2026-12-25T10:00:00Z' },
      { expiresAt: '2026-12-25T12:00:00Z' },
    ]),
  );
});

test('getNextConditionBoundaryMs and getNextConditionDelayMs choose strictly future boundaries and cap delays', () => {
  const t0 = Date.parse('2026-12-25T10:00:00Z');
  const t1 = t0 + 5_000;
  const t2 = t0 + MAX_CONDITION_TIMEOUT_MS + 123_456;

  assert.equal(getNextConditionBoundaryMs([], t0), null);
  assert.equal(getNextConditionBoundaryMs([t0 - 1_000, t0], t0), null);
  assert.equal(getNextConditionBoundaryMs([t0, t2, t1], t0), t1);
  assert.equal(getNextConditionDelayMs(null, t0), null);
  assert.equal(getNextConditionDelayMs(t0, t0), 0);
  assert.equal(getNextConditionDelayMs(t1, t0), 5_000);
  assert.equal(getNextConditionDelayMs(t2, t0), MAX_CONDITION_TIMEOUT_MS);
});

test('startConditionClock fires exactly at sequential report and expiry boundaries with no busy interval', () => {
  const t0 = Date.parse('2026-12-25T10:00:00Z');
  const reported = t0 + 2_000;
  const exp1 = t0 + 10_000;
  const exp2 = t0 + 25_000;

  const clock = new FakeClock(t0);
  const ticks: number[] = [];

  const cleanup = startConditionClock({
    boundaries: parseConditionBoundaryTimestamps([
      { reportedAt: new Date(reported).toISOString(), expiresAt: new Date(exp1).toISOString() },
      { expiresAt: new Date(exp2).toISOString() },
      { expiresAt: new Date(t0 - 500).toISOString() },
    ]),
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onTick: (ms) => ticks.push(ms),
  });

  // Only one timer scheduled, targeting the earliest future boundary (reported).
  assert.equal(clock.activeTimers().length, 1);
  assert.equal(clock.activeTimers()[0].delayMs, 2_000);

  clock.fireNext();
  assert.deepEqual(ticks, [reported]);
  assert.equal(clock.activeTimers().length, 1);
  assert.equal(clock.activeTimers()[0].delayMs, exp1 - reported);

  clock.fireNext();
  assert.deepEqual(ticks, [reported, exp1]);
  assert.equal(clock.activeTimers().length, 1);
  assert.equal(clock.activeTimers()[0].delayMs, exp2 - exp1);

  clock.fireNext();
  assert.deepEqual(ticks, [reported, exp1, exp2]);
  assert.equal(clock.activeTimers().length, 0);

  cleanup();
});

test('startConditionClock chunks delays exceeding maxTimeoutMs without premature ticks', () => {
  const t0 = Date.parse('2026-12-25T10:00:00Z');
  const maxChunk = 10_000;
  const target = t0 + 25_000;

  const clock = new FakeClock(t0);
  const ticks: number[] = [];

  const cleanup = startConditionClock({
    boundaries: [target],
    maxTimeoutMs: maxChunk,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onTick: (ms) => ticks.push(ms),
  });

  assert.equal(clock.activeTimers()[0].delayMs, 10_000);
  clock.fireNext();
  assert.deepEqual(ticks, []);

  assert.equal(clock.activeTimers()[0].delayMs, 10_000);
  clock.fireNext();
  assert.deepEqual(ticks, []);

  assert.equal(clock.activeTimers()[0].delayMs, 5_000);
  clock.fireNext();
  assert.deepEqual(ticks, [target]);
  assert.equal(clock.activeTimers().length, 0);

  cleanup();
});

test('startConditionClock retries remaining delay if timer wakes up slightly early', () => {
  const t0 = Date.parse('2026-12-25T10:00:00Z');
  const target = t0 + 1_000;

  const clock = new FakeClock(t0);
  const ticks: number[] = [];

  const cleanup = startConditionClock({
    boundaries: [target],
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    onTick: (ms) => ticks.push(ms),
  });

  // Simulate OS firing 5ms early.
  const firstTimer = clock.activeTimers()[0];
  firstTimer.cleared = true;
  clock.nowMs = target - 5;
  firstTimer.callback();

  assert.deepEqual(ticks, []);
  assert.equal(clock.activeTimers().length, 1);
  assert.equal(clock.activeTimers()[0].delayMs, 5);

  clock.fireNext();
  assert.deepEqual(ticks, [target]);
  assert.equal(clock.activeTimers().length, 0);

  cleanup();
});

test('startConditionClock refreshes on visibilitychange (when visible) and focus, skipping missed boundaries', () => {
  const t0 = Date.parse('2026-12-25T10:00:00Z');
  const t1 = t0 + 10_000;
  const t2 = t0 + 60_000;

  const clock = new FakeClock(t0);
  const win = new FakeEventTarget();
  const doc = new FakeDocumentTarget('visible');
  const ticks: number[] = [];

  const cleanup = startConditionClock({
    boundaries: [t1, t2],
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    windowTarget: win,
    documentTarget: doc,
    onTick: (ms) => ticks.push(ms),
  });

  assert.equal(doc.listenerCount('visibilitychange'), 1);
  assert.equal(win.listenerCount('focus'), 1);

  // Going hidden does not tick.
  doc.visibilityState = 'hidden';
  doc.dispatch('visibilitychange');
  assert.deepEqual(ticks, []);

  // Device sleeps past t1 and resumes visible.
  clock.nowMs = t1 + 15_000;
  doc.visibilityState = 'visible';
  doc.dispatch('visibilitychange');
  assert.deepEqual(ticks, [t1 + 15_000]);
  assert.equal(clock.activeTimers().length, 1);
  assert.equal(clock.activeTimers()[0].delayMs, t2 - (t1 + 15_000));

  // Window focus refreshes and skips past t2.
  clock.nowMs = t2 + 5_000;
  win.dispatch('focus');
  assert.deepEqual(ticks, [t1 + 15_000, t2 + 5_000]);
  assert.equal(clock.activeTimers().length, 0);

  cleanup();
  assert.equal(doc.listenerCount('visibilitychange'), 0);
  assert.equal(win.listenerCount('focus'), 0);
});

test('startConditionClock handles empty conditions and cleans up pending timers and listeners', () => {
  const t0 = Date.parse('2026-12-25T10:00:00Z');
  const clock = new FakeClock(t0);
  const win = new FakeEventTarget();
  const doc = new FakeDocumentTarget('visible');
  const ticks: number[] = [];

  const cleanupEmpty = startConditionClock({
    boundaries: [],
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    windowTarget: win,
    documentTarget: doc,
    onTick: (ms) => ticks.push(ms),
  });

  assert.equal(clock.timers.length, 0);
  clock.nowMs = t0 + 3_000;
  win.dispatch('focus');
  assert.deepEqual(ticks, [t0 + 3_000]);
  cleanupEmpty();

  assert.equal(doc.listenerCount('visibilitychange'), 0);
  assert.equal(win.listenerCount('focus'), 0);

  const cleanupPending = startConditionClock({
    boundaries: [t0 + 60_000],
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
    windowTarget: win,
    documentTarget: doc,
    onTick: (ms) => ticks.push(ms),
  });

  assert.equal(clock.activeTimers().length, 1);
  const staleCallback = clock.activeTimers()[0].callback;

  cleanupPending();
  assert.equal(clock.activeTimers().length, 0);
  assert.equal(doc.listenerCount('visibilitychange'), 0);
  assert.equal(win.listenerCount('focus'), 0);

  // Even if a stale callback fires after cleanup, it is ignored.
  clock.nowMs = t0 + 60_000;
  staleCallback();
  assert.deepEqual(ticks, [t0 + 3_000]);
});
