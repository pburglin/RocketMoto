import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Award,
  Check,
  Compass,
  Lock,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import { useApp } from '../context/AppStore';
import { MoreButton, useVisibleItems } from '../components/PagedMore';
import { db, live } from '../lib/backend';
import { normalizeDisplayText } from '../lib/artwork';
import { formatDateShort, formatDistance, formatDuration, formatElevation } from '../lib/geo';
import {
  PASSPORT_CONDITION_OPTIONS,
  applyUndoCompletion,
  buildPassportSummary,
  canUndoCompletion,
  isValidCheckinPhotoUrl,
  validatePassportCheckinInput,
  type PassportCheckin,
  type PassportConditionTag,
  type PassportMapTrack,
  type PerceivedDifficulty,
} from '../lib/passport';
import {
  canSubmitCheckinToModeration,
  deleteOwnerPassportCheckin,
  describeCheckinShareStatus,
  formatPassportSaveFeedback,
  loadOwnerPassportCheckins,
  saveOwnerPassportCheckin,
} from '../lib/passportBackend';
import type { RouteCompletion } from '../types';
import '../styles/tripPassport.css';

interface PassportMapProps {
  tracks: PassportMapTrack[];
  theme: 'dark' | 'light';
}

function escapePopupHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function PassportMap({ tracks, theme }: PassportMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileRef = useRef<L.TileLayer | null>(null);
  const groupRef = useRef<L.LayerGroup | null>(null);
  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [34.05, -111.7],
      zoom: 7,
      zoomControl: true,
      scrollWheelZoom: false,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
    });
    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    groupRef.current = group;

    return () => {
      mapRef.current = null;
      tileRef.current = null;
      groupRef.current = null;
      try {
        map.stop();
        group.clearLayers();
        map.remove();
      } catch {
        // Ignore teardown races.
      }
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) {
      map.removeLayer(tileRef.current);
      tileRef.current = null;
    }
    setTileError(false);
    const layer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    });
    layer.on('tileerror', () => setTileError(true));
    tileRef.current = layer.addTo(map);
  }, [theme]);

  useEffect(() => {
    const map = mapRef.current;
    const group = groupRef.current;
    if (!map || !group) return;
    group.clearLayers();

    const boundsPoints: Array<[number, number]> = [];
    for (const track of tracks) {
      if (track.points.length === 0) continue;
      const latlngs: Array<[number, number]> = track.points.map((p) => [p.lat, p.lng]);
      boundsPoints.push(...latlngs);
      if (latlngs.length >= 2) {
        L.polyline(latlngs, {
          color: '#e8b83a',
          weight: 3.5,
          opacity: 0.92,
          lineJoin: 'round',
        })
          .bindPopup(
            `<strong>${escapePopupHtml(normalizeDisplayText(track.title))}</strong><br/>${escapePopupHtml(track.region)}`,
          )
          .addTo(group);
      }
      const start = latlngs[0];
      L.circleMarker(start, {
        radius: 5,
        color: '#f4ece1',
        weight: 1.5,
        fillColor: '#df3d1c',
        fillOpacity: 1,
      })
        .bindPopup(
          `<strong>${escapePopupHtml(normalizeDisplayText(track.title))}</strong><br/>${escapePopupHtml(track.region)}`,
        )
        .addTo(group);
    }

    if (boundsPoints.length >= 2) {
      try {
        map.fitBounds(L.latLngBounds(boundsPoints), {
          animate: false,
          padding: [28, 28],
          maxZoom: 11,
        });
      } catch {
        // Ignore fitBounds race during unmount.
      }
    } else if (boundsPoints.length === 1) {
      try {
        map.setView(boundsPoints[0], 10, { animate: false });
      } catch {
        // Ignore setView race during unmount.
      }
    }
  }, [tracks]);

  return (
    <div>
      <div className="passport-map-shell" aria-label="Personal riding passport map">
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>
      {tileError && (
        <div className="notice notice-warn" style={{ marginTop: '0.5rem' }}>
          Map tiles could not be loaded right now. Your completed route lines and regional history below remain available.
        </div>
      )}
    </div>
  );
}

type BackendStatus = 'demo' | 'loading' | 'supported' | 'unsupported' | 'error';

interface PendingUndoState {
  completion: RouteCompletion;
  checkins: PassportCheckin[];
  hadPendingCopy: boolean;
}

