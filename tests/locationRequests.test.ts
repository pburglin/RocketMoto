import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createGpsRequests, switchLocationOwner } from '../src/lib/locationRequests.ts';
import { resolveEffectiveOrigin } from '../src/lib/nearby.ts';

const coords = { lat: 32.22, lng: -110.97 };
const manualLocation = { label: 'Custom origin', coords };

function delayedGps() {
  const callbacks: { succeed: () => void; fail: () => void }[] = [];
  const gps: Pick<Geolocation, 'getCurrentPosition'> = {
    getCurrentPosition(success, error) {
      callbacks.push({
        succeed: () => success({ coords: { latitude: coords.lat, longitude: coords.lng } } as GeolocationPosition),
        fail: () => error?.({} as GeolocationPositionError),
      });
    },
  };
  return { gps, callbacks };
}

test('a same-rider refresh keeps the custom origin, while switching or signing out clears it', () => {
  const initial = { activeUserId: 'a', manualLocation, routes: ['keep'] };
  assert.equal(switchLocationOwner(initial, 'a'), initial);
  const other = switchLocationOwner(initial, 'b');
  assert.deepEqual(other, { activeUserId: 'b', manualLocation: null, routes: ['keep'] });
  assert.equal(switchLocationOwner(other, 'a').manualLocation, null);
  assert.equal(switchLocationOwner(initial, null).manualLocation, null);
  assert.equal(switchLocationOwner({ ...initial, activeUserId: null }, 'a').manualLocation, null);
  const fallback = resolveEffectiveOrigin({
    manualLocation: other.manualLocation, gpsLocation: null, useCurrentLocation: true,
    profileCoords: { lat: 34, lng: -112 }, profileHomeBase: 'New rider home',
  });
  assert.equal(fallback?.source, 'profile');
  assert.equal(fallback?.label, 'New rider home');
});

test('retired manual and automatic callbacks cannot change the origin after cancellation', async () => {
  for (const auto of [true, false]) {
    const requests = createGpsRequests();
    const { gps, callbacks } = delayedGps();
    const applied: unknown[] = [];
    const pending = requests.request(gps, auto, value => applied.push(value));
    requests.cancel();
    assert.deepEqual(await pending, { ok: false, message: '' });
    callbacks[0].succeed();
    callbacks[0].fail();
    assert.deepEqual(applied, []);
  }
});

test('only the newest manual GPS request applies and automatic requests cannot supersede it', async () => {
  const requests = createGpsRequests();
  const { gps, callbacks } = delayedGps();
  const applied: unknown[] = [];
  const apply = (value: unknown) => applied.push(value);
  const oldAuto = requests.request(gps, true, apply);
  const oldManual = requests.request(gps, false, apply);
  const latest = requests.request(gps, false, apply);
  const suppressed = requests.request(gps, true, apply);
  assert.equal(callbacks.length, 3);
  callbacks[1].fail();
  callbacks[0].succeed();
  callbacks[2].succeed();
  assert.deepEqual((await Promise.all([oldAuto, oldManual, latest, suppressed])).map(r => r.ok),
    [false, false, true, false]);
  assert.deepEqual(applied, [coords]);
});

test('a failed GPS request retains the profile fallback and a later explicit request still works', async () => {
  const requests = createGpsRequests();
  const { gps, callbacks } = delayedGps();
  const pending = requests.request(gps, true, () => assert.fail('failed GPS applied'));
  callbacks[0].fail();
  assert.match((await pending).message, /profile home location/);
  const retry = requests.request(gps, false, value => assert.deepEqual(value, coords));
  callbacks[1].succeed();
  assert.equal((await retry).ok, true);
});

test('AppStore cancels GPS at every identity and origin boundary and suppresses guest auto-prompt on logout', () => {
  const src = readFileSync('src/context/AppStore.tsx', 'utf8');
  assert.match(src, /key=\{session\?\.state\.activeUserId \?\? 'guest'\}/);
  assert.match(src, /else if \(hadSignedInSession.current\) autoGpsAttemptedRef.current = true;\s*return \(\) => \{\s*gpsRequests.cancel\(\)/);
  for (const name of ['switchUser', 'setUseCurrentLocation', 'setManualLocation', 'clearManualLocation', 'resetDemoData']) {
    const block = src.split('const ' + name + ' = useCallback(')[1].split('\n  const ')[0];
    assert.match(block, /gpsRequests\.cancel\(\)/, name);
  }
  assert.match(src, /value\.setUseCurrentLocation = enabled => \{\s*if \(!enabled\) \{\s*gpsRequests.cancel\(\)/);
  assert.match(src, /autoGpsAttemptedRef.current = userId === null;\s*setGpsLocation\(null\);\s*setToast\(null\);\s*setState\(prev => switchLocationOwner/);
});
