import type { RouteActivityInfo, RouteItem } from '../types.ts';
import type { DigestPrefs } from './riderPrefs.ts';
import {
  filterUnsupersededDigestConditions,
  type PublicDigestCondition,
  type PublicTrackEvidence,
} from './rideDigestBackend.ts';
import { CONDITION_CATEGORY_LABELS } from './routeConditions.ts';
import { normalizeVerificationDate } from './routeConfidence.ts';

export type DigestEventKind = 'closure' | 'safety' | 'condition' | 'track_update';
export type DigestSeverity = 'high' | 'medium' | 'info';

export interface DigestEvent {
  id: string;
  routeId: string;
  routeTitle: string;
  kind: DigestEventKind;
  severity: DigestSeverity;
  timestamp: string;
  title: string;
  summary: string;
  href: string;
  isRead: boolean;
  source: 'Favorites' | 'My list' | 'Favorites & My list';
}

export interface DigestResult {
  enabled: boolean;
  events: DigestEvent[];
  unreadCount: number;
  mutedCount: number;
  trackedRouteCount: number;
}

function parseTimeMs(iso?: string | null): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function describeConditionEvent(
  cond: PublicDigestCondition,
  routeTitle: string,
): { kind: DigestEventKind; severity: DigestSeverity; title: string; summary: string } {
  const categoryLabel = CONDITION_CATEGORY_LABELS[cond.category] ?? 'Condition';
  const isOfficial = cond.sourceType === 'official_restriction';
  const expiryDay = cond.expiresAt.slice(0, 10);
  const expiresSuffix = expiryDay ? ` Expires ${expiryDay}.` : '';

  if (cond.severity === 'closure') {
    return {
      kind: 'closure',
      severity: 'high',
      title: `${isOfficial ? 'Official closure' : 'Community closure report'} · ${routeTitle}`,
      summary: `Active ${isOfficial ? 'official restriction' : 'community observation'} (${categoryLabel.toLowerCase()}) on this saved route.${expiresSuffix}`,
    };
  }

  if (cond.severity === 'hazard') {
    return {
      kind: 'safety',
      severity: 'high',
      title: `${isOfficial ? 'Official hazard notice' : 'Community hazard'} (${categoryLabel}) · ${routeTitle}`,
      summary: `Active ${isOfficial ? 'official restriction' : 'community observation'} flagged as a hazard.${expiresSuffix}`,
    };
  }

  if (cond.severity === 'clear') {
    return {
      kind: 'condition',
      severity: 'info',
      title: `${isOfficial ? 'Official clear notice' : 'Clear / open report'} · ${routeTitle}`,
      summary: `Active ${isOfficial ? 'official notice' : 'community observation'} reporting clear conditions.${expiresSuffix}`,
    };
  }

  return {
    kind: 'condition',
    severity: cond.severity === 'info' ? 'info' : 'medium',
    title: `${isOfficial ? 'Official notice' : 'Condition report'} (${categoryLabel}) · ${routeTitle}`,
    summary: `Active ${isOfficial ? 'official notice' : 'community observation'} (${cond.severity}) on this saved route.${expiresSuffix}`,
  };
}

/**
 * Builds the opt-in RM-204 digest of material changes to Favorites and My List.
 *
 * Privacy & evidence invariants:
 * - Returns an empty event list whenever digest.enabled is false.
 * - NEVER accepts or reads private state.reports (own route_reports), queue notes,
 *   completion notes, moderation notes, comment text, or raw free-text details.
 * - Condition events come exclusively from active, non-expired, unsuperseded
 *   public.route_conditions projections.
 * - Track update events come exclusively from explicit track evidence
 *   (verified_track or gpx_import), NEVER from generic route.updatedAt saves
 *   or activityMap 'updated'/'save' entries.
 * - Deduplicates events deterministically by event ID.
 */
