import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { live } from '../lib/backend';
import {
  EMPTY_RIDE_QUEUE,
  addToQueue,
  clearQueueItemNote,
  loadRiderRideQueue,
  moveQueueItem,
  removeFromQueue,
  saveRiderRideQueueCas,
  updateQueueItemNote,
  type QueueMoveDirection,
  type RideQueueItem,
  type RiderRideQueue,
} from '../lib/rideQueue';
import { createSupabaseRideQueueClient } from '../lib/rideQueueBackend';
import { useApp } from './AppStore';

interface RideQueueContextValue {
  queue: RiderRideQueue;
  loading: boolean;
  loaded: boolean;
  canMutate: boolean;
  saving: boolean;
  error: string | null;
  clearError: () => void;
  reload: () => Promise<void>;
  isInList: (routeId: string) => boolean;
  addRoute: (routeId: string) => Promise<boolean>;
  removeRoute: (routeId: string) => Promise<boolean>;
  moveRoute: (routeId: string, direction: QueueMoveDirection) => Promise<boolean>;
  saveNote: (routeId: string, note: string) => Promise<boolean>;
  clearNote: (routeId: string) => Promise<boolean>;
}

const RideQueueContext = createContext<RideQueueContextValue | null>(null);

export function RideQueueProvider({ children }: { children: React.ReactNode }) {
  const { activeUser } = useApp();
  const userId = activeUser?.id ?? null;

  // In live mode, key by userId so switching accounts remounts cleanly with
  // zero renders exposing the previous owner's queue. In demo mode, keep
  // mounted so in-memory demo queues persist across rider switches.
  if (live) {
    return (
      <RideQueueInner key={userId ?? 'guest'} userId={userId}>
        {children}
      </RideQueueInner>
    );
  }
  return <RideQueueInner userId={userId}>{children}</RideQueueInner>;
}

