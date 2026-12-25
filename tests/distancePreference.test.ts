import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  EFFECTIVE_DISTANCE_UNIT_KEY,
  GUEST_DISTANCE_UNIT_KEY,
  getPreferredGuestOrRegionalUnit,
  getRegionalDistanceUnit,
  inferDistanceUnitFromLocale,
  parseDistanceUnit,
  readEffectiveDistanceUnit,
  readGuestDistanceUnit,
  resetRegionalDistanceUnitCache,
  resolveEffectiveDistanceUnit,
  resolveRegionalDistanceUnit,
  writeEffectiveDistanceUnit,
  writeGuestDistanceUnit,
  type StorageLike,
} from '../src/lib/distancePreference.ts';
import { KM_PER_MILE, formatDistance, kmToMiles, milesToKm } from '../src/lib/geo.ts';

function createMemoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}

function createDeniedStorage(): StorageLike {
  return {
    getItem: () => {
      throw new Error('SecurityError: storage denied');
    },
    setItem: () => {
      throw new Error('SecurityError: storage denied');
    },
  };
}

afterEach(() => {
  resetRegionalDistanceUnitCache();
});

describe('distancePreference', () => {
  it('uses exact 1 mi = 1.609344 km conversion in both directions', () => {
    assert.equal(KM_PER_MILE, 1.609344);
    assert.equal(milesToKm(1), 1.609344);
    assert.equal(kmToMiles(1.609344), 1);
    assert.equal(milesToKm(100), 160.9344);
    assert.equal(kmToMiles(160.9344), 100);
    assert.equal(formatDistance(1.609344, 'mi', 2), '1.00 mi');
    assert.equal(formatDistance(1.609344, 'km', 2), '1.61 km');
  });

  it('parses plain mi/km values and rejects invalid payloads', () => {
    assert.equal(parseDistanceUnit('mi'), 'mi');
    assert.equal(parseDistanceUnit('km'), 'km');
    assert.equal(parseDistanceUnit('  MI \n'), 'mi');
    assert.equal(parseDistanceUnit('  km\r\n'), 'km');
    assert.equal(parseDistanceUnit('<!doctype html><html></html>'), null);
    assert.equal(parseDistanceUnit('miles'), null);
    assert.equal(parseDistanceUnit(''), null);
    assert.equal(parseDistanceUnit(null), null);
  });

  it('defaults to mi only for explicit US region subtags', () => {
    assert.equal(inferDistanceUnitFromLocale('en-US'), 'mi');
    assert.equal(inferDistanceUnitFromLocale('es-US'), 'mi');
    assert.equal(inferDistanceUnitFromLocale('en-us'), 'mi');
    assert.equal(inferDistanceUnitFromLocale('en_US'), 'mi');
    assert.equal(inferDistanceUnitFromLocale('en-Latn-US'), 'mi');
    assert.equal(inferDistanceUnitFromLocale('en-US-posix'), 'mi');

    assert.equal(inferDistanceUnitFromLocale('en'), 'km');
    assert.equal(inferDistanceUnitFromLocale('en-GB'), 'km');
    assert.equal(inferDistanceUnitFromLocale('en-CA'), 'km');
    assert.equal(inferDistanceUnitFromLocale('en-AU'), 'km');
    assert.equal(inferDistanceUnitFromLocale('fr-FR'), 'km');
    assert.equal(inferDistanceUnitFromLocale('de-DE'), 'km');
    assert.equal(inferDistanceUnitFromLocale('pt-BR'), 'km');
    assert.equal(inferDistanceUnitFromLocale('en-x-us'), 'km');
    assert.equal(inferDistanceUnitFromLocale('en-u-rg-uszzzz'), 'km');
    assert.equal(inferDistanceUnitFromLocale(''), 'km');
    assert.equal(inferDistanceUnitFromLocale(null), 'km');
    assert.equal(inferDistanceUnitFromLocale(undefined), 'km');
  });

  it('resolves regional unit from /distance-region and caches once', async () => {
    let calls = 0;
    const fetchImpl: typeof fetch = async (url) => {
      calls += 1;
      assert.equal(url, '/distance-region');
      return new Response('mi\n', { status: 200 });
    };

    const first = await resolveRegionalDistanceUnit({ fetchImpl, language: 'fr-FR' });
    const second = await resolveRegionalDistanceUnit({ fetchImpl, language: 'fr-FR' });

    assert.equal(first, 'mi');
    assert.equal(second, 'mi');
    assert.equal(getRegionalDistanceUnit(), 'mi');
    assert.equal(calls, 1);
  });

  it('falls back to locale when region response is invalid, non-OK, or fails', async () => {
    const htmlRes = await resolveRegionalDistanceUnit({
      cache: false,
      language: 'en-US',
      fetchImpl: async () => new Response('<!doctype html>', { status: 200 }),
    });
    assert.equal(htmlRes, 'mi');

    const errorStatus = await resolveRegionalDistanceUnit({
      cache: false,
      language: 'en-GB',
      fetchImpl: async () => new Response('mi', { status: 503 }),
    });
    assert.equal(errorStatus, 'km');

    const networkError = await resolveRegionalDistanceUnit({
      cache: false,
      language: 'en-US',
      fetchImpl: async () => {
        throw new Error('offline');
      },
    });
    assert.equal(networkError, 'mi');
  });

  it('aborts and falls back within a short bounded timeout', async () => {
    const result = await resolveRegionalDistanceUnit({
      cache: false,
      language: 'en-GB',
      timeoutMs: 25,
      fetchImpl: async (_url, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('Aborted', 'AbortError'));
          });
        }),
    });
    assert.equal(result, 'km');
  });

  it('separates guest explicit choice from last effective offline unit', () => {
    const storage = createMemoryStorage();
    assert.equal(EFFECTIVE_DISTANCE_UNIT_KEY, 'rocketmoto.distanceUnit.v1');
    assert.notEqual(GUEST_DISTANCE_UNIT_KEY, EFFECTIVE_DISTANCE_UNIT_KEY);

    assert.equal(readGuestDistanceUnit(storage), null);
    assert.equal(readEffectiveDistanceUnit(storage), null);

    // Signing in as a km rider updates only the effective offline key.
    assert.equal(writeEffectiveDistanceUnit('km', storage), true);
    assert.equal(storage.data.get(EFFECTIVE_DISTANCE_UNIT_KEY), 'km');
    assert.equal(readGuestDistanceUnit(storage), null);

    // Guest explicitly choosing mi updates the guest choice key too.
    assert.equal(writeGuestDistanceUnit('mi', storage), true);
    assert.equal(storage.data.get(GUEST_DISTANCE_UNIT_KEY), 'mi');
    assert.equal(readGuestDistanceUnit(storage), 'mi');
    assert.equal(readEffectiveDistanceUnit(storage), 'km');
    assert.equal(getPreferredGuestOrRegionalUnit(storage), 'mi');
  });

  it('preserves precedence: signed-in profile > guest explicit > regional default', () => {
    assert.equal(
      resolveEffectiveDistanceUnit({ activeUserUnit: 'km', guestChoice: 'mi', regionalDefault: 'mi' }),
      'km',
    );
    assert.equal(
      resolveEffectiveDistanceUnit({ activeUserUnit: 'mi', guestChoice: 'km', regionalDefault: 'km' }),
      'mi',
    );
    assert.equal(
      resolveEffectiveDistanceUnit({ activeUserUnit: null, guestChoice: 'mi', regionalDefault: 'km' }),
      'mi',
    );
    assert.equal(
      resolveEffectiveDistanceUnit({ activeUserUnit: null, guestChoice: null, regionalDefault: 'km' }),
      'km',
    );
    assert.equal(
      resolveEffectiveDistanceUnit({ activeUserUnit: null, guestChoice: null, regionalDefault: 'mi' }),
      'mi',
    );
  });

  it('tolerates denied storage without throwing', () => {
    const denied = createDeniedStorage();
    assert.equal(readGuestDistanceUnit(denied), null);
    assert.equal(readEffectiveDistanceUnit(denied), null);
    assert.equal(writeGuestDistanceUnit('km', denied), false);
    assert.equal(writeEffectiveDistanceUnit('mi', denied), false);
    assert.doesNotThrow(() => getPreferredGuestOrRegionalUnit(denied));
  });
});