export function buildSavedRideDigest(input: {
  routes: RouteItem[];
  favoriteIds: string[];
  queueRouteIds: string[];
  conditions?: PublicDigestCondition[];
  trackEvidence?: PublicTrackEvidence[];
  activityMap: Record<string, RouteActivityInfo>;
  digestPrefs: DigestPrefs;
  nowMs?: number;
}): DigestResult {
  const favSet = new Set(
    input.favoriteIds
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter(Boolean),
  );
  const queueSet = new Set(
    input.queueRouteIds
      .filter((id): id is string => typeof id === 'string')
      .map((id) => id.trim())
      .filter(Boolean),
  );
  const mutedSet = new Set(input.digestPrefs.mutedRouteIds);
  const readSet = new Set(input.digestPrefs.readEventIds);

  const trackedIds = new Set<string>([...favSet, ...queueSet]);
  const mutedTrackedCount = Array.from(trackedIds).filter((id) => mutedSet.has(id)).length;

  if (!input.digestPrefs.enabled) {
    return {
      enabled: false,
      events: [],
      unreadCount: 0,
      mutedCount: mutedTrackedCount,
      trackedRouteCount: trackedIds.size,
    };
  }

  const nowMs = input.nowMs ?? Date.now();
  const routeById = new Map<string, RouteItem>();
  for (const route of input.routes) {
    if (route?.id && !routeById.has(route.id)) {
      routeById.set(route.id, route);
    }
  }

  const sourceLabel = (routeId: string): DigestEvent['source'] => {
    const inFav = favSet.has(routeId);
    const inQueue = queueSet.has(routeId);
    if (inFav && inQueue) return 'Favorites & My list';
    if (inQueue) return 'My list';
    return 'Favorites';
  };

  const eventMap = new Map<string, DigestEvent>();
  const lastReadMs = parseTimeMs(input.digestPrefs.lastCheckedAt ?? undefined);
  const addEvent = (evt: Omit<DigestEvent, 'isRead'>) => {
    if (eventMap.has(evt.id)) return;
    // Earlier clients stored one read marker per activity day or track minute.
    const legacyLength = evt.id.startsWith('activity:') ? 10 : evt.id.startsWith('track:') ? 16 : 0;
    const legacyRead = legacyLength > 0 && readSet.has(evt.id.slice(0, evt.id.length - evt.timestamp.length + legacyLength)) &&
      (!lastReadMs || parseTimeMs(evt.timestamp) <= lastReadMs);
    eventMap.set(evt.id, {
      ...evt,
      isRead: readSet.has(evt.id) || legacyRead,
    });
  };

  // 1. Approved active non-expired public route_conditions (structured fields only).
  //    Pass eligible tracked conditions (including resolved/expired supersession
  //    records) to filterUnsupersededDigestConditions with nowMs so newer public
  //    corrections suppress older active notices without ever displaying history,
  //    pending, rejected, expired, or future-dated entries.
  const activeFreshConditions = filterUnsupersededDigestConditions(
    (input.conditions ?? []).filter((cond) => {
      if (!cond?.id || !cond.routeId) return false;
      return trackedIds.has(cond.routeId) && !mutedSet.has(cond.routeId);
    }),
    { nowMs },
  );

  for (const cond of activeFreshConditions) {
    const route = routeById.get(cond.routeId);
    if (!route) continue;
    const routeTitle = route.shortTitle || route.title;
    const desc = describeConditionEvent(cond, routeTitle);
    const eventId = `condition:${cond.routeId}:${cond.id}`;
    addEvent({
      id: eventId,
      routeId: route.id,
      routeTitle,
      kind: desc.kind,
      severity: desc.severity,
      timestamp: cond.reportedAt,
      title: desc.title,
      summary: desc.summary,
      href: `/routes/${route.id}#conditions`,
      source: sourceLabel(route.id),
    });
  }

  // 2. Real track/geometry evidence ONLY (recorded verification timestamp or GPX import
  //    newer than creation, strictly validated against future/rollover dates).
  //    Generic route.updatedAt saves are intentionally ignored because save_stage stamps them
  //    even for metadata/typo edits that do not alter the track.
  for (const ev of input.trackEvidence ?? []) {
    if (!ev?.routeId || !trackedIds.has(ev.routeId) || mutedSet.has(ev.routeId)) continue;
    const route = routeById.get(ev.routeId);
    if (!route) continue;
    const occurredIso = normalizeVerificationDate(ev.occurredAt, nowMs);
    if (!occurredIso) continue;
    const createdMs = parseTimeMs(route.createdAt);
    const occurredMs = Date.parse(occurredIso);
    if (occurredMs <= 0 || occurredMs <= createdMs + 60_000) continue;

    const routeTitle = route.shortTitle || route.title;
    const eventId = `track:${route.id}:${ev.kind}:${occurredIso}`;
    if (ev.kind === 'verified_track') {
      addEvent({
        id: eventId,
        routeId: route.id,
        routeTitle,
        kind: 'track_update',
        severity: 'medium',
        timestamp: occurredIso,
        title: `Verification timestamp updated · ${routeTitle}`,
        summary: 'A verification timestamp was recorded for this saved route. Open details to confirm track geometry and confidence before riding.',
        href: `/routes/${route.id}#confidence`,
        source: sourceLabel(route.id),
      });
    } else if (ev.kind === 'gpx_import') {
      addEvent({
        id: eventId,
        routeId: route.id,
        routeTitle,
        kind: 'track_update',
        severity: 'medium',
        timestamp: occurredIso,
        title: `GPX track updated · ${routeTitle}`,
        summary: 'An updated GPX track was imported for this saved route. Check the map before heading out.',
        href: `/routes/${route.id}#map`,
        source: sourceLabel(route.id),
      });
    }
  }

  // 3. Public photo / public note activity only (ignores 'updated', 'save', 'vote', 'completed', 'created').
  //    Never quotes comment text or completion notes.
  for (const routeId of trackedIds) {
    if (mutedSet.has(routeId)) continue;
    const route = routeById.get(routeId);
    if (!route) continue;

    const activity = input.activityMap[route.id];
    if (!activity?.lastActivityAt) continue;
    if (activity.kind !== 'comment' && activity.kind !== 'photo') continue;

    const createdMs = parseTimeMs(route.createdAt);
    const actMs = parseTimeMs(activity.lastActivityAt);
    if (actMs > nowMs || actMs <= 0 || actMs <= createdMs + 60_000) continue;

    const actIso = new Date(actMs).toISOString();
    const routeTitle = route.shortTitle || route.title;
    const eventId = `activity:${route.id}:${activity.kind}:${actIso}`;
    const label = activity.kind === 'photo' ? 'New photo added' : 'New public note posted';
    const anchor = activity.kind === 'photo' ? '#photos' : '#notes';
    addEvent({
      id: eventId,
      routeId: route.id,
      routeTitle,
      kind: 'condition',
      severity: 'info',
      timestamp: actIso,
      title: `${label} · ${routeTitle}`,
      summary: `Recent public community activity on your ${sourceLabel(route.id).toLowerCase()} route.`,
      href: `/routes/${route.id}${anchor}`,
      source: sourceLabel(route.id),
    });
  }

  const severityOrder: Record<DigestSeverity, number> = { high: 0, medium: 1, info: 2 };
  const events = Array.from(eventMap.values()).sort((a, b) => {
    const unreadDiff = Number(a.isRead) - Number(b.isRead);
    if (unreadDiff !== 0) return unreadDiff;
    const sevDiff = severityOrder[a.severity] - severityOrder[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return parseTimeMs(b.timestamp) - parseTimeMs(a.timestamp) || a.id.localeCompare(b.id);
  });

  const unreadCount = events.filter((e) => !e.isRead).length;

  return {
    enabled: true,
    events,
    unreadCount,
    mutedCount: mutedTrackedCount,
    trackedRouteCount: trackedIds.size,
  };
}
