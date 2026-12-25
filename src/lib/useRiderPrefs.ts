import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../context/AppStore';
import { db, live } from './backend';
import {
  createRiderPrefsController,
  getActiveGarageBike,
  resetSuggestionPrefs,
  type DismissedSignalHint,
  type GarageBike,
  type RiderPrefsAuthClient,
  type RiderPrefsMutationResult,
} from './riderPrefs';
import type { RouteTag, SurfaceType } from '../types';

export type { RiderPrefsMutationResult };

function getAuthAdapter(): RiderPrefsAuthClient | null {
  if (!db) return null;
  const client = db;
  return {
    getSession: () => client.auth.getSession(),
    updateUser: (attrs) => client.auth.updateUser(attrs),
  };
}

const controller = createRiderPrefsController({
  isLive: () => live,
  getAuthClient: getAuthAdapter,
});

/**
 * React hook for private per-rider personalization, garage, and digest prefs.
 * - Live mode persists strictly to Supabase auth user_metadata with user guards.
 * - Demo mode stays strictly in memory keyed by demo rider ID.
 * - Guests and signed-out sessions always receive empty defaults with zero leakage.
 */
export function useRiderPrefs() {
  const { activeUser } = useApp();
  const userId = activeUser?.id ?? null;

  const [, setVersion] = useState(0);
  useEffect(() => {
    const onStoreChange = () => setVersion((v) => v + 1);
    return controller.subscribe(onStoreChange);
  }, []);

  useEffect(() => {
    controller.syncUser(userId);
  }, [userId]);

  const { prefs, loading, saving, error } = controller.getViewFor(userId);
  const activeBike = useMemo(() => getActiveGarageBike(prefs), [prefs]);

  const reload = useCallback(async () => {
    if (!live || !userId) return;
    await controller.loadFor(userId);
  }, [userId]);

  const setPersonalizationEnabled = useCallback(
    (enabled: boolean) =>
      controller.commitPrefs(userId, (prev) => ({
        ...prev,
        personalizationEnabled: enabled,
      })),
    [userId],
  );

  const dismissRoute = useCallback(
    (routeId: string, signal?: { surface?: Exclude<SurfaceType, 'unknown'>; tags?: RouteTag[] }) =>
      controller.commitPrefs(userId, (prev) => {
        if (prev.dismissedRouteIds.includes(routeId)) return prev;
        const nextIds = [routeId, ...prev.dismissedRouteIds].slice(0, 100);
        const hint: DismissedSignalHint = {
          routeId,
          ...(signal?.surface ? { surface: signal.surface } : {}),
          tags: (signal?.tags ?? []).slice(0, 6),
          dismissedAt: new Date().toISOString(),
        };
        const nextSignals = [
          hint,
          ...prev.dismissedSignals.filter((s) => s.routeId !== routeId),
        ].slice(0, 100);
        return {
          ...prev,
          dismissedRouteIds: nextIds,
          dismissedSignals: nextSignals,
        };
      }),
    [userId],
  );

  const undoDismissRoute = useCallback(
    (routeId: string) =>
      controller.commitPrefs(userId, (prev) => ({
        ...prev,
        dismissedRouteIds: prev.dismissedRouteIds.filter((id) => id !== routeId),
        dismissedSignals: prev.dismissedSignals.filter((s) => s.routeId !== routeId),
      })),
    [userId],
  );

  const resetSuggestions = useCallback(
    () => controller.commitPrefs(userId, (prev) => resetSuggestionPrefs(prev)),
    [userId],
  );

  const saveBike = useCallback(
    (bike: GarageBike, makeActive = false) =>
      controller.commitPrefs(userId, (prev) => {
        const exists = prev.garage.bikes.some((b) => b.id === bike.id);
        const bikes = exists
          ? prev.garage.bikes.map((b) => (b.id === bike.id ? bike : b))
          : [...prev.garage.bikes, bike];
        const activeBikeId =
          makeActive || !prev.garage.activeBikeId ? bike.id : prev.garage.activeBikeId;
        return {
          ...prev,
          garage: {
            bikes,
            activeBikeId,
          },
        };
      }),
    [userId],
  );

  const removeBike = useCallback(
    (bikeId: string) =>
      controller.commitPrefs(userId, (prev) => {
        const bikes = prev.garage.bikes.filter((b) => b.id !== bikeId);
        const activeBikeId =
          prev.garage.activeBikeId === bikeId ? (bikes[0]?.id ?? null) : prev.garage.activeBikeId;
        return {
          ...prev,
          garage: {
            bikes,
            activeBikeId,
          },
        };
      }),
    [userId],
  );

  const setActiveBike = useCallback(
    (bikeId: string | null) =>
      controller.commitPrefs(userId, (prev) => {
        const validId =
          bikeId && prev.garage.bikes.some((b) => b.id === bikeId) ? bikeId : null;
        return {
          ...prev,
          garage: {
            ...prev.garage,
            activeBikeId: validId,
          },
        };
      }),
    [userId],
  );

  const setDigestEnabled = useCallback(
    (enabled: boolean) =>
      controller.commitPrefs(userId, (prev) => ({
        ...prev,
        digest: {
          ...prev.digest,
          enabled,
          lastCheckedAt: enabled ? new Date().toISOString() : prev.digest.lastCheckedAt,
        },
      })),
    [userId],
  );

  const toggleDigestMuteRoute = useCallback(
    (routeId: string) =>
      controller.commitPrefs(userId, (prev) => {
        const muted = prev.digest.mutedRouteIds.includes(routeId);
        return {
          ...prev,
          digest: {
            ...prev.digest,
            mutedRouteIds: muted
              ? prev.digest.mutedRouteIds.filter((id) => id !== routeId)
              : [routeId, ...prev.digest.mutedRouteIds],
          },
        };
      }),
    [userId],
  );

  const markDigestEventsRead = useCallback(
    (eventIds: string[]) =>
      controller.commitPrefs(userId, (prev) => {
        const merged = Array.from(new Set([...eventIds, ...prev.digest.readEventIds])).slice(0, 250);
        return {
          ...prev,
          digest: {
            ...prev.digest,
            readEventIds: merged,
            lastCheckedAt: new Date().toISOString(),
          },
        };
      }),
    [userId],
  );

  return {
    userId,
    prefs,
    activeBike,
    loading,
    saving,
    error,
    reload,
    setPersonalizationEnabled,
    dismissRoute,
    undoDismissRoute,
    resetSuggestions,
    saveBike,
    removeBike,
    setActiveBike,
    setDigestEnabled,
    toggleDigestMuteRoute,
    markDigestEventsRead,
  };
}