export function Passport() {
  const {
    state,
    activeUser,
    distanceUnit,
    theme,
    moderation,
    notify,
    toggleCompletion,
    removeCompletion,
  } = useApp();

  const userId = activeUser?.id ?? null;

  // Monotonic session epoch guards all async handlers against cross-account or stale-session leaks.
  const activeUserIdRef = useRef<string | null>(userId);
  const prevUserIdRef = useRef<string | null>(userId);
  const sessionEpochRef = useRef<number>(0);
  if (prevUserIdRef.current !== userId) {
    prevUserIdRef.current = userId;
    activeUserIdRef.current = userId;
    sessionEpochRef.current += 1;
  }

  const isCurrentSession = (epoch: number, expectedUserId: string): boolean =>
    sessionEpochRef.current === epoch && activeUserIdRef.current === expectedUserId;

  // Owner-scoped check-ins (live Supabase when migrated; strictly in-memory only in demo mode).
  const [checkins, setCheckins] = useState<PassportCheckin[]>([]);
  const [backendStatus, setBackendStatus] = useState<BackendStatus>(live ? 'loading' : 'demo');
  const [loadingCheckins, setLoadingCheckins] = useState<boolean>(false);
  const [loadAttempt, setLoadAttempt] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [shareNotice, setShareNotice] = useState<string | null>(null);

  // Post-ride check-in composer state (always saved privately; moderation copy is explicit opt-in).
  const [editingCompletionId, setEditingCompletionId] = useState<string | null>(null);
  const [accuracyRating, setAccuracyRating] = useState<1 | 2 | 3 | 4 | 5 | null>(null);
  const [perceivedDifficulty, setPerceivedDifficulty] = useState<PerceivedDifficulty | null>(null);
  const [conditionsSummary, setConditionsSummary] = useState('');
  const [conditionsTags, setConditionsTags] = useState<PassportConditionTag[]>([]);
  const [photoUrl, setPhotoUrl] = useState('');
  const [shareViaModeration, setShareViaModeration] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Soft undo buffer so removing a completion can be reversed immediately
  const [hiddenCompletionIds, setHiddenCompletionIds] = useState<string[]>([]);
  const [undoBanner, setUndoBanner] = useState<PendingUndoState | null>(null);
  const [undoingCompletionId, setUndoingCompletionId] = useState<string | null>(null);
  const [restoringUndo, setRestoringUndo] = useState<boolean>(false);
  const undoTimerRef = useRef<number | null>(null);

  const liveBackendReady = live && backendStatus === 'supported' && db !== null;
  const canShareViaModeration = canSubmitCheckinToModeration(moderation, liveBackendReady);

  // Reset ALL local state immediately on rider change, sign-out, or unmount (zero cross-account leaks).
  useEffect(() => {
    activeUserIdRef.current = userId;
    sessionEpochRef.current += 1;

    setCheckins([]);
    setEditingCompletionId(null);
    setAccuracyRating(null);
    setPerceivedDifficulty(null);
    setConditionsSummary('');
    setConditionsTags([]);
    setPhotoUrl('');
    setShareViaModeration(false);
    setFormError(null);
    setError(null);
    setShareNotice(null);
    setSaving(false);
    setUndoingCompletionId(null);
    setRestoringUndo(false);
    setHiddenCompletionIds([]);
    setUndoBanner(null);
    setLoadAttempt(0);
    setBackendStatus(live && userId ? 'loading' : 'demo');
    setLoadingCheckins(false);
    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    return () => {
      sessionEpochRef.current += 1;
      if (undoTimerRef.current !== null) {
        window.clearTimeout(undoTimerRef.current);
        undoTimerRef.current = null;
      }
    };
  }, [userId]);

  // Load owner check-ins from Supabase in live mode (supports manual retry via loadAttempt).
  useEffect(() => {
    if (!userId) {
      setBackendStatus(live ? 'loading' : 'demo');
      setLoadingCheckins(false);
      return;
    }

    if (!live || !db) {
      setBackendStatus('demo');
      setLoadingCheckins(false);
      return;
    }

    const actingEpoch = sessionEpochRef.current;
    const actingUserId = userId;
    let active = true;
    setLoadingCheckins(true);
    setBackendStatus('loading');
    setError(null);

    loadOwnerPassportCheckins(db, actingUserId)
      .then((res) => {
        if (!active || !isCurrentSession(actingEpoch, actingUserId)) return;
        if (!res.supported) {
          setBackendStatus('unsupported');
          setCheckins([]);
          return;
        }
        if (res.error) {
          setBackendStatus('error');
          setCheckins([]);
          setError(res.error);
          return;
        }
        setBackendStatus('supported');
        setCheckins(res.checkins.filter((c) => c.userId === actingUserId));
      })
      .catch((err: unknown) => {
        if (!active || !isCurrentSession(actingEpoch, actingUserId)) return;
        setBackendStatus('error');
        setCheckins([]);
        setError(
          err instanceof Error && err.message
            ? err.message
            : 'Could not load Riding Passport check-ins.',
        );
      })
      .finally(() => {
        if (active && isCurrentSession(actingEpoch, actingUserId)) {
          setLoadingCheckins(false);
        }
      });

    return () => {
      active = false;
    };
  }, [userId, loadAttempt]);

  // Never keep moderation consent armed if moderation status or backend support becomes ineligible.
  useEffect(() => {
    if (!canShareViaModeration) {
      setShareViaModeration(false);
    }
  }, [canShareViaModeration]);

  const ownerCheckins = useMemo(
    () => (userId ? checkins.filter((c) => c.userId === userId) : []),
    [checkins, userId],
  );

  const visibleCompletions = useMemo(
    () =>
      state.completions.filter(
        (c) => c.userId === userId && !hiddenCompletionIds.includes(c.id),
      ),
    [state.completions, userId, hiddenCompletionIds],
  );

  const summary = useMemo(
    () => buildPassportSummary(userId, visibleCompletions, state.routes, ownerCheckins, distanceUnit),
    [userId, visibleCompletions, state.routes, ownerCheckins, distanceUnit],
  );
  const {
    visibleItems: visibleHistory,
    hasMore: historyHasMore,
    showMore: showMoreHistory,
  } = useVisibleItems(summary.history, userId);

  const earnedCount = summary.achievements.filter((a) => a.earned).length;
  const maxRegionCount = Math.max(1, ...summary.regions.map((r) => r.count));

  if (!activeUser || !userId) {
    return (
      <section className="passport-shell" aria-label="Riding Passport">
        <div className="panel" style={{ textAlign: 'center', padding: '2rem 1rem', display: 'grid', gap: '0.6rem', justifyItems: 'center' }}>
          <Compass size={26} color="var(--course)" aria-hidden="true" />
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Riding Passport</h2>
          <p style={{ margin: 0, color: 'var(--ink-muted)', maxWidth: '44ch' }}>
            Sign in to view your private riding history, mileage, regions, map, achievements, and optional post-ride check-ins.
          </p>
        </div>
      </section>
    );
  }

  const openCheckinForm = (completionId: string, existing: PassportCheckin | null) => {
    setEditingCompletionId(completionId);
    setAccuracyRating(existing?.accuracyRating ?? null);
    setPerceivedDifficulty(existing?.perceivedDifficulty ?? null);
    setConditionsSummary(existing?.conditionsSummary ?? '');
    setConditionsTags(existing?.conditionsTags ?? []);
    setPhotoUrl(existing?.photoUrl ?? '');
    setShareViaModeration(false);
    setFormError(null);
  };

  const closeCheckinForm = () => {
    setEditingCompletionId(null);
    setShareViaModeration(false);
    setFormError(null);
  };

  const toggleConditionTag = (tag: PassportConditionTag) => {
    setConditionsTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  };

  const handleSaveCheckin = async (e: React.FormEvent, routeId: string, completionId: string, existing: PassportCheckin | null) => {
    e.preventDefault();
    if (saving || loadingCheckins) return;
    setFormError(null);
    setShareNotice(null);

    const validated = validatePassportCheckinInput({
      accuracyRating,
      perceivedDifficulty,
      conditionsSummary,
      conditionsTags,
      photoUrl: photoUrl.trim() || null,
      visibility: 'private',
    });

    if (!validated.ok) {
      setFormError(validated.error);
      return;
    }

    if (validated.value.photoUrl && !isValidCheckinPhotoUrl(validated.value.photoUrl)) {
      setFormError('Photo URL must be HTTP(S) or valid uploaded image data.');
      return;
    }

    if (live) {
      if (!db || backendStatus !== 'supported') {
        setFormError(
          backendStatus === 'unsupported'
            ? 'Apply migration 20261224000400_trips_and_passport.sql to save check-ins online.'
            : backendStatus === 'loading'
              ? 'Check-ins are still loading. Please wait a moment and try again.'
              : 'Check-ins could not be loaded from the server. Retry loading before saving.',
        );
        return;
      }

      const actingEpoch = sessionEpochRef.current;
      const actingUserId = userId;
      const requestedShare = canShareViaModeration && shareViaModeration;
      const safeExistingId = existing && existing.userId === actingUserId ? existing.id : null;

      setSaving(true);
      try {
        const res = await saveOwnerPassportCheckin({
          client: db,
          userId: actingUserId,
          routeId,
          completionId,
          existingId: safeExistingId,
          input: validated.value,
          moderation,
          shareViaModeration: requestedShare,
        });
        if (!isCurrentSession(actingEpoch, actingUserId)) return;
        if (!res.ok) {
          if (!res.supported) setBackendStatus('unsupported');
          setFormError(res.error);
          return;
        }
        setCheckins((prev) => [
          res.checkin,
          ...prev.filter((c) => c.id !== res.checkin.id && c.userId === actingUserId),
        ]);
        const feedback = formatPassportSaveFeedback(res, requestedShare);
        if (feedback.warning) {
          setShareNotice(feedback.warning);
        }
        notify(feedback.toast);
        closeCheckinForm();
      } catch (err: unknown) {
        if (!isCurrentSession(actingEpoch, actingUserId)) return;
        setFormError(err instanceof Error && err.message ? err.message : 'Could not save check-in.');
      } finally {
        if (isCurrentSession(actingEpoch, actingUserId)) {
          setSaving(false);
        }
      }
      return;
    }

    // Demo mode only: strictly in-memory, private, owner-scoped.
    const now = new Date().toISOString();
    const ownExisting = existing && existing.userId === userId ? existing : null;
    const nextCheckin: PassportCheckin = {
      id: ownExisting ? ownExisting.id : `chk-${Date.now()}`,
      userId,
      routeId,
      completionId,
      accuracyRating: validated.value.accuracyRating,
      perceivedDifficulty: validated.value.perceivedDifficulty,
      conditionsSummary: validated.value.conditionsSummary,
      conditionsTags: validated.value.conditionsTags,
      photoUrl: validated.value.photoUrl,
      visibility: 'private',
      moderationStatus: 'not_submitted',
      pendingSubmissionId: null,
      createdAt: ownExisting ? ownExisting.createdAt : now,
      updatedAt: now,
    };
    setCheckins((prev) => [nextCheckin, ...prev.filter((c) => c.id !== nextCheckin.id && c.userId === userId)]);
    notify('Private check-in saved in memory for this session.');
    closeCheckinForm();
  };

  const handleUndoCompletionClick = async (completion: RouteCompletion) => {
    if (undoingCompletionId || restoringUndo) return;
    if (!canUndoCompletion(completion, userId)) return;
    const result = applyUndoCompletion(
      state.completions,
      ownerCheckins,
      completion.id,
      userId,
    );
    if (!result.removedCompletion) return;

    const hadPendingCopy = result.removedCheckins.some(
      (c) => Boolean(c.pendingSubmissionId && c.pendingSubmissionId.trim()),
    );

    setError(null);
    setShareNotice(null);

    if (live) {
      if (!db) {
        setError('Backend unavailable. Completion was not removed.');
        return;
      }
      if (backendStatus === 'loading' || backendStatus === 'error') {
        setError('Wait for Riding Passport check-ins to finish loading before undoing a completion.');
        return;
      }

      const actingEpoch = sessionEpochRef.current;
      const actingUserId = userId;
      const deletedCheckinIds: string[] = [];

      setUndoingCompletionId(completion.id);
      try {
        for (const removedCheckin of result.removedCheckins) {
          if (backendStatus !== 'supported') {
            setError('Online check-ins are unavailable. Completion was kept.');
            return;
          }
          const delRes = await deleteOwnerPassportCheckin(db, actingUserId, removedCheckin.id);
          if (!isCurrentSession(actingEpoch, actingUserId)) return;
          if (!delRes.ok) {
            if (!delRes.supported) setBackendStatus('unsupported');
            if (deletedCheckinIds.length > 0) {
              setCheckins((prev) => prev.filter((c) => !deletedCheckinIds.includes(c.id)));
            }
            setError(delRes.error || 'Could not remove linked check-in. Ride completion was kept.');
            return;
          }
          deletedCheckinIds.push(removedCheckin.id);
        }

        if (deletedCheckinIds.length > 0) {
          setCheckins((prev) => prev.filter((c) => !deletedCheckinIds.includes(c.id)));
        }

        const removedOk = await removeCompletion(completion.id);
        if (!isCurrentSession(actingEpoch, actingUserId)) return;
        if (removedOk === false) {
          setError(
            deletedCheckinIds.length > 0
              ? 'Linked check-in was removed, but removing the ride completion failed. Please try again.'
              : 'Could not remove the ride completion. Please try again.',
          );
          return;
        }

        if (editingCompletionId === completion.id) {
          closeCheckinForm();
        }
        setHiddenCompletionIds((prev) => [...prev, completion.id]);
        setUndoBanner({
          completion: result.removedCompletion,
          checkins: result.removedCheckins,
          hadPendingCopy,
        });

        if (undoTimerRef.current !== null) {
          window.clearTimeout(undoTimerRef.current);
        }
        undoTimerRef.current = window.setTimeout(() => {
          if (!isCurrentSession(actingEpoch, actingUserId)) return;
          setUndoBanner(null);
          undoTimerRef.current = null;
        }, 8000);
      } catch (err: unknown) {
        if (!isCurrentSession(actingEpoch, actingUserId)) return;
        if (deletedCheckinIds.length > 0) {
          setCheckins((prev) => prev.filter((c) => !deletedCheckinIds.includes(c.id)));
        }
        setError(err instanceof Error && err.message ? err.message : 'Could not remove completion.');
      } finally {
        if (isCurrentSession(actingEpoch, actingUserId)) {
          setUndoingCompletionId(null);
        }
      }
      return;
    }

    // Demo mode only: keep in-memory state consistent with AppStore.
    if (editingCompletionId === completion.id) {
      closeCheckinForm();
    }
    setHiddenCompletionIds((prev) => [...prev, completion.id]);
    setCheckins(result.nextCheckins);
    setUndoBanner({
      completion: result.removedCompletion,
      checkins: result.removedCheckins,
      hadPendingCopy,
    });

    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
    }
    undoTimerRef.current = window.setTimeout(() => {
      setUndoBanner(null);
      undoTimerRef.current = null;
    }, 8000);

    await removeCompletion(completion.id);
  };

  const handleRestoreUndo = async () => {
    if (!undoBanner || restoringUndo) return;
    const restored = undoBanner;
    const actingEpoch = sessionEpochRef.current;
    const actingUserId = userId;

    if (undoTimerRef.current !== null) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    if (live) {
      if (!db) {
        setError('Backend unavailable. Completion was not restored.');
        return;
      }

      setRestoringUndo(true);
      setError(null);
      try {
        const stillPresent = state.completions.some(
          (c) => c.routeId === restored.completion.routeId && c.userId === actingUserId,
        );
        if (!stillPresent) {
          const restoredOk = await toggleCompletion(restored.completion.routeId, restored.completion.note);
          if (!isCurrentSession(actingEpoch, actingUserId)) return;
          if (restoredOk === false) {
            setError('Could not restore the ride completion. Please try again.');
            return;
          }
        }

        setHiddenCompletionIds((prev) => prev.filter((id) => id !== restored.completion.id));

        const restoredCheckins: PassportCheckin[] = [];
        let failedCheckinCount = 0;

        for (const oldCheckin of restored.checkins) {
          if (backendStatus !== 'supported') {
            failedCheckinCount += 1;
            continue;
          }
          const validated = validatePassportCheckinInput({
            accuracyRating: oldCheckin.accuracyRating,
            perceivedDifficulty: oldCheckin.perceivedDifficulty,
            conditionsSummary: oldCheckin.conditionsSummary,
            conditionsTags: oldCheckin.conditionsTags,
            photoUrl: oldCheckin.photoUrl,
            visibility: 'private',
          });
          if (!validated.ok) {
            failedCheckinCount += 1;
            continue;
          }
          const saveRes = await saveOwnerPassportCheckin({
            client: db,
            userId: actingUserId,
            routeId: oldCheckin.routeId,
            completionId: null,
            existingId: null,
            input: validated.value,
            moderation,
            shareViaModeration: false,
          });
          if (!isCurrentSession(actingEpoch, actingUserId)) return;
          if (saveRes.ok) {
            restoredCheckins.push(saveRes.checkin);
          } else {
            failedCheckinCount += 1;
          }
        }

        if (restoredCheckins.length > 0) {
          setCheckins((prev) => [...restoredCheckins, ...prev.filter((c) => c.userId === actingUserId)]);
        }
        setUndoBanner(null);

        if (failedCheckinCount > 0) {
          setShareNotice(
            'Completion restored, but one or more check-in notes could not be re-saved online. Re-enter them if needed.',
          );
          notify('Completion restored (check-in note could not be re-saved).');
        } else {
          notify('Completion restored.');
        }
      } catch (err: unknown) {
        if (!isCurrentSession(actingEpoch, actingUserId)) return;
        setError(err instanceof Error && err.message ? err.message : 'Could not restore the ride completion.');
      } finally {
        if (isCurrentSession(actingEpoch, actingUserId)) {
          setRestoringUndo(false);
        }
      }
      return;
    }

    // Demo mode only
    setUndoBanner(null);
    setHiddenCompletionIds((prev) => prev.filter((id) => id !== restored.completion.id));
    setCheckins((prev) => [...restored.checkins, ...prev.filter((c) => c.userId === userId)]);

    const stillPresent = state.completions.some(
      (c) => c.routeId === restored.completion.routeId && c.userId === userId,
    );
    if (!stillPresent) {
      await toggleCompletion(restored.completion.routeId, restored.completion.note);
    }
    notify('Completion restored.');
  };

  return (
    <section className="passport-shell" aria-label="Riding Passport">
      <div className="section-header" style={{ marginBottom: 0 }}>
        <div>
          <h2 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Compass size={22} color="var(--course)" aria-hidden="true" />
            Riding Passport
          </h2>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
            Private personal history, mileage, regions, map, and achievements. Optional public feedback goes through moderation before appearing to others.
          </p>
        </div>
        <span className="passport-status-pill private">
          <Lock size={11} aria-hidden="true" />
          Private by default
        </span>
      </div>

      {live && backendStatus === 'unsupported' && (
        <div className="notice notice-warn">
          Online check-ins require migration <code>20261224000400_trips_and_passport.sql</code>. Saving check-ins is disabled until the migration is applied.
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="notice notice-warn"
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}
        >
          <span>{error}</span>
          {live && backendStatus === 'error' && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setLoadAttempt((n) => n + 1)}
              disabled={loadingCheckins}
            >
              Retry
            </button>
          )}
        </div>
      )}

      {shareNotice && (
        <div
          role="status"
          className="notice notice-warn"
          style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}
        >
          <span>{shareNotice}</span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShareNotice(null)}>
            Dismiss
          </button>
        </div>
      )}

      {undoBanner && (
        <div role="status" className="notice notice-ok" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}>
          <span>
            Removed ride from your passport history.
            {undoBanner.hadPendingCopy && ' Any copy already queued for moderation remains in My submissions.'}
          </span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void handleRestoreUndo()}
            disabled={restoringUndo}
          >
            <RotateCcw size={13} aria-hidden="true" />
            {restoringUndo ? 'Restoring…' : 'Restore ride'}
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="trip-kpi-strip" aria-label="Passport summary statistics">
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{summary.totalRides}</div>
          <div className="trip-kpi-label">Rides logged</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{formatDistance(summary.totalDistanceKm, distanceUnit, 0)}</div>
          <div className="trip-kpi-label">Total distance</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{formatElevation(summary.totalElevationGainFt, distanceUnit)}</div>
          <div className="trip-kpi-label">Total climb</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{formatDuration(summary.totalDurationMinutes)}</div>
          <div className="trip-kpi-label">Est. saddle time</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">{summary.regions.length}</div>
          <div className="trip-kpi-label">Regions</div>
        </div>
        <div className="trip-kpi-cell">
          <div className="trip-kpi-value tabular">
            {earnedCount}/{summary.achievements.length}
          </div>
          <div className="trip-kpi-label">Achievements</div>
        </div>
      </div>

      {/* Map + Regions */}
      <div className="passport-grid">
        <div className="panel" style={{ display: 'grid', gap: '0.75rem' }}>
          <h3 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <MapPin size={18} color="var(--course)" aria-hidden="true" />
            Completed rides map
          </h3>
          {summary.mapTracks.length > 0 ? (
            <PassportMap tracks={summary.mapTracks} theme={theme} />
          ) : (
            <p style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.9rem' }}>
              Mark any route completed to plot it on your personal passport map.
            </p>
          )}
        </div>

        <div className="panel" style={{ display: 'grid', gap: '0.85rem' }}>
          <h3 className="panel-title" style={{ marginBottom: 0 }}>Regions ridden</h3>
          {summary.regions.length > 0 ? (
            <div className="passport-region-list">
              {summary.regions.map((region) => (
                <div key={region.name} className="passport-region-row">
                  <div className="passport-region-head tabular">
                    <strong>{normalizeDisplayText(region.name)}</strong>
                    <span style={{ color: 'var(--ink-muted)' }}>
                      {region.count} ride{region.count === 1 ? '' : 's'} · {formatDistance(region.distanceKm, distanceUnit, 0)}
                    </span>
                  </div>
                  <div className="passport-bar-track" aria-hidden="true">
                    <div
                      className="passport-bar-fill"
                      style={{ width: `${Math.max(8, Math.round((region.count / maxRegionCount) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.9rem' }}>
              No regions logged yet. Completed rides automatically group by region here.
            </p>
          )}
        </div>
      </div>

      {/* Achievements */}
      <div className="panel" style={{ display: 'grid', gap: '0.9rem' }}>
        <h3 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Award size={18} color="var(--course)" aria-hidden="true" />
          Achievements ({earnedCount}/{summary.achievements.length})
        </h3>
        <div className="passport-achievements-grid">
          {summary.achievements.map((badge) => {
            const pct = Math.min(100, Math.round((badge.progress / Math.max(1, badge.target)) * 100));
            return (
              <div
                key={badge.id}
                className={`passport-badge-card${badge.earned ? ' earned' : ''}`}
              >
                <div className="passport-badge-head">
                  <span className="passport-badge-title">{badge.title}</span>
                  <span className={`passport-status-pill${badge.earned ? ' ok' : ''}`}>
                    {badge.earned ? (
                      <>
                        <Check size={10} aria-hidden="true" />
                        Earned
                      </>
                    ) : (
                      `${badge.progress}/${badge.target}`
                    )}
                  </span>
                </div>
                <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                  {badge.description}
                </p>
                <div className="passport-bar-track" aria-hidden="true">
                  <div className="passport-bar-fill" style={{ width: `${pct}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Personal history + post-ride check-in prompts */}
      <div className="panel" style={{ display: 'grid', gap: '0.85rem' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
          <h3 className="panel-title" style={{ marginBottom: 0 }}>
            Personal log &amp; post-ride check-ins ({summary.history.length})
          </h3>
          {loadingCheckins && (
            <span style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }} role="status">
              Loading check-ins…
            </span>
          )}
        </div>

        {summary.history.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.9rem' }}>
            Your passport log is empty. Complete a ride from any route detail page to earn stamps and optionally note route accuracy, difficulty, conditions, and photos.
          </p>
        ) : (
          <>
            <div>
              {visibleHistory.map(({ completion, route, checkin }) => {
              const isEditing = editingCompletionId === completion.id;
              return (
                <article key={completion.id} className="passport-history-item">
                  <div className="passport-history-head">
                    <div style={{ minWidth: 0 }}>
                      {route ? (
                        <Link to={`/routes/${route.id}`} className="trip-ride-link">
                          RTE {route.stageNumber}: {normalizeDisplayText(route.title)}
                        </Link>
                      ) : (
                        <strong>Unavailable route</strong>
                      )}
                      <div className="trip-ride-meta tabular">
                        <span>{formatDateShort(completion.completedAt)}</span>
                        {route && <span>{formatDistance(route.distanceKm, distanceUnit)}</span>}
                        {route?.region && <span>{normalizeDisplayText(route.region)}</span>}
                        {checkin?.accuracyRating && <span>Accuracy {checkin.accuracyRating}/5</span>}
                        {checkin?.perceivedDifficulty && <span>Felt {checkin.perceivedDifficulty}</span>}
                      </div>
                      {checkin && (() => {
                        const shareStatus = describeCheckinShareStatus(checkin);
                        return (
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginTop: '0.35rem', alignItems: 'center' }}>
                            <span className="passport-status-pill private">
                              <Lock size={10} aria-hidden="true" />
                              Private
                            </span>
                            {shareStatus && (
                              <span
                                className={`passport-status-pill${shareStatus.tone === 'pending' ? ' pending' : shareStatus.tone === 'ok' ? ' ok' : ''}`}
                              >
                                {shareStatus.tone === 'ok' ? (
                                  <Check size={10} aria-hidden="true" />
                                ) : (
                                  <ShieldCheck size={10} aria-hidden="true" />
                                )}
                                {shareStatus.label}
                              </span>
                            )}
                            {checkin.conditionsTags.map((tag) => (
                              <span key={tag} className="tag-chip">
                                {PASSPORT_CONDITION_OPTIONS.find((o) => o.value === tag)?.label ?? tag}
                              </span>
                            ))}
                          </div>
                        );
                      })()}
                      {checkin?.conditionsSummary && (
                        <p style={{ margin: '0.35rem 0 0', fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
                          {checkin.conditionsSummary}
                        </p>
                      )}
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                      {route && (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() =>
                            isEditing ? closeCheckinForm() : openCheckinForm(completion.id, checkin)
                          }
                        >
                          {isEditing ? 'Close' : checkin ? 'Edit check-in' : 'Add check-in'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => void handleUndoCompletionClick(completion)}
                        disabled={
                          undoingCompletionId === completion.id ||
                          restoringUndo ||
                          (live && loadingCheckins)
                        }
                        aria-label={`Undo completion for ${route ? route.title : 'ride'}`}
                      >
                        <Undo2 size={13} aria-hidden="true" />
                        {undoingCompletionId === completion.id ? 'Removing…' : 'Undo'}
                      </button>
                    </div>
                  </div>

                  {isEditing && route && (
                    <form
                      className="passport-checkin-form"
                      onSubmit={(e) => void handleSaveCheckin(e, route.id, completion.id, checkin)}
                    >
                      <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
                        Optional post-ride report for <strong>{normalizeDisplayText(route.title)}</strong>. Leave fields blank if you only want a stamp.
                      </div>

                      {formError && (
                        <div role="alert" className="notice notice-warn">
                          {formError}
                        </div>
                      )}

                      <div className="trip-settings-grid">
                        <div className="field">
                          <label>Route accuracy (optional)</label>
                          <div className="passport-rating-row" role="group" aria-label="Route accuracy rating">
                            {[1, 2, 3, 4, 5].map((num) => (
                              <button
                                key={num}
                                type="button"
                                className={`btn btn-sm ${accuracyRating === num ? 'btn-primary' : 'btn-secondary'}`}
                                onClick={() =>
                                  setAccuracyRating(accuracyRating === num ? null : (num as 1 | 2 | 3 | 4 | 5))
                                }
                                aria-pressed={accuracyRating === num}
                              >
                                {num}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="field">
                          <label htmlFor={`diff-${completion.id}`}>Perceived difficulty</label>
                          <select
                            id={`diff-${completion.id}`}
                            className="select"
                            value={perceivedDifficulty ?? ''}
                            onChange={(e) => {
                              const val = e.target.value;
                              setPerceivedDifficulty(
                                val === 'Moderate' || val === 'Technical' || val === 'Backcountry'
                                  ? val
                                  : null,
                              );
                            }}
                          >
                            <option value="">Not specified</option>
                            <option value="Moderate">Moderate</option>
                            <option value="Technical">Technical</option>
                            <option value="Backcountry">Backcountry</option>
                          </select>
                        </div>
                      </div>

                      <div className="field">
                        <label>Conditions encountered</label>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                          {PASSPORT_CONDITION_OPTIONS.map((opt) => {
                            const active = conditionsTags.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                className={`tag-chip${active ? ' active' : ''}`}
                                onClick={() => toggleConditionTag(opt.value)}
                                aria-pressed={active}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="field">
                        <label htmlFor={`cond-${completion.id}`}>Conditions note (max 500 chars)</label>
                        <textarea
                          id={`cond-${completion.id}`}
                          className="textarea"
                          rows={2}
                          maxLength={500}
                          value={conditionsSummary}
                          onChange={(e) => setConditionsSummary(e.target.value)}
                          placeholder="Road washouts, loose gravel turns, shade, traffic, or accuracy corrections..."
                        />
                      </div>

                      <div className="field">
                        <label htmlFor={`photo-${completion.id}`}>Optional photo URL (HTTPS)</label>
                        <input
                          id={`photo-${completion.id}`}
                          className="input"
                          type="url"
                          value={photoUrl}
                          onChange={(e) => setPhotoUrl(e.target.value)}
                          placeholder="https://..."
                        />
                      </div>

                      <div className="field">
                        <label>Privacy &amp; moderation</label>
                        <small style={{ color: 'var(--ink-muted)' }}>
                          This check-in is saved privately to your Riding Passport and is never published directly.
                        </small>
                        {canShareViaModeration ? (
                          <label style={{ display: 'inline-flex', alignItems: 'flex-start', gap: '0.45rem', cursor: 'pointer', marginTop: '0.35rem' }}>
                            <input
                              type="checkbox"
                              checked={shareViaModeration}
                              onChange={(e) => setShareViaModeration(e.target.checked)}
                            />
                            <span style={{ fontSize: '0.84rem' }}>
                              Also send a separate copy for public moderation. Review queued items in{' '}
                              <Link to="/submissions" className="trip-ride-link" style={{ fontSize: 'inherit' }}>
                                My submissions
                              </Link>
                              . Do not include private details you do not want reviewed or published.
                            </span>
                          </label>
                        ) : (
                          <small style={{ color: 'var(--ink-dim)', marginTop: '0.25rem' }}>
                            {!live
                              ? 'Demo mode keeps check-ins private in memory for this session.'
                              : backendStatus !== 'supported'
                                ? 'Online check-in persistence must be enabled before copying feedback to moderation.'
                                : moderation.isTrusted
                                  ? 'As a trusted contributor, share public notes or photos directly from the route detail page.'
                                  : 'Public moderation is not enabled on this server.'}
                          </small>
                        )}
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', justifyContent: 'flex-end' }}>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={closeCheckinForm} disabled={saving}>
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="btn btn-primary btn-sm"
                          disabled={saving || loadingCheckins || (live && backendStatus !== 'supported')}
                        >
                          {saving ? 'Saving…' : 'Save private check-in'}
                        </button>
                      </div>
                    </form>
                  )}
                </article>
              );
            })}
            </div>
            {historyHasMore && (
              <MoreButton
                onClick={showMoreHistory}
                ariaLabel="Show more personal log entries"
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}
