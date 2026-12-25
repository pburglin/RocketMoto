import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

// Run the component's actual layout effect and planner callback with deferred routing.
// There is no DOM dependency in this part of RideExtras.
const source = readFileSync('src/components/RideExtras.tsx', 'utf8');
const section = source.slice(source.indexOf('  const loopInputsKey ='), source.indexOf('  const handleExportReadyGpx'));
const script = ts.transpile(section + '\nhandlePlanRide;', { target: ts.ScriptTarget.ES2022 });
const bike = { id: 'bike', name: 'Road', rangeKm: 250, terrain: ['street', 'touring'], skill: 'beginner' };
const origin = { label: 'Home', coords: { lat: 35, lng: -112 } };

function harness() {
  let cleanup: (() => void) | undefined;
  let previous: string | undefined;
  const requests: { signal: AbortSignal; resolve: (value: unknown) => void }[] = [];
  const ui = {
    planResult: null as unknown, planNotice: null as unknown, planLoading: false,
    variantOffset: 0, excludedPlanIds: [] as string[],
  };
  const planAbortRef = { current: null };
  function render(overrides = {}) {
    return runInNewContext(script, {
      ...ui, planAbortRef, AbortController, live: false, state: { routes: [] }, route: {},
      planScopeId: 'rider', routeKey: 'route', reversed: false, originPreset: 'active',
      resolvedOrigin: origin, activeBike: bike, timeBudgetMinutes: 240, terrainPref: 'any',
      roadPref: 'any', distanceUnit: 'km', notify() {}, ...overrides,
      useCallback: (fn: unknown) => fn,
      useLayoutEffect(effect: () => () => void, [key]: string[]) {
        if (previous === key) return;
        previous = key;
        cleanup?.();
        cleanup = effect();
      },
      setPlanResult(value: unknown) { ui.planResult = value; },
      setPlanNotice(value: unknown) { ui.planNotice = value; },
      setPlanLoading(value: boolean) { ui.planLoading = value; },
      setVariantOffset(value: number) { ui.variantOffset = value; },
      setExcludedPlanIds(value: string[]) { ui.excludedPlanIds = value; },
      planMyRideWithRouting(_: unknown, { signal }: { signal: AbortSignal }) {
        return new Promise(resolve => requests.push({ signal, resolve }));
      },
    }) as (regenerate?: boolean) => Promise<void>;
  }
  return { render, ui, requests };
}

test('RM-202: input changes clear cards, notices and regeneration history before paint', () => {
  for (const change of [
    { planScopeId: 'another' }, { routeKey: 'other' }, { reversed: true },
    { route: { direction: 'one_way' } }, { timeBudgetMinutes: 60 },
    { terrainPref: 'paved' }, { roadPref: 'scenic' }, { originPreset: 'custom' },
    { resolvedOrigin: null }, { resolvedOrigin: { ...origin, coords: { lat: 35.01, lng: -112 } } },
    { activeBike: null }, ...[{ id: 'other' }, { rangeKm: 300 }, { name: 'Tour' },
      { skill: 'advanced' }, { terrain: ['gravel'] }].map(patch => ({ activeBike: { ...bike, ...patch } })),
  ]) {
    const { render, ui } = harness();
    render();
    Object.assign(ui, { planResult: {}, planNotice: {}, variantOffset: 2, excludedPlanIds: ['old'] });
    render(change);
    assert.equal(ui.planResult, null, JSON.stringify(change));
    assert.equal(ui.planNotice, null);
    assert.equal(ui.variantOffset, 0);
    assert.equal(ui.excludedPlanIds.length, 0);
  }
});

test('RM-202: late results cannot replace cards or end the next request after a budget change', async () => {
  const { render, ui, requests } = harness();
  const first = render()();
  const next = render({ timeBudgetMinutes: 60 });
  assert.equal(requests[0].signal.aborted, true);
  assert.equal(ui.planLoading, false);
  const second = next();
  requests[0].resolve({ plans: [{ routeId: 'old' }] });
  await first;
  assert.equal(ui.planResult, null);
  assert.equal(ui.planLoading, true);
  const fresh = { plans: [{ routeId: 'new' }] };
  requests[1].resolve(fresh);
  await second;
  assert.equal(ui.planResult, fresh);
  assert.equal(ui.planLoading, false);
});

test('RM-202: unit conversion, hydration and equivalent inputs preserve pending requests and regeneration', async () => {
  const { render, ui, requests } = harness();
  const first = render()();
  const refreshed = {
    distanceUnit: 'mi', activeBike: { ...bike, terrain: [...bike.terrain].reverse() },
    state: { routes: [{ id: 'another' }] }, route: { roadCache: {} }, resolvedOrigin: structuredClone(origin),
  };
  render(refreshed);
  assert.equal(requests[0].signal.aborted, false);
  const initial = { plans: [{ routeId: 'first' }] };
  requests[0].resolve(initial);
  await first;
  const next = render(refreshed);
  assert.equal(ui.planResult, initial);
  const second = next(true);
  requests[1].resolve({ plans: [{ routeId: 'second' }] });
  await second;
  assert.equal(ui.variantOffset, 1);
  assert.deepEqual([...ui.excludedPlanIds], ['first']);
});
