import { useEffect, useMemo, useRef, useState } from 'react';
import { db, live } from './backend';
import {
  loadSavedRideDigestSources,
  normalizeTrackedRouteIds,
  type DigestQueryClient,
  type DigestSourceStatus,
  type LoadDigestSourcesResult,
  type PublicDigestCondition,
  type PublicTrackEvidence,
} from './rideDigestBackend';

interface DigestSnapshot {
  userId: string;
  trackedKey: string;
  result: LoadDigestSourcesResult;
}

const EMPTY_CONDITIONS: PublicDigestCondition[] = [];
const EMPTY_TRACK_EVIDENCE: PublicTrackEvidence[] = [];

export interface UseSavedRideDigestState {
  conditions: PublicDigestCondition[];
  trackEvidence: PublicTrackEvidence[];
  conditionsStatus: DigestSourceStatus;
  trackStatus: DigestSourceStatus;
  loading: boolean;
  truncated: boolean;
  trackedCountRequested: number;
  trackedCountQueried: number;
  error: string | null;
}

/**
 * React hook that loads public digest sources (approved active non-expired
 * route_conditions and real track evidence from route_stages) strictly for
 * an opted-in signed-in rider's tracked routes.
 *
 * Fail-closed guarantees:
 * - Issues zero queries when signed out, when opt-in is disabled, or when no routes are tracked.
 * - Immediately hides any snapshot whose userId or tracked route set does not match.
 * - Aborts in-flight requests and discards stale responses on account or list changes.
 * - Never reads or falls back to private state.reports.
 */
export function useSavedRideDigest(input: {
  userId: string | null;
  enabled: boolean;
  trackedRouteIds: string[];
}): UseSavedRideDigestState {
  const { userId, enabled, trackedRouteIds } = input;
  const normalized = useMemo(
    () => normalizeTrackedRouteIds(trackedRouteIds),
    [trackedRouteIds],
  );
  const trackedKey = useMemo(
    () => [...normalized.ids].sort().join('|'),
    [normalized.ids],
  );
  const idsRef = useRef<string[]>(normalized.ids);
  idsRef.current = normalized.ids;

  const [snapshot, setSnapshot] = useState<DigestSnapshot | null>(null);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const seqRef = useRef(0);

  const activeScopeKey =
    userId && enabled && trackedKey ? `${userId}::${trackedKey}` : '';

  useEffect(() => {
    const seq = ++seqRef.current;

    if (!live || !db || !userId || !enabled || !trackedKey) {
      setSnapshot(null);
      setLoadingKey(null);
      return;
    }

    const controller = new AbortController();
    const scopeKey = `${userId}::${trackedKey}`;
    setSnapshot(null);
    setLoadingKey(scopeKey);

    void loadSavedRideDigestSources(db as unknown as DigestQueryClient, {
      expectedUserId: userId,
      trackedRouteIds: idsRef.current,
      signal: controller.signal,
    }).then((result) => {
      if (seq !== seqRef.current || controller.signal.aborted) return;
      if (result.conditionsStatus === 'aborted' && result.trackStatus === 'aborted') {
        return;
      }
      if (
        result.conditionsStatus === 'auth_mismatch' ||
        result.trackStatus === 'auth_mismatch'
      ) {
        setSnapshot({
          userId,
          trackedKey,
          result: {
            ...result,
            conditions: [],
            trackEvidence: [],
          },
        });
        setLoadingKey(null);
        return;
      }
      setSnapshot({ userId, trackedKey, result });
      setLoadingKey(null);
    }).catch(() => {
      if (seq !== seqRef.current || controller.signal.aborted) return;
      setSnapshot({
        userId,
        trackedKey,
        result: {
          conditions: [],
          trackEvidence: [],
          conditionsStatus: 'error',
          trackStatus: 'error',
          trackedCountRequested: normalized.totalUnique,
          trackedCountQueried: idsRef.current.length,
          truncated: normalized.truncated,
          error: 'Unable to load saved ride updates right now.',
        },
      });
      setLoadingKey(null);
    });

    return () => {
      seqRef.current += 1;
      controller.abort();
    };
  }, [userId, enabled, trackedKey]);

  if (!userId || !enabled || !trackedKey) {
    return {
      conditions: EMPTY_CONDITIONS,
      trackEvidence: EMPTY_TRACK_EVIDENCE,
      conditionsStatus: live ? 'ok' : 'demo',
      trackStatus: live ? 'ok' : 'demo',
      loading: false,
      truncated: normalized.truncated,
      trackedCountRequested: normalized.totalUnique,
      trackedCountQueried: 0,
      error: null,
    };
  }

  if (!live || !db) {
    return {
      conditions: EMPTY_CONDITIONS,
      trackEvidence: EMPTY_TRACK_EVIDENCE,
      conditionsStatus: 'demo',
      trackStatus: 'demo',
      loading: false,
      truncated: normalized.truncated,
      trackedCountRequested: normalized.totalUnique,
      trackedCountQueried: normalized.ids.length,
      error: null,
    };
  }

  const matchedSnapshot =
    snapshot && snapshot.userId === userId && snapshot.trackedKey === trackedKey
      ? snapshot.result
      : null;

  if (!matchedSnapshot) {
    return {
      conditions: EMPTY_CONDITIONS,
      trackEvidence: EMPTY_TRACK_EVIDENCE,
      conditionsStatus: 'ok',
      trackStatus: 'ok',
      loading: true,
      truncated: normalized.truncated,
      trackedCountRequested: normalized.totalUnique,
      trackedCountQueried: normalized.ids.length,
      error: null,
    };
  }

  return {
    conditions: matchedSnapshot.conditions,
    trackEvidence: matchedSnapshot.trackEvidence,
    conditionsStatus: matchedSnapshot.conditionsStatus,
    trackStatus: matchedSnapshot.trackStatus,
    loading: loadingKey === activeScopeKey,
    truncated: normalized.truncated,
    trackedCountRequested: normalized.totalUnique,
    trackedCountQueried: matchedSnapshot.trackedCountQueried,
    error: matchedSnapshot.error,
  };
}