function RideQueueInner({ children, userId }: { children: React.ReactNode; userId: string | null }) {
  const { notify } = useApp();

  // Demo mode: strictly in-memory map keyed by rider ID (no browser persistence).
  const [demoQueues, setDemoQueues] = useState<Record<string, RiderRideQueue>>({});
  // Live mode: single queue scoped to the current signed-in user ID.
  const [liveQueue, setLiveQueue] = useState<RiderRideQueue>(EMPTY_RIDE_QUEUE);
  const [loading, setLoading] = useState<boolean>(() => Boolean(live && userId));
  const [loaded, setLoaded] = useState<boolean>(() => !live || !userId);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const busyRef = useRef(false);
  const activeUserRef = useRef<string | null>(userId);
  activeUserRef.current = userId;

  const supabaseClient = useMemo(() => (live ? createSupabaseRideQueueClient() : null), []);

  const reload = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    if (!live || !supabaseClient || !userId) {
      setLiveQueue(EMPTY_RIDE_QUEUE);
      setLoaded(true);
      setLoading(false);
      setError(null);
      return;
    }

    setLoading(true);
    setError(null);
    const res = await loadRiderRideQueue(supabaseClient, userId);
    if (seq !== reqSeqRef.current || activeUserRef.current !== userId) return;
    if (res.ok) {
      setLiveQueue(res.queue);
      setLoaded(true);
      setError(null);
    } else {
      setLoaded(false);
      setError(res.error);
    }
    setLoading(false);
  }, [supabaseClient, userId]);

  // Clear stale state and reload whenever the signed-in user changes or signs out.
  useEffect(() => {
    reqSeqRef.current += 1;
    busyRef.current = false;
    setSaving(false);
    setError(null);
    if (!live) {
      setLoaded(true);
      setLoading(false);
      return;
    }
    if (!userId) {
      setLiveQueue(EMPTY_RIDE_QUEUE);
      setLoaded(true);
      setLoading(false);
      return;
    }
    setLiveQueue(EMPTY_RIDE_QUEUE);
    setLoaded(false);
    void reload();
  }, [userId, reload]);

  const queue: RiderRideQueue = useMemo(() => {
    if (!userId) return EMPTY_RIDE_QUEUE;
    if (live) return liveQueue;
    return demoQueues[userId] ?? EMPTY_RIDE_QUEUE;
  }, [userId, liveQueue, demoQueues]);

  const commitItems = useCallback(
    async (
      computeNext: (current: RideQueueItem[]) => { items: RideQueueItem[]; changed: boolean; toast?: string },
    ): Promise<boolean> => {
      if (!userId) {
        notify('Sign in to use My list');
        return false;
      }

      if (!live || !supabaseClient) {
        let didChange = false;
        let toastMsg: string | undefined;
        setDemoQueues((prev) => {
          const current = prev[userId] ?? EMPTY_RIDE_QUEUE;
          const next = computeNext(current.items);
          didChange = next.changed;
          toastMsg = next.toast;
          if (!next.changed) return prev;
          return {
            ...prev,
            [userId]: {
              items: next.items,
              revision: current.revision + 1,
              updatedAt: new Date().toISOString(),
            },
          };
        });
        if (toastMsg) notify(toastMsg);
        return didChange;
      }

      if (loading || !loaded) {
        notify(loading ? 'Loading My list — please wait.' : 'Reload My list before making changes.');
        return false;
      }

      if (busyRef.current) {
        notify('Saving previous change — please try again.');
        return false;
      }

      const next = computeNext(liveQueue.items);
      if (!next.changed) {
        if (next.toast) notify(next.toast);
        return false;
      }

      busyRef.current = true;
      setSaving(true);
      setError(null);
      const seqAtStart = reqSeqRef.current;

      try {
        const res = await saveRiderRideQueueCas(
          supabaseClient,
          userId,
          next.items,
          liveQueue.revision,
        );
        if (seqAtStart !== reqSeqRef.current || activeUserRef.current !== userId) {
          return false;
        }
        if (res.ok) {
          setLiveQueue(res.queue);
          if (next.toast) notify(next.toast);
          return true;
        }
        if (res.conflict) {
          setLiveQueue(res.latest);
          setError(res.error);
          notify(res.error);
          return false;
        }
        setError(res.error);
        notify(res.error);
        return false;
      } finally {
        if (activeUserRef.current === userId) {
          busyRef.current = false;
          setSaving(false);
        }
      }
    },
    [userId, supabaseClient, liveQueue, loaded, loading, notify],
  );

  const isInList = useCallback(
    (routeId: string) => queue.items.some((item) => item.routeId === routeId),
    [queue.items],
  );

  const addRoute = useCallback(
    (routeId: string) =>
      commitItems((items) => {
        const res = addToQueue(items, routeId);
        return {
          items: res.items,
          changed: res.added,
          toast: res.added ? 'Added to My list' : 'Already in My list',
        };
      }),
    [commitItems],
  );

  const removeRoute = useCallback(
    (routeId: string) =>
      commitItems((items) => {
        const next = removeFromQueue(items, routeId);
        return {
          items: next,
          changed: next.length !== items.length,
          toast: next.length !== items.length ? 'Removed from My list' : undefined,
        };
      }),
    [commitItems],
  );

  const moveRoute = useCallback(
    (routeId: string, direction: QueueMoveDirection) =>
      commitItems((items) => {
        const next = moveQueueItem(items, routeId, direction);
        const changed = next !== items;
        return {
          items: next,
          changed,
        };
      }),
    [commitItems],
  );

  const saveNote = useCallback(
    (routeId: string, note: string) =>
      commitItems((items) => {
        const next = updateQueueItemNote(items, routeId, note);
        return {
          items: next,
          changed: true,
          toast: 'Private note saved',
        };
      }),
    [commitItems],
  );

  const clearNote = useCallback(
    (routeId: string) =>
      commitItems((items) => {
        const next = clearQueueItemNote(items, routeId);
        return {
          items: next,
          changed: true,
          toast: 'Private note cleared',
        };
      }),
    [commitItems],
  );

  const clearError = useCallback(() => setError(null), []);

  const canMutate = !live || (Boolean(userId) && loaded && !loading && !saving);

  const value = useMemo<RideQueueContextValue>(
    () => ({
      queue,
      loading,
      loaded,
      canMutate,
      saving,
      error,
      clearError,
      reload,
      isInList,
      addRoute,
      removeRoute,
      moveRoute,
      saveNote,
      clearNote,
    }),
    [queue, loading, loaded, canMutate, saving, error, clearError, reload, isInList, addRoute, removeRoute, moveRoute, saveNote, clearNote],
  );

  return <RideQueueContext.Provider value={value}>{children}</RideQueueContext.Provider>;
}

export function useRideQueue(): RideQueueContextValue {
  const ctx = useContext(RideQueueContext);
  if (!ctx) throw new Error('useRideQueue must be used inside RideQueueProvider');
  return ctx;
}
