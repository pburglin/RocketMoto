import type { AppState, LatLng } from '../types.ts';

type Result = { ok: boolean; message: string };
type OriginState = Pick<AppState, 'activeUserId' | 'manualLocation'>;

export function switchLocationOwner<T extends OriginState>(state: T, userId: string | null): T {
  if (state.activeUserId === userId) return state;
  return { ...state, activeUserId: userId, manualLocation: null };
}

// getCurrentPosition has no abort API. Retire its callbacks and settle the caller
// immediately when the rider switches, clears the origin or makes a newer choice.
export function createGpsRequests() {
  let pending: { auto: boolean; resolve: (result: Result) => void } | null = null;
  const cancelled = { ok: false, message: '' };

  function cancel() {
    pending?.resolve(cancelled);
    pending = null;
  }

  function request(
    gps: Pick<Geolocation, 'getCurrentPosition'>,
    auto: boolean,
    apply: (coords: LatLng) => void,
  ): Promise<Result> {
    if (auto && pending && !pending.auto) return Promise.resolve(cancelled);
    cancel();
    return new Promise(resolve => {
      const ticket = { auto, resolve };
      pending = ticket;
      const fail = () => {
        if (pending !== ticket) return;
        pending = null;
        resolve({
          ok: false,
          message: 'Location permission denied. Using your profile home location if set, or enter a city, ZIP code, or lat,lng.',
        });
      };
      try {
        gps.getCurrentPosition(
          pos => {
            if (pending !== ticket) return;
            pending = null;
            apply({ lat: pos.coords.latitude, lng: pos.coords.longitude });
            resolve({ ok: true, message: 'Location updated from browser GPS.' });
          },
          fail,
          { timeout: 6000, enableHighAccuracy: false },
        );
      } catch {
        fail();
      }
    });
  }

  return { cancel, request };
}
