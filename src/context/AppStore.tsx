import React, { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createGpsRequests, switchLocationOwner } from '../lib/locationRequests';
import { useLocation } from 'react-router-dom';
import { Session } from '../components/Account';
import type { User } from '@supabase/supabase-js';
import { db } from '../lib/backend';
import {
  getRouteEditId,
  isAncillaryScopedRoute,
  isKnownAppRoute,
  removeRouteFromAppState,
} from '../lib/ancillaryScope';
import { getRouteDetailId, isSearchRoute } from '../lib/explore';
import {
  DEFAULT_MODERATION_STATUS,
  loadModerationStatus,
  submitPendingContribution,
  type ModerationStatus,
} from '../lib/moderation';
import {
  checked,
  coverPhotoFor,
  loadHomeNearbyRoutes,
  loadOwnHomeCollections,
  loadOwnPersonalCollections,
  loadOwnProfile,
  loadOwnTripRouteIds,
  loadRouteDetailState,
  loadRoutesByIds,
  loadRoutesByIdsBatched,
  loadScopedRouteActivity,
  loadState,
  mergeRouteDetailState,
  photosFor,
  routeExistsById,
  saveProfile,
} from '../lib/repository';
import {
  attachHomeRefreshListeners,
  createHomeRefreshCoalescer,
  HOME_REFRESH_COOLDOWN_MS,
  type HomeRefreshCoalescer,
} from '../lib/homeRefresh';
import {
  createEmptyHomeRouteBuckets,
  collectMissingHomeRouteIds,
  HOME_COLLECTION_MAX_IDS,
  HOME_NEARBY_LIMIT,
  INITIAL_HOME_SCOPE_STATUS,
  isHomeRoute,
  makeHomeOriginKey,
  mergeHomeCollectionRoutes,
  mergeHomeNearbyState,
  mergeHomeOwnCollections,
  type HomeRouteBuckets,
  type HomeScopeStatus,
} from '../lib/homeScope';
import { isLeaderboardsRoute } from '../lib/leaderboardScope';
import {
  collectMissingPersonalRouteIds,
  getPersonalScopeKind,
  INITIAL_PERSONAL_SCOPE_STATUS,
  isPersonalScopedRoute,
  mergeOwnPersonalCollections,
  mergePersonalRoutes,
  PERSONAL_ROUTE_MAX_IDS,
  type PersonalScopeKind,
  type PersonalScopeStatus,
} from '../lib/personalScope';
import type { EnsureRouteResult } from '../lib/routeRefresh';
import { createSeedState } from '../data/seed';
import { haversineKm, lookupLocalPlace, nextStageNumber } from '../lib/geo';
import {
  getPreferredGuestOrRegionalUnit,
  resolveEffectiveDistanceUnit,
  writeEffectiveDistanceUnit,
  writeGuestDistanceUnit,
} from '../lib/distancePreference';
import { normalizePhotoSource } from '../lib/artwork';
import { isYouTubeUrl, normalizeMediaSource } from '../lib/video';
import { buildRouteActivityMap, HOME_RADIUS_KM, resolveEffectiveOrigin, type ActiveLocation } from '../lib/nearby';
import {
  invalidateCoverPhoto,
  loadCoverPhotoBounded,
  resetCoverPhotoCache,
  type CoverPhotoEntry,
} from '../lib/photoLoader';
import type {
  AppState,
  ComputedRouteStats,
  DistanceUnit,
  LatLng,
  RiderProfile,
  RouteActivityInfo,
  RouteItem,
  RouteReport,
  ThemeMode,
} from '../types';

interface ToastState {
  message: string;
  id: number;
}

type ProfilePatch = Partial<
  Pick<
    RiderProfile,
    | 'displayName'
    | 'bike'
    | 'bio'
    | 'homeBase'
    | 'homeCoords'
    | 'distanceUnit'
    | 'theme'
    | 'useCurrentLocation'
    | 'autoRoadRouting'
  >
>;

interface AppContextValue {
  state: AppState;
  activeUser: RiderProfile | null;
  distanceUnit: DistanceUnit;
  theme: ThemeMode;
  useCurrentLocation: boolean;
  autoRoadRouting: boolean;
  activeLocation: ActiveLocation | null;
  activityMap: Record<string, RouteActivityInfo>;
  toast: ToastState | null;
  notify: (message: string) => void;
  dismissToast: () => void;
  switchUser: (userId: string | null) => void;
  updateProfile: (patch: ProfilePatch) => void | Promise<boolean>;
  setTheme: (theme: ThemeMode) => void;
  setDistanceUnit: (unit: DistanceUnit) => void;
  setUseCurrentLocation: (enabled: boolean) => boolean | Promise<boolean>;
  setAutoRoadRouting: (enabled: boolean) => boolean | Promise<boolean>;
  setManualLocation: (label: string, coords: LatLng, options?: { silent?: boolean }) => void;
  clearManualLocation: (options?: { silent?: boolean }) => void;
  requestGpsLocation: (options?: { auto?: boolean }) => Promise<{ ok: boolean; message: string }>;
  tryAutoGpsOnHome: () => void;
  loadRouteCover: (routeId: string) => Promise<CoverPhotoEntry | null>;
  ensureRouteLoaded: (routeId: string) => Promise<EnsureRouteResult>;
  refreshState: () => Promise<void>;
  homeScope: HomeScopeStatus;
  retryHomeLoad: () => void;
  hydrateHomeRouteIds: (routeIds: string[]) => Promise<void>;
  personalScope: PersonalScopeStatus;
  retryPersonalLoad: () => void;
  hydratePersonalRouteIds: (routeIds: string[]) => Promise<void>;
  moderation: ModerationStatus;
  refreshModerationStatus: () => Promise<void>;
  getRouteStats: (route: RouteItem) => ComputedRouteStats;
  toggleVote: (routeId: string, value: 1 | -1) => void | Promise<boolean>;
  toggleBookmark: (routeId: string) => void | Promise<boolean>;
  toggleCompletion: (routeId: string, note?: string) => void | Promise<boolean>;
  removeCompletion: (completionId: string) => void | Promise<boolean>;
  addComment: (routeId: string, content: string) => void | Promise<boolean>;
  addPhoto: (routeId: string, url: string, caption: string) => void | Promise<boolean>;
  addReport: (routeId: string, reason: RouteReport['reason'], details: string) => void | Promise<boolean>;
  createRoute: (payload: Omit<RouteItem, 'id' | 'stageNumber' | 'createdBy' | 'createdAt' | 'baseUpvotes' | 'baseDownvotes'>) => RouteItem | null | Promise<{ id: string } | null>;
  updateRoute: (routeId: string, patch: Partial<Omit<RouteItem, 'id' | 'createdBy' | 'createdAt'>>) => boolean | Promise<boolean>;
  deleteRoute: (routeId: string) => boolean | Promise<boolean>;
  resetDemoData: () => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  // Session replaces Store on sign-out. Retain only this prompt guard, never coordinates.
  const hadSignedInSession = useRef(false);
  return (
    <Session>
      {(session) => (
        <Store
          key={session?.state.activeUserId ?? 'guest'}
          hadSignedInSession={hadSignedInSession}
          initial={session?.state}
          initialScope={session?.scope ?? 'full'}
          sessionUser={session?.user ?? null}
        >
          {children}
        </Store>
      )}
    </Session>
  );
}

function Store({
  children,
  hadSignedInSession,
  initial,
  initialScope = 'full',
  sessionUser = null,
}: {
  children: React.ReactNode;
  hadSignedInSession: React.RefObject<boolean>;
  initial?: AppState;
  initialScope?: 'minimal' | 'full';
  sessionUser?: User | null;
}) {
  // Memory-only state for demo mode (no localStorage for app data).
  // Supabase auth session persistence stays intact in backend.ts.
  const [state, setState] = useState<AppState>(() => initial ?? createSeedState());
  const [gpsLocation, setGpsLocation] = useState<LatLng | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const autoGpsAttemptedRef = useRef(false);
  const [gpsRequests] = useState(createGpsRequests);
  // Supabase remounts this store on identity changes. Invalidate before paint,
  // including sign-out and Strict Mode's mount/cleanup/mount cycle.
  useLayoutEffect(() => {
    if (sessionUser) hadSignedInSession.current = true;
    else if (hadSignedInSession.current) autoGpsAttemptedRef.current = true;
    return () => {
      gpsRequests.cancel();
      autoGpsAttemptedRef.current = false;
    };
  }, [gpsRequests, hadSignedInSession, sessionUser?.id]);
  const fullLoadedRef = useRef<boolean>(!db || initialScope === 'full');
  const needsFullReloadRef = useRef<boolean>(false);
  const refreshTokenRef = useRef(0);
  const inFlightDetailLoadsRef = useRef<
    Map<string, { token: number; promise: Promise<EnsureRouteResult> }>
  >(new Map());
  const [moderation, setModeration] = useState<ModerationStatus>(DEFAULT_MODERATION_STATUS);
  const [homeScopeStatus, setHomeScopeStatus] = useState<HomeScopeStatus>(() => ({
    ...INITIAL_HOME_SCOPE_STATUS,
    active: Boolean(db && initialScope === 'minimal'),
  }));
  const [homeRetryTick, setHomeRetryTick] = useState<number>(0);
  const [personalScopeStatus, setPersonalScopeStatus] = useState<PersonalScopeStatus>(() => ({
    ...INITIAL_PERSONAL_SCOPE_STATUS,
    active: Boolean(db && initialScope === 'minimal'),
  }));
  const [personalRetryTick, setPersonalRetryTick] = useState<number>(0);
  const homeBucketsRef = useRef<HomeRouteBuckets>(createEmptyHomeRouteBuckets());
  const stateRoutesRef = useRef<RouteItem[]>(state.routes);
  stateRoutesRef.current = state.routes;
  const homeNearbyGuardRef = useRef(0);
  const homeNearbyLoadedOriginRef = useRef<string | null>(null);
  const homeCollectionsGuardRef = useRef(0);
  const homeCollectionsLoadedRef = useRef(false);
  const homeCollectionsInFlightRef = useRef(false);
  const homeCollectionsLastRefreshAtRef = useRef(0);
  const homeCollectionsCoalescerRef = useRef<HomeRefreshCoalescer | null>(null);
  const homeCollectionsMutationSeqRef = useRef(0);
  const busy = useRef(false);
  const pathnameRef = useRef('/');
  const homeCollectionHydrationInFlightRef = useRef<Set<string>>(new Set());
  const personalCollectionsGuardRef = useRef(0);
  const personalLoadedFlagsRef = useRef<{ collections: boolean; ownRoutes: boolean; tripRouteIds: boolean }>({
    collections: false,
    ownRoutes: false,
    tripRouteIds: false,
  });
  const personalRouteHydrationInFlightRef = useRef<Set<string>>(new Set());
  const hydratedDetailIdsRef = useRef<Set<string>>(new Set());
  const attemptedDetailIdsRef = useRef<Set<string>>(new Set());
  const homeHydrationTokenRef = useRef(0);
  const personalHydrationTokenRef = useRef(0);

  useEffect(() => {
    return () => {
      refreshTokenRef.current += 1;
      homeHydrationTokenRef.current += 1;
      homeNearbyGuardRef.current += 1;
      homeCollectionsGuardRef.current += 1;
      homeCollectionsInFlightRef.current = false;
      homeCollectionsCoalescerRef.current?.dispose();
      homeCollectionsCoalescerRef.current = null;
      personalHydrationTokenRef.current += 1;
      personalCollectionsGuardRef.current += 1;
    };
  }, []);

  const notify = useCallback((message: string) => {
    const id = Date.now();
    setToast({ message, id });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => {
      setToast(prev => prev === toast ? null : prev);
    }, 3400);
    return () => window.clearTimeout(timeout);
  }, [toast]);

  useEffect(() => {
    resetCoverPhotoCache();
    return () => {
      resetCoverPhotoCache();
    };
  }, [state.activeUserId]);

  const activeUser = useMemo(
    () => state.users.find((u) => u.id === state.activeUserId) ?? null,
    [state.users, state.activeUserId],
  );

  const [guestTheme, setGuestTheme] = useState<ThemeMode>('dark');
  const [guestDistanceUnit, setGuestDistanceUnit] = useState<DistanceUnit>(() =>
    getPreferredGuestOrRegionalUnit(),
  );
  const [guestUseCurrentLocation, setGuestUseCurrentLocation] = useState<boolean>(true);
  const [guestAutoRoadRouting, setGuestAutoRoadRouting] = useState<boolean>(false);

  const theme: ThemeMode = activeUser?.theme ?? guestTheme;
  const distanceUnit: DistanceUnit = resolveEffectiveDistanceUnit({
    activeUserUnit: activeUser?.distanceUnit,
    guestChoice: guestDistanceUnit,
  });
  const useCurrentLocation: boolean = activeUser ? activeUser.useCurrentLocation : guestUseCurrentLocation;
  const autoRoadRouting: boolean = activeUser ? activeUser.autoRoadRouting : guestAutoRoadRouting;

  useEffect(() => {
    writeEffectiveDistanceUnit(distanceUnit);
  }, [distanceUnit]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0d0c0b' : '#f3ede4');
    }
  }, [theme]);

  const activeLocation = useMemo(
    () =>
      resolveEffectiveOrigin({
        manualLocation: state.manualLocation,
        gpsLocation,
        useCurrentLocation,
        profileCoords: activeUser?.homeCoords ?? null,
        profileHomeBase: activeUser?.homeBase ?? null,
        lookupPlace: lookupLocalPlace,
      }),
    [state.manualLocation, gpsLocation, useCurrentLocation, activeUser],
  );

  const activityMap = useMemo(
    () =>
      buildRouteActivityMap({
        routes: state.routes,
        comments: state.comments,
        completions: state.completions,
        photos: state.photos,
        ratings: state.ratings,
        bookmarks: state.bookmarks,
        bookmarkTimestamps: state.bookmarkTimestamps,
        serverActivity: state.serverActivity,
      }),
    [
      state.routes,
      state.comments,
      state.completions,
      state.photos,
      state.ratings,
      state.bookmarks,
      state.bookmarkTimestamps,
      state.serverActivity,
    ],
  );

  const dismissToast = useCallback(() => setToast(null), []);

  const switchUser = useCallback(
    (userId: string | null) => {
      if (state.activeUserId === userId) return;
      gpsRequests.cancel();
      // Returning to guest mode must not trigger a fresh browser permission prompt.
      if (userId === null) hadSignedInSession.current = true;
      autoGpsAttemptedRef.current = userId === null;
      setGpsLocation(null);
      setToast(null);
      setState(prev => switchLocationOwner(prev, userId));
      if (userId) {
        const rider = state.users.find((u) => u.id === userId);
        notify(`Signed in as ${rider?.displayName ?? 'rider'} (demo)`);
      } else {
        notify('Viewing as guest');
      }
    },
    [gpsRequests, hadSignedInSession, notify, state.activeUserId, state.users],
  );

  const updateProfile = useCallback(
    (patch: ProfilePatch) => {
      setState((prev) => {
        if (!prev.activeUserId) return prev;
        return {
          ...prev,
          users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, ...patch } : u)),
        };
      });
      notify('Profile updated');
    },
    [notify],
  );

  const setTheme = useCallback(
    (nextTheme: ThemeMode) => {
      if (!activeUser) {
        setGuestTheme(nextTheme);
        return;
      }
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, theme: nextTheme } : u)),
      }));
    },
    [activeUser],
  );

  const setDistanceUnit = useCallback(
    (unit: DistanceUnit) => {
      if (!activeUser) {
        setGuestDistanceUnit(unit);
        writeGuestDistanceUnit(unit);
        writeEffectiveDistanceUnit(unit);
        notify(`Units set to ${unit === 'mi' ? 'miles' : 'kilometers'}`);
        return;
      }
      setState((prev) => {
        if (!prev.activeUserId) return prev;
        return {
          ...prev,
          users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, distanceUnit: unit } : u)),
        };
      });
      writeEffectiveDistanceUnit(unit);
      notify(`Units set to ${unit === 'mi' ? 'miles' : 'kilometers'}`);
    },
    [activeUser, notify],
  );

  const setUseCurrentLocation = useCallback(
    (enabled: boolean) => {
      if (!enabled) {
        gpsRequests.cancel();
        setGpsLocation(null);
      } else {
        autoGpsAttemptedRef.current = false;
      }
      if (!activeUser) {
        if (enabled) hadSignedInSession.current = false;
        setGuestUseCurrentLocation(enabled);
        notify(`Current location ${enabled ? 'enabled' : 'disabled'}`);
        return true;
      }
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, useCurrentLocation: enabled } : u)),
      }));
      notify(`Current location ${enabled ? 'enabled' : 'disabled'}`);
      return true;
    },
    [activeUser, gpsRequests, hadSignedInSession, notify],
  );

  const setAutoRoadRouting = useCallback(
    (enabled: boolean) => {
      if (!activeUser) {
        setGuestAutoRoadRouting(enabled);
        notify(`Automatic road routing ${enabled ? 'enabled' : 'disabled'}`);
        return true;
      }
      setState((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, autoRoadRouting: enabled } : u)),
      }));
      notify(`Automatic road routing ${enabled ? 'enabled' : 'disabled'}`);
      return true;
    },
    [activeUser, notify],
  );

  const setManualLocation = useCallback(
    (label: string, coords: LatLng, options?: { silent?: boolean }) => {
      gpsRequests.cancel();
      setState((prev) => ({ ...prev, manualLocation: { label, coords } }));
      if (!options?.silent) {
        notify(`Location set to ${label}`);
      }
    },
    [gpsRequests, notify],
  );

  const clearManualLocation = useCallback((options?: { silent?: boolean }) => {
    gpsRequests.cancel();
    setState((prev) => ({ ...prev, manualLocation: null }));
    setGpsLocation(null);
    if (!options?.silent) {
      notify('Custom location cleared');
    }
  }, [gpsRequests, notify]);

  const requestGpsLocation = useCallback(
    async (options?: { auto?: boolean }): Promise<{ ok: boolean; message: string }> => {
      const isAuto = Boolean(options?.auto);
      // Restored Explore preferences can request GPS on any visit, independently of Home.
      // After sign-out, only explicit guest opt-in can resume automatic requests.
      if (isAuto && (!useCurrentLocation || (state.activeUserId === null && hadSignedInSession.current))) {
        return { ok: false, message: '' };
      }
      if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
        return {
          ok: false,
          message: 'Geolocation is not supported in this browser. Enter a city, ZIP code, or lat,lng instead.',
        };
      }
      return gpsRequests.request(navigator.geolocation, isAuto, coords => {
        setGpsLocation(coords);
        // Manual "Near me" is a one-time user action that works even when auto-GPS is disabled.
        // Automatic GPS lookups never overwrite an existing manual override.
        if (!isAuto) {
          setState(prev => ({ ...prev, manualLocation: { label: 'Current GPS location', coords } }));
          notify('Using your current location');
        }
      });
    },
    [gpsRequests, hadSignedInSession, notify, state.activeUserId, useCurrentLocation],
  );

  const tryAutoGpsOnHome = useCallback(() => {
    if (autoGpsAttemptedRef.current) return;
    if (!useCurrentLocation) return;
    if (state.manualLocation) return;
    autoGpsAttemptedRef.current = true;
    void requestGpsLocation({ auto: true });
  }, [useCurrentLocation, state.manualLocation, requestGpsLocation]);

  const loadRouteCover = useCallback(
    async (routeId: string): Promise<CoverPhotoEntry | null> => {
      const existing = state.photos
        .filter((p) => p.routeId === routeId && !isYouTubeUrl(p.url))
        .map((p) => ({ url: normalizePhotoSource(p.url), caption: p.caption }))
        .filter((p): p is { url: string; caption: string } => Boolean(p.url));
      if (existing.length > 0) {
        return {
          url: existing[0].url,
          caption: existing[0].caption,
          candidates: existing.map((p) => p.url),
        };
      }
      if (!db) return null;
      const client = db;
      return loadCoverPhotoBounded(routeId, (id) => coverPhotoFor(client, id));
    },
    [state.photos],
  );

  const getRouteStats = useCallback(
    (route: RouteItem): ComputedRouteStats => {
      const routeRatings = state.ratings.filter((r) => r.routeId === route.id);
      const upvotes = route.baseUpvotes + (db ? 0 : routeRatings.filter((r) => r.value === 1).length);
      const downvotes = route.baseDownvotes + (db ? 0 : routeRatings.filter((r) => r.value === -1).length);
      const userVote =
        (activeUser && routeRatings.find((r) => r.userId === activeUser.id)?.value) || 0;

      const bookmarkCount = Object.values(state.bookmarks).filter((list) => list.includes(route.id)).length;
      const isBookmarked = activeUser ? (state.bookmarks[activeUser.id] ?? []).includes(route.id) : false;

      const routeCompletions = state.completions.filter((c) => c.routeId === route.id);
      const completionCount = routeCompletions.length;
      const isCompleted = activeUser ? routeCompletions.some((c) => c.userId === activeUser.id) : false;

      const distanceFromUserKm = activeLocation ? haversineKm(activeLocation.coords, route.startPoint) : null;

      return {
        upvotes,
        downvotes,
        score: upvotes - downvotes,
        userVote,
        bookmarkCount,
        isBookmarked,
        completionCount,
        isCompleted,
        distanceFromUserKm,
      };
    },
    [state.ratings, state.bookmarks, state.completions, activeUser, activeLocation],
  );

  const toggleVote = useCallback(
    (routeId: string, value: 1 | -1) => {
      if (!activeUser) {
        notify('Select a demo rider to vote on routes');
        return;
      }
      const now = new Date().toISOString();
      setState((prev) => {
        const existing = prev.ratings.find((r) => r.routeId === routeId && r.userId === activeUser.id);
        let nextRatings = prev.ratings.filter((r) => !(r.routeId === routeId && r.userId === activeUser.id));
        if (!existing || existing.value !== value) {
          nextRatings = [...nextRatings, { routeId, userId: activeUser.id, value, createdAt: now }];
        }
        return { ...prev, ratings: nextRatings };
      });
    },
    [activeUser, notify],
  );

  const toggleBookmark = useCallback(
    (routeId: string) => {
      if (!activeUser) {
        notify('Select a demo rider to save favorites');
        return;
      }
      const now = new Date().toISOString();
      setState((prev) => {
        const current = prev.bookmarks[activeUser.id] ?? [];
        const has = current.includes(routeId);
        const nextList = has ? current.filter((id) => id !== routeId) : [routeId, ...current];
        notify(has ? 'Removed from favorites' : 'Saved to favorites');
        return {
          ...prev,
          bookmarks: {
            ...prev.bookmarks,
            [activeUser.id]: nextList,
          },
          bookmarkTimestamps: has
            ? prev.bookmarkTimestamps
            : { ...(prev.bookmarkTimestamps ?? {}), [routeId]: now },
        };
      });
    },
    [activeUser, notify],
  );

  const toggleCompletion = useCallback(
    (routeId: string, note?: string) => {
      if (!activeUser) {
        notify('Select a demo rider to log completed rides');
        return;
      }
      setState((prev) => {
        const existing = prev.completions.find((c) => c.routeId === routeId && c.userId === activeUser.id);
        if (existing) {
          notify('Removed from ride history');
          return {
            ...prev,
            completions: prev.completions.filter((c) => c.id !== existing.id),
          };
        }
        notify('Marked completed');
        return {
          ...prev,
          completions: [
            {
              id: `comp-${Date.now()}`,
              routeId,
              userId: activeUser.id,
              completedAt: new Date().toISOString(),
              note,
            },
            ...prev.completions,
          ],
        };
      });
    },
    [activeUser, notify],
  );

  const removeCompletion = useCallback(
    (completionId: string) => {
      setState((prev) => ({
        ...prev,
        completions: prev.completions.filter((c) => c.id !== completionId),
      }));
      notify('Removed completion log');
    },
    [notify],
  );

  const addComment = useCallback(
    (routeId: string, content: string) => {
      if (!activeUser || !content.trim()) return;
      setState((prev) => ({
        ...prev,
        comments: [
          {
            id: `c-${Date.now()}`,
            routeId,
            userId: activeUser.id,
            content: content.trim(),
            createdAt: new Date().toISOString(),
          },
          ...prev.comments,
        ],
      }));
      notify('Note posted');
    },
    [activeUser, notify],
  );

  const addPhoto = useCallback(
    (routeId: string, url: string, caption: string) => {
      if (!activeUser) return;
      const media = normalizeMediaSource(url);
      if (!media) {
        notify('Use a valid image URL, HTTPS YouTube link, or uploaded photo');
        return;
      }
      if (media.kind === 'photo') {
        invalidateCoverPhoto(routeId);
      }
      setState((prev) => ({
        ...prev,
        photos: [
          {
            id: `p-${Date.now()}`,
            routeId,
            url: media.url,
            caption: caption.trim(),
            uploadedBy: activeUser.id,
            createdAt: new Date().toISOString(),
          },
          ...prev.photos,
        ],
      }));
      notify(media.kind === 'youtube' ? 'YouTube video added to route' : 'Photo added to route');
    },
    [activeUser, notify],
  );

  const addReport = useCallback(
    (routeId: string, reason: RouteReport['reason'], details: string) => {
      if (!activeUser || !details.trim()) return;
      setState((prev) => ({
        ...prev,
        reports: [
          {
            id: `rep-${Date.now()}`,
            routeId,
            userId: activeUser.id,
            reason,
            details: details.trim(),
            createdAt: new Date().toISOString(),
          },
          ...prev.reports,
        ],
      }));
      notify('Report saved in memory for review');
    },
    [activeUser, notify],
  );

  const createRoute = useCallback(
    (payload: Omit<RouteItem, 'id' | 'stageNumber' | 'createdBy' | 'createdAt' | 'baseUpvotes' | 'baseDownvotes'>): RouteItem | null => {
      if (!activeUser) {
        notify('Select a demo rider to create a route');
        return null;
      }
      const nextNum = nextStageNumber(state.routes);
      const id = `route-${Date.now()}`;
      const now = new Date().toISOString();
      const created: RouteItem = {
        ...payload,
        id,
        stageNumber: nextNum,
        createdBy: activeUser.id,
        createdAt: now,
        updatedAt: now,
        baseUpvotes: 0,
        baseDownvotes: 0,
      };
      setState((prev) => ({
        ...prev,
        routes: [...prev.routes, created],
      }));
      notify(`Created route ${nextNum}: ${created.shortTitle}`);
      return created;
    },
    [activeUser, notify, state.routes],
  );

  const updateRoute = useCallback(
    (routeId: string, patch: Partial<Omit<RouteItem, 'id' | 'createdBy' | 'createdAt'>>): boolean => {
      if (!activeUser) return false;
      const existing = state.routes.find((r) => r.id === routeId);
      if (!existing || existing.createdBy !== activeUser.id) return false;
      const now = new Date().toISOString();
      setState((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => (r.id === routeId ? { ...r, ...patch, updatedAt: now } : r)),
      }));
      notify('Route updated');
      return true;
    },
    [activeUser, notify, state.routes],
  );

  const deleteRoute = useCallback(
    (routeId: string): boolean => {
      if (!activeUser) return false;
      const existing = state.routes.find((r) => r.id === routeId);
      if (!existing || existing.createdBy !== activeUser.id) return false;
      invalidateCoverPhoto(routeId);
      setState((prev) => ({
        ...prev,
        routes: prev.routes.filter((r) => r.id !== routeId),
        comments: prev.comments.filter((c) => c.routeId !== routeId),
        photos: prev.photos.filter((p) => p.routeId !== routeId),
        ratings: prev.ratings.filter((r) => r.routeId !== routeId),
        completions: prev.completions.filter((c) => c.routeId !== routeId),
        reports: prev.reports.filter((rep) => rep.routeId !== routeId),
        bookmarks: Object.fromEntries(
          Object.entries(prev.bookmarks).map(([uid, ids]) => [uid, ids.filter((id) => id !== routeId)]),
        ),
      }));
      notify('Route deleted');
      return true;
    },
    [activeUser, notify, state.routes],
  );

  const resetDemoData = useCallback(() => {
    resetCoverPhotoCache();
    gpsRequests.cancel();
    autoGpsAttemptedRef.current = false;
    setState(createSeedState());
    setGpsLocation(null);
    notify('Demo data reset');
  }, [gpsRequests, notify]);

  const ensureRouteLoaded = useCallback(async (_routeId: string): Promise<EnsureRouteResult> => {
    // Memory-only demo mode has no remote datastore to refresh.
    return 'not_found';
  }, []);

  const refreshState = useCallback(async () => {
    // No-op in memory-only demo mode; overridden below when Supabase is live.
  }, []);

  const retryHomeLoad = useCallback(() => {
    homeNearbyLoadedOriginRef.current = null;
    homeCollectionsLoadedRef.current = false;
    setHomeRetryTick((n) => n + 1);
  }, []);

  const retryPersonalLoad = useCallback(() => {
    personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
    setPersonalRetryTick((n) => n + 1);
  }, []);

  const invalidateDetailCache = useCallback((routeId?: string | null) => {
    if (routeId) {
      homeBucketsRef.current.detailIds.delete(routeId);
      hydratedDetailIdsRef.current.delete(routeId);
      attemptedDetailIdsRef.current.delete(routeId);
      return;
    }
    homeBucketsRef.current.detailIds.clear();
    hydratedDetailIdsRef.current.clear();
    attemptedDetailIdsRef.current.clear();
  }, []);

  const hydratePersonalRouteIds = useCallback(async (routeIds: string[]): Promise<void> => {
    if (!db || fullLoadedRef.current || !activeUser?.id) return;
    const client = db;
    const expectedUserId = activeUser.id;
    const existingIds = new Set<string>(stateRoutesRef.current.map((r) => r.id));
    for (const id of personalRouteHydrationInFlightRef.current) existingIds.add(id);
    const missing = collectMissingPersonalRouteIds(routeIds, existingIds, PERSONAL_ROUTE_MAX_IDS);
    if (missing.length === 0) return;

    for (const id of missing) personalRouteHydrationInFlightRef.current.add(id);
    const token = personalHydrationTokenRef.current;

    try {
      const activeSession = (await client.auth.getSession()).data.session;
      if (token !== personalHydrationTokenRef.current || (activeSession?.user.id ?? null) !== expectedUserId) {
        return;
      }
      const res = await loadRoutesByIdsBatched(client, missing, { maxIds: PERSONAL_ROUTE_MAX_IDS });
      if (token !== personalHydrationTokenRef.current || fullLoadedRef.current) return;
      const postSession = (await client.auth.getSession()).data.session;
      if (token !== personalHydrationTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) {
        return;
      }
      if (res.routes.length > 0) {
        setState((prev) => {
          if (fullLoadedRef.current || prev.activeUserId !== expectedUserId) return prev;
          return mergePersonalRoutes(prev, res.routes, homeBucketsRef.current.detailIds);
        });
      }
      if (res.truncated) {
        setPersonalScopeStatus((prev) => ({ ...prev, truncated: true }));
      }
    } catch {
      // Non-fatal: individual views gracefully indicate unavailable/retryable routes.
    } finally {
      for (const id of missing) personalRouteHydrationInFlightRef.current.delete(id);
    }
  }, [activeUser?.id]);

  const refreshPersonalCollections = useCallback(
    async (expectedUserId: string, kind: PersonalScopeKind, signal?: AbortSignal) => {
      if (!db || fullLoadedRef.current) return;
      const client = db;
      const seq = ++personalCollectionsGuardRef.current;
      const token = personalHydrationTokenRef.current;
      const includeOwnRoutes = kind === 'profile';
      const includeTripRouteIds = kind === 'my-list';

      setPersonalScopeStatus({
        active: true,
        loading: true,
        error: null,
        truncated: false,
      });

      try {
        const activeSession = (await client.auth.getSession()).data.session;
        if (signal?.aborted || seq !== personalCollectionsGuardRef.current || token !== personalHydrationTokenRef.current) {
          return;
        }
        if ((activeSession?.user.id ?? null) !== expectedUserId) return;

        const [collections, tripIdsRes] = await Promise.all([
          loadOwnPersonalCollections(client, expectedUserId, {
            includeOwnRoutes,
            signal,
          }),
          includeTripRouteIds
            ? loadOwnTripRouteIds(client, expectedUserId, { signal })
            : Promise.resolve({ routeIds: [] as string[], truncated: false }),
        ]);

        if (signal?.aborted || seq !== personalCollectionsGuardRef.current || token !== personalHydrationTokenRef.current) {
          return;
        }
        const postSession = (await client.auth.getSession()).data.session;
        if (
          signal?.aborted ||
          fullLoadedRef.current ||
          seq !== personalCollectionsGuardRef.current ||
          (postSession?.user.id ?? null) !== expectedUserId
        ) {
          return;
        }

        setState((prev) =>
          fullLoadedRef.current
            ? prev
            : mergeOwnPersonalCollections(
                prev,
                collections,
                expectedUserId,
                homeBucketsRef.current.detailIds,
                { includeOwnRoutes },
              ),
        );

        // Determine which route IDs must be fetched in bounded batches for this view.
        const routeIdsToHydrate: string[] = [];
        if (kind === 'favorites') {
          routeIdsToHydrate.push(...collections.bookmarkIds);
        } else if (kind === 'profile') {
          routeIdsToHydrate.push(
            ...collections.completions.map((c) => c.routeId),
            ...collections.bookmarkIds,
          );
        } else if (kind === 'my-list') {
          routeIdsToHydrate.push(...tripIdsRes.routeIds);
        }

        let routesTruncated = false;
        if (routeIdsToHydrate.length > 0) {
          const existingIds = new Set<string>(stateRoutesRef.current.map((r) => r.id));
          for (const r of collections.ownRoutes) existingIds.add(r.id);
          const missing = collectMissingPersonalRouteIds(routeIdsToHydrate, existingIds, PERSONAL_ROUTE_MAX_IDS);
          if (missing.length > 0) {
            const batchRes = await loadRoutesByIdsBatched(client, missing, {
              maxIds: PERSONAL_ROUTE_MAX_IDS,
              signal,
            });
            if (signal?.aborted || seq !== personalCollectionsGuardRef.current || token !== personalHydrationTokenRef.current) {
              return;
            }
            const afterBatchSession = (await client.auth.getSession()).data.session;
            if (
              signal?.aborted ||
              fullLoadedRef.current ||
              seq !== personalCollectionsGuardRef.current ||
              (afterBatchSession?.user.id ?? null) !== expectedUserId
            ) {
              return;
            }
            routesTruncated = batchRes.truncated;
            if (batchRes.routes.length > 0) {
              setState((prev) => {
                if (fullLoadedRef.current || prev.activeUserId !== expectedUserId) return prev;
                return mergePersonalRoutes(prev, batchRes.routes, homeBucketsRef.current.detailIds);
              });
            }
          }
        }

        personalLoadedFlagsRef.current = {
          collections: true,
          ownRoutes: personalLoadedFlagsRef.current.ownRoutes || includeOwnRoutes,
          tripRouteIds: personalLoadedFlagsRef.current.tripRouteIds || includeTripRouteIds,
        };

        setPersonalScopeStatus({
          active: true,
          loading: false,
          error: null,
          truncated: collections.truncated || tripIdsRes.truncated || routesTruncated,
        });
      } catch (e) {
        if (signal?.aborted || seq !== personalCollectionsGuardRef.current || token !== personalHydrationTokenRef.current) {
          return;
        }
        setPersonalScopeStatus({
          active: true,
          loading: false,
          error: e instanceof Error ? e.message : 'Unable to load your saved data',
          truncated: false,
        });
      }
    },
    [],
  );

  const hydrateHomeRouteIds = useCallback(async (routeIds: string[]): Promise<void> => {
    if (!db || fullLoadedRef.current || !activeUser?.id) return;
    const client = db;
    const expectedUserId = activeUser.id;
    const existingIds = new Set<string>(stateRoutesRef.current.map((r) => r.id));
    for (const id of homeCollectionHydrationInFlightRef.current) existingIds.add(id);
    const missing = collectMissingHomeRouteIds(routeIds, existingIds, HOME_COLLECTION_MAX_IDS);
    if (missing.length === 0) return;

    for (const id of missing) homeCollectionHydrationInFlightRef.current.add(id);
    const token = homeHydrationTokenRef.current;

    try {
      const activeSession = (await client.auth.getSession()).data.session;
      if (token !== homeHydrationTokenRef.current || (activeSession?.user.id ?? null) !== expectedUserId) {
        return;
      }
      const fetched = await loadRoutesByIds(client, missing, { maxIds: HOME_COLLECTION_MAX_IDS });
      if (token !== homeHydrationTokenRef.current || fullLoadedRef.current) return;
      const postSession = (await client.auth.getSession()).data.session;
      if (token !== homeHydrationTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) {
        return;
      }
      if (fetched.length > 0) {
        setState((prev) => {
          if (fullLoadedRef.current || prev.activeUserId !== expectedUserId) return prev;
          const merged = mergeHomeCollectionRoutes(prev, homeBucketsRef.current, fetched);
          homeBucketsRef.current = merged.buckets;
          return merged.state;
        });
      }
    } catch {
      // Non-fatal: resume/recommendations gracefully omit unavailable routes.
    } finally {
      for (const id of missing) homeCollectionHydrationInFlightRef.current.delete(id);
    }
  }, [activeUser?.id]);

  const refreshHomeCollections = useCallback(
    async (
      expectedUserId: string,
      signal?: AbortSignal,
      options?: { silent?: boolean },
    ) => {
      if (!db || fullLoadedRef.current) return;
      const silent = Boolean(options?.silent);
      if (silent) {
        if (
          !homeCollectionsLoadedRef.current ||
          busy.current ||
          homeCollectionsInFlightRef.current ||
          !isHomeRoute(pathnameRef.current)
        ) {
          return;
        }
      } else {
        homeCollectionsLastRefreshAtRef.current = Date.now();
        homeCollectionsCoalescerRef.current?.markRefreshed(homeCollectionsLastRefreshAtRef.current);
      }

      const client = db;
      const seq = ++homeCollectionsGuardRef.current;
      const token = homeHydrationTokenRef.current;
      const mutationSeqAtStart = homeCollectionsMutationSeqRef.current;
      homeCollectionsInFlightRef.current = true;

      if (!silent) {
        setHomeScopeStatus((prev) => ({
          ...prev,
          active: true,
          collectionsLoading: true,
          collectionsError: null,
        }));
      }

      try {
        const activeSession = (await client.auth.getSession()).data.session;
        if (
          signal?.aborted ||
          seq !== homeCollectionsGuardRef.current ||
          token !== homeHydrationTokenRef.current
        ) {
          return;
        }
        if ((activeSession?.user.id ?? null) !== expectedUserId) return;
        if (
          silent &&
          (busy.current ||
            mutationSeqAtStart !== homeCollectionsMutationSeqRef.current ||
            !isHomeRoute(pathnameRef.current))
        ) {
          return;
        }

        const collections = await loadOwnHomeCollections(client, expectedUserId, {
          maxIds: HOME_COLLECTION_MAX_IDS,
          signal,
        });
        if (
          signal?.aborted ||
          seq !== homeCollectionsGuardRef.current ||
          token !== homeHydrationTokenRef.current
        ) {
          return;
        }
        const postSession = (await client.auth.getSession()).data.session;
        if (
          signal?.aborted ||
          fullLoadedRef.current ||
          seq !== homeCollectionsGuardRef.current ||
          (postSession?.user.id ?? null) !== expectedUserId
        ) {
          return;
        }
        if (
          silent &&
          (busy.current ||
            mutationSeqAtStart !== homeCollectionsMutationSeqRef.current ||
            !isHomeRoute(pathnameRef.current))
        ) {
          return;
        }

        homeCollectionsLoadedRef.current = true;
        homeCollectionsLastRefreshAtRef.current = Date.now();
        homeCollectionsCoalescerRef.current?.markRefreshed(homeCollectionsLastRefreshAtRef.current);
        setState((prev) =>
          fullLoadedRef.current ? prev : mergeHomeOwnCollections(prev, collections, expectedUserId),
        );
        if (silent) {
          setHomeScopeStatus((prev) =>
            prev.collectionsTruncated === collections.truncated &&
            prev.collectionsError === null &&
            !prev.collectionsLoading
              ? prev
              : {
                  ...prev,
                  collectionsLoading: false,
                  collectionsError: null,
                  collectionsTruncated: collections.truncated,
                },
          );
        } else {
          setHomeScopeStatus((prev) => ({
            ...prev,
            collectionsLoading: false,
            collectionsError: null,
            collectionsTruncated: collections.truncated,
          }));
        }

        if (collections.bookmarkIds.length > 0) {
          void hydrateHomeRouteIds(collections.bookmarkIds);
        }
      } catch (e) {
        if (
          silent ||
          signal?.aborted ||
          seq !== homeCollectionsGuardRef.current ||
          token !== homeHydrationTokenRef.current
        ) {
          return;
        }
        setHomeScopeStatus((prev) => ({
          ...prev,
          collectionsLoading: false,
          collectionsError: e instanceof Error ? e.message : 'Unable to load saved collections',
        }));
      } finally {
        if (seq === homeCollectionsGuardRef.current) {
          homeCollectionsInFlightRef.current = false;
        }
      }
    },
    [hydrateHomeRouteIds],
  );

  const moderationTokenRef = useRef(0);
  const refreshModerationStatus = useCallback(async () => {
    const token = ++moderationTokenRef.current;
    if (!db || !state.activeUserId) {
      setModeration(DEFAULT_MODERATION_STATUS);
      return;
    }
    try {
      const next = await loadModerationStatus(db);
      if (token !== moderationTokenRef.current) return;
      setModeration(next);
    } catch {
      if (token !== moderationTokenRef.current) return;
      // Fail closed on read error so UI never assumes trust.
      setModeration({ isAdmin: false, isTrusted: false, supported: true });
    }
  }, [state.activeUserId]);

  useEffect(() => {
    if (!db || !state.activeUserId) {
      moderationTokenRef.current += 1;
      setModeration(DEFAULT_MODERATION_STATUS);
      return;
    }
    // Immediately invalidate previous user's cached role and fail closed while checking.
    setModeration({ isAdmin: false, isTrusted: false, supported: true });
    void refreshModerationStatus();

    const onFocus = () => {
      if (document.visibilityState === 'visible') {
        void refreshModerationStatus();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      moderationTokenRef.current += 1;
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [state.activeUserId, refreshModerationStatus]);

  const value: AppContextValue = {
    state,
    activeUser,
    distanceUnit,
    theme,
    useCurrentLocation,
    autoRoadRouting,
    activeLocation,
    activityMap,
    toast,
    notify,
    dismissToast,
    switchUser,
    updateProfile,
    setTheme,
    setDistanceUnit,
    setUseCurrentLocation,
    setAutoRoadRouting,
    setManualLocation,
    clearManualLocation,
    requestGpsLocation,
    tryAutoGpsOnHome,
    loadRouteCover,
    ensureRouteLoaded,
    refreshState,
    homeScope: homeScopeStatus,
    retryHomeLoad,
    hydrateHomeRouteIds,
    personalScope: personalScopeStatus,
    retryPersonalLoad,
    hydratePersonalRouteIds,
    moderation,
    refreshModerationStatus,
    getRouteStats,
    toggleVote,
    toggleBookmark,
    toggleCompletion,
    removeCompletion,
    addComment,
    addPhoto,
    addReport,
    createRoute,
    updateRoute,
    deleteRoute,
    resetDemoData,
  };

  const { pathname } = useLocation();
  pathnameRef.current = pathname;
  const onHome = isHomeRoute(pathname);
  const personalKind = getPersonalScopeKind(pathname);
  const onPersonal = personalKind !== null;
  const originKey = makeHomeOriginKey(activeLocation?.coords ?? null);

  // Scoped Personal Views (Favorites, My List, Profile): load only the signed-in rider's
  // own collections, own routes, and referenced route summaries in bounded batches.
  // Guests on /my-list?trip=<token> (or /favorites, /profile) make zero rider/global queries.
  useEffect(() => {
    if (!db || !onPersonal || !personalKind || fullLoadedRef.current) {
      setPersonalScopeStatus((prev) => (prev.active ? INITIAL_PERSONAL_SCOPE_STATUS : prev));
      return;
    }
    const expectedUserId = activeUser?.id ?? null;
    if (!expectedUserId) {
      setPersonalScopeStatus({
        active: true,
        loading: false,
        error: null,
        truncated: false,
      });
      return;
    }
    const flags = personalLoadedFlagsRef.current;
    const needsCollections = !flags.collections;
    const needsOwnRoutes = personalKind === 'profile' && !flags.ownRoutes;
    const needsTripRouteIds = personalKind === 'my-list' && !flags.tripRouteIds;
    if (!needsCollections && !needsOwnRoutes && !needsTripRouteIds) {
      setPersonalScopeStatus((prev) => (prev.active ? prev : { ...prev, active: true }));
      return;
    }
    const controller = new AbortController();
    void refreshPersonalCollections(expectedUserId, personalKind, controller.signal);
    return () => {
      controller.abort();
    };
  }, [onPersonal, personalKind, activeUser?.id, personalRetryTick, refreshPersonalCollections]);

  // Scoped Home: load signed-in rider's own bookmarks, completions, and ratings in capped batches.
  useEffect(() => {
    if (!db || !onHome || fullLoadedRef.current) return;
    const expectedUserId = activeUser?.id ?? null;
    if (!expectedUserId) {
      setHomeScopeStatus((prev) => ({
        ...prev,
        active: true,
        collectionsLoading: false,
        collectionsError: null,
        collectionsTruncated: false,
      }));
      return;
    }
    if (homeCollectionsLoadedRef.current) return;
    const controller = new AbortController();
    void refreshHomeCollections(expectedUserId, controller.signal);
    return () => {
      controller.abort();
    };
  }, [onHome, activeUser?.id, homeRetryTick, refreshHomeCollections]);

  // Silently refresh own Home collections (favorites, completions, ratings) when a
  // signed-in live Home tab regains focus/visibility or is restored from bfcache.
  useEffect(() => {
    if (!db || !onHome || fullLoadedRef.current || !activeUser?.id) return;
    const expectedUserId = activeUser.id;
    const coalescer = createHomeRefreshCoalescer({
      cooldownMs: HOME_REFRESH_COOLDOWN_MS,
      canRun: () =>
        document.visibilityState === 'visible' &&
        homeCollectionsLoadedRef.current &&
        !fullLoadedRef.current &&
        !busy.current &&
        isHomeRoute(pathnameRef.current),
      run: () => refreshHomeCollections(expectedUserId, undefined, { silent: true }),
    });
    homeCollectionsCoalescerRef.current = coalescer;
    if (homeCollectionsLastRefreshAtRef.current > 0) {
      coalescer.markRefreshed(homeCollectionsLastRefreshAtRef.current);
    }
    const detach = attachHomeRefreshListeners(() => {
      coalescer.trigger();
    });
    return () => {
      detach();
      coalescer.dispose();
      if (homeCollectionsCoalescerRef.current === coalescer) {
        homeCollectionsCoalescerRef.current = null;
      }
    };
  }, [onHome, activeUser?.id, refreshHomeCollections]);

  // Scoped Home: load bounded nearby route summaries via Explore RPC and scoped activity timestamps.
  useEffect(() => {
    if (!db || !onHome || fullLoadedRef.current) {
      setHomeScopeStatus((prev) => (prev.active ? { ...prev, active: false } : prev));
      return;
    }
    const client = db;
    const expectedUserId = activeUser?.id ?? null;
    const coords = activeLocation?.coords ?? null;
    if (!coords || !originKey) {
      homeNearbyGuardRef.current += 1;
      homeNearbyLoadedOriginRef.current = null;
      setState((prev) => {
        if (prev.routes.length === 0 && !prev.serverActivity) return prev;
        const merged = mergeHomeNearbyState(prev, homeBucketsRef.current, [], {});
        homeBucketsRef.current = merged.buckets;
        return merged.state;
      });
      setHomeScopeStatus((prev) => ({
        ...prev,
        active: true,
        nearbyLoading: false,
        nearbyError: null,
        nearbyOriginKey: '',
        nearbyTotal: 0,
        nearbyTruncated: false,
        nearbySource: null,
      }));
      return;
    }

    if (homeNearbyLoadedOriginRef.current === originKey) {
      setHomeScopeStatus((prev) => (prev.active ? prev : { ...prev, active: true }));
      return;
    }

    const controller = new AbortController();
    const seq = ++homeNearbyGuardRef.current;
    const token = homeHydrationTokenRef.current;

    setHomeScopeStatus((prev) => ({
      ...prev,
      active: true,
      nearbyLoading: true,
      nearbyError: null,
      nearbyOriginKey: originKey,
    }));

    (async () => {
      try {
        const nearby = await loadHomeNearbyRoutes(client, {
          origin: coords,
          radiusKm: HOME_RADIUS_KM,
          limit: HOME_NEARBY_LIMIT,
          signal: controller.signal,
        });
        if (
          controller.signal.aborted ||
          seq !== homeNearbyGuardRef.current ||
          token !== homeHydrationTokenRef.current
        ) {
          return;
        }
        const postSession = (await client.auth.getSession()).data.session;
        if (
          controller.signal.aborted ||
          seq !== homeNearbyGuardRef.current ||
          (postSession?.user.id ?? null) !== expectedUserId
        ) {
          return;
        }

        const nearbyIds = nearby.routes.map((r) => r.id);
        const scopedActivity =
          nearbyIds.length > 0
            ? await loadScopedRouteActivity(client, nearbyIds, { signal: controller.signal })
            : {};

        if (
          controller.signal.aborted ||
          seq !== homeNearbyGuardRef.current ||
          token !== homeHydrationTokenRef.current
        ) {
          return;
        }
        const finalSession = (await client.auth.getSession()).data.session;
        if (
          controller.signal.aborted ||
          fullLoadedRef.current ||
          seq !== homeNearbyGuardRef.current ||
          (finalSession?.user.id ?? null) !== expectedUserId
        ) {
          return;
        }

        homeNearbyLoadedOriginRef.current = originKey;
        setState((prev) => {
          if (fullLoadedRef.current) return prev;
          const merged = mergeHomeNearbyState(prev, homeBucketsRef.current, nearby.routes, scopedActivity);
          homeBucketsRef.current = merged.buckets;
          return merged.state;
        });
        setHomeScopeStatus((prev) => ({
          ...prev,
          active: true,
          nearbyLoading: false,
          nearbyError: null,
          nearbyOriginKey: originKey,
          nearbyTotal: nearby.total,
          nearbyTruncated: nearby.truncated,
          nearbySource: nearby.source,
        }));
      } catch (e) {
        if (
          controller.signal.aborted ||
          seq !== homeNearbyGuardRef.current ||
          token !== homeHydrationTokenRef.current
        ) {
          return;
        }
        setHomeScopeStatus((prev) => ({
          ...prev,
          active: true,
          nearbyLoading: false,
          nearbyError: e instanceof Error ? e.message : 'Unable to load nearby routes',
          nearbyOriginKey: originKey,
        }));
      }
    })();

    return () => {
      controller.abort();
    };
  }, [onHome, originKey, activeUser?.id, homeRetryTick]);

  const photoId = getRouteDetailId(pathname);
  const hasPhotoRoute = Boolean(photoId && state.routes.some(r => r.id === photoId));
  useEffect(() => {
    if (!db || !photoId || !hasPhotoRoute) return;
    let current = true;
    photosFor(db, photoId).then(photos => {
      if (current) {
        setState(s => ({
          ...s,
          photos: [...s.photos.filter(p => p.routeId !== photoId), ...photos],
        }));
      }
    }).catch(() => { if (current) notify('Could not load photos'); });
    return () => { current = false; };
  }, [photoId, hasPhotoRoute, activeUser?.id, notify]);

  const currentEnsureRouteLoaded = useCallback(async (routeId: string): Promise<EnsureRouteResult> => {
    if (!db) return 'not_found';
    const client = db;
    const expectedUserId = activeUser?.id ?? null;

    // Deduplicate concurrent scoped detail loads for the same (rider, route).
    const detailKey = `${expectedUserId ?? 'guest'}:${routeId}`;
    const existingDetail = inFlightDetailLoadsRef.current.get(detailKey);
    if (existingDetail && existingDetail.token === refreshTokenRef.current) {
      return existingDetail.promise;
    }

    const token = ++refreshTokenRef.current;
    const task = (async (): Promise<EnsureRouteResult> => {
      try {
        // 1. Check indexed primary key first so bad links never trigger extra reads.
        const exists = await routeExistsById(client, routeId);
        if (token !== refreshTokenRef.current) return 'stale';
        if (!exists) return 'not_found';

        // 2. Load strictly this route's detail slice (stable rank count, scoped interactions, public author names).
        const activeSession = (await client.auth.getSession()).data.session;
        if (token !== refreshTokenRef.current) return 'stale';
        const targetUser = activeSession?.user ?? null;
        if ((targetUser?.id ?? null) !== expectedUserId) return 'stale';

        const slice = await loadRouteDetailState(client, targetUser, routeId);
        if (token !== refreshTokenRef.current) return 'stale';

        const postSession = (await client.auth.getSession()).data.session;
        if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) {
          return 'stale';
        }
        if (!slice) return 'not_found';

        homeBucketsRef.current.detailIds.add(routeId);
        hydratedDetailIdsRef.current.add(routeId);
        setState((s) => ({
          ...mergeRouteDetailState(s, slice, expectedUserId),
          manualLocation: s.manualLocation,
        }));

        return 'found';
      } finally {
        if (inFlightDetailLoadsRef.current.get(detailKey)?.token === token) {
          inFlightDetailLoadsRef.current.delete(detailKey);
        }
      }
    })();

    inFlightDetailLoadsRef.current.set(detailKey, { token, promise: task });
    return task;
  }, [activeUser?.id]);

  // When navigating from a scoped Home summary card to /routes/:id, hydrate the full
  // route detail slice once (comments, authors, completions, reports, full stage details).
  useEffect(() => {
    if (!db || !photoId || fullLoadedRef.current || !hasPhotoRoute) return;
    if (hydratedDetailIdsRef.current.has(photoId) || attemptedDetailIdsRef.current.has(photoId)) {
      return;
    }
    const idForEffect = photoId;
    attemptedDetailIdsRef.current.add(idForEffect);
    void currentEnsureRouteLoaded(idForEffect).catch(() => {
      // Leave summary intact; RouteDetails allows retry on reload.
    });
    return () => {
      if (!hydratedDetailIdsRef.current.has(idForEffect)) {
        attemptedDetailIdsRef.current.delete(idForEffect);
      }
    };
  }, [photoId, hasPhotoRoute, currentEnsureRouteLoaded]);

  const currentRefreshState = useCallback(async () => {
    if (!db) return;
    const client = db;
    const token = ++refreshTokenRef.current;
    const expectedUserId = activeUser?.id ?? null;
    const activeSession = (await client.auth.getSession()).data.session;
    const targetUser = activeSession?.user ?? null;
    if (token !== refreshTokenRef.current || (targetUser?.id ?? null) !== expectedUserId) return;
    // Stay strictly scoped on Explore (/search) so refreshes never trigger global table reads.
    if (isSearchRoute(pathnameRef.current)) {
      needsFullReloadRef.current = true;
      homeCollectionsLoadedRef.current = false;
      personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
      if (!targetUser) return;
      const updatedProfile = await loadOwnProfile(client, targetUser);
      if (token !== refreshTokenRef.current) return;
      const postSession = (await client.auth.getSession()).data.session;
      if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
      setState((s) => {
        const exists = s.users.some((u) => u.id === updatedProfile.id);
        return {
          ...s,
          users: exists
            ? s.users.map((u) => (u.id === updatedProfile.id ? updatedProfile : u))
            : [updatedProfile, ...s.users],
        };
      });
      return;
    }
    // Stay strictly scoped on Home (/) when full catalog has not been loaded.
    if (isHomeRoute(pathnameRef.current) && !fullLoadedRef.current) {
      needsFullReloadRef.current = true;
      homeNearbyLoadedOriginRef.current = null;
      homeCollectionsLoadedRef.current = false;
      personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
      if (targetUser) {
        const updatedProfile = await loadOwnProfile(client, targetUser);
        if (token !== refreshTokenRef.current) return;
        const postSession = (await client.auth.getSession()).data.session;
        if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
        setState((s) => {
          const exists = s.users.some((u) => u.id === updatedProfile.id);
          return {
            ...s,
            users: exists
              ? s.users.map((u) => (u.id === updatedProfile.id ? updatedProfile : u))
              : [updatedProfile, ...s.users],
          };
        });
      }
      setHomeRetryTick((n) => n + 1);
      return;
    }
    // Stay strictly scoped on Favorites, My List, and Profile when full catalog has not been loaded.
    const currentPersonalKind = getPersonalScopeKind(pathnameRef.current);
    if (currentPersonalKind && !fullLoadedRef.current) {
      needsFullReloadRef.current = true;
      homeCollectionsLoadedRef.current = false;
      personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
      if (targetUser) {
        const updatedProfile = await loadOwnProfile(client, targetUser);
        if (token !== refreshTokenRef.current) return;
        const postSession = (await client.auth.getSession()).data.session;
        if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
        setState((s) => {
          const exists = s.users.some((u) => u.id === updatedProfile.id);
          return {
            ...s,
            users: exists
              ? s.users.map((u) => (u.id === updatedProfile.id ? updatedProfile : u))
              : [updatedProfile, ...s.users],
          };
        });
      }
      setPersonalRetryTick((n) => n + 1);
      return;
    }
    // Stay scoped on route details when full catalog has not been loaded.
    const detailId = getRouteDetailId(pathnameRef.current);
    if (detailId && !fullLoadedRef.current) {
      needsFullReloadRef.current = true;
      homeNearbyLoadedOriginRef.current = null;
      homeCollectionsLoadedRef.current = false;
      personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
      invalidateDetailCache(detailId);
      const slice = await loadRouteDetailState(client, targetUser, detailId);
      if (token !== refreshTokenRef.current) return;
      const postSession = (await client.auth.getSession()).data.session;
      if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
      if (!slice) return;
      homeBucketsRef.current.detailIds.add(detailId);
      hydratedDetailIdsRef.current.add(detailId);
      setState((s) => ({
        ...mergeRouteDetailState(s, slice, expectedUserId),
        manualLocation: s.manualLocation,
        photos: s.photos,
      }));
      return;
    }
    // Stay strictly scoped on ancillary paths (static, moderation, submissions,
    // create/edit), leaderboards, and unknown paths (which redirect home) when
    // the full catalog has not been loaded.
    const routeEditId = getRouteEditId(pathnameRef.current);
    if (
      !fullLoadedRef.current &&
      (routeEditId ||
        isAncillaryScopedRoute(pathnameRef.current) ||
        isLeaderboardsRoute(pathnameRef.current) ||
        !isKnownAppRoute(pathnameRef.current))
    ) {
      needsFullReloadRef.current = true;
      homeNearbyLoadedOriginRef.current = null;
      homeCollectionsLoadedRef.current = false;
      personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
      if (routeEditId) {
        invalidateDetailCache(routeEditId);
        const slice = await loadRouteDetailState(client, targetUser, routeEditId);
        if (token !== refreshTokenRef.current) return;
        const postSession = (await client.auth.getSession()).data.session;
        if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
        if (slice) {
          homeBucketsRef.current.detailIds.add(routeEditId);
          hydratedDetailIdsRef.current.add(routeEditId);
          setState((s) => ({
            ...mergeRouteDetailState(s, slice, expectedUserId),
            manualLocation: s.manualLocation,
            photos: s.photos,
          }));
        }
        return;
      }
      invalidateDetailCache();
      if (targetUser) {
        const updatedProfile = await loadOwnProfile(client, targetUser);
        if (token !== refreshTokenRef.current) return;
        const postSession = (await client.auth.getSession()).data.session;
        if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
        setState((s) => {
          const exists = s.users.some((u) => u.id === updatedProfile.id);
          return {
            ...s,
            users: exists
              ? s.users.map((u) => (u.id === updatedProfile.id ? updatedProfile : u))
              : [updatedProfile, ...s.users],
          };
        });
      }
      return;
    }
    const fresh = await loadState(client, targetUser);
    if (token !== refreshTokenRef.current) return;
    const postSession = (await client.auth.getSession()).data.session;
    if (token !== refreshTokenRef.current || (postSession?.user.id ?? null) !== expectedUserId) return;
    fullLoadedRef.current = true;
    needsFullReloadRef.current = false;
    setHomeScopeStatus(INITIAL_HOME_SCOPE_STATUS);
    setPersonalScopeStatus(INITIAL_PERSONAL_SCOPE_STATUS);
    setState((s) => ({
      ...fresh,
      manualLocation: s.activeUserId === fresh.activeUserId ? s.manualLocation : null,
      photos: s.photos.length > 0 ? s.photos : fresh.photos,
    }));
  }, [activeUser?.id, invalidateDetailCache]);

  if (db) {
    const client = db;
    const userId = activeUser?.id;
    value.ensureRouteLoaded = currentEnsureRouteLoaded;
    value.refreshState = currentRefreshState;
    async function write(
      operation: (id: string) => Promise<unknown>,
      message: string,
      after?: () => void,
      options?: { profileOnly?: boolean; deletedRouteId?: string; editedRouteId?: string },
    ) {
      if (!userId) { notify('Sign in from the rider menu first'); return false; }
      if (busy.current) { notify('Please wait for the previous save'); return false; }
      busy.current = true;
      if (!options?.profileOnly) {
        homeCollectionsMutationSeqRef.current += 1;
      }
      let saved = false;
      try {
        const session = (await client.auth.getSession()).data.session;
        if (session?.user.id !== userId) throw new Error('Sign in again to continue');
        await operation(userId);
        saved = true;
        after?.();
        const current = (await client.auth.getSession()).data.session;
        if (current?.user.id !== userId) return false;
        const writeToken = ++refreshTokenRef.current;
        const detailId = getRouteDetailId(pathnameRef.current);
        if (isSearchRoute(pathnameRef.current)) {
          if (!options?.profileOnly) {
            needsFullReloadRef.current = true;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            if (options?.deletedRouteId) {
              const removedId = options.deletedRouteId;
              homeNearbyLoadedOriginRef.current = null;
              invalidateDetailCache(removedId);
              homeBucketsRef.current.nearbyIds.delete(removedId);
              homeBucketsRef.current.collectionIds.delete(removedId);
              setState(s => removeRouteFromAppState(s, removedId));
            } else if (options?.editedRouteId) {
              homeNearbyLoadedOriginRef.current = null;
              invalidateDetailCache(options.editedRouteId);
            }
          }
          const updatedProfile = await loadOwnProfile(client, current.user);
          const postSession = (await client.auth.getSession()).data.session;
          if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
          setState(s => {
            const exists = s.users.some(u => u.id === updatedProfile.id);
            return {
              ...s,
              users: exists
                ? s.users.map(u => (u.id === updatedProfile.id ? updatedProfile : u))
                : [updatedProfile, ...s.users],
            };
          });
        } else if (isHomeRoute(pathnameRef.current) && !fullLoadedRef.current) {
          if (options?.profileOnly) {
            const updatedProfile = await loadOwnProfile(client, current.user);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            setState(s => {
              const exists = s.users.some(u => u.id === updatedProfile.id);
              return {
                ...s,
                users: exists
                  ? s.users.map(u => (u.id === updatedProfile.id ? updatedProfile : u))
                  : [updatedProfile, ...s.users],
              };
            });
          } else {
            needsFullReloadRef.current = true;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            if (options?.deletedRouteId) {
              const removedId = options.deletedRouteId;
              homeNearbyLoadedOriginRef.current = null;
              invalidateDetailCache(removedId);
              homeBucketsRef.current.nearbyIds.delete(removedId);
              homeBucketsRef.current.collectionIds.delete(removedId);
              setState(s => removeRouteFromAppState(s, removedId));
            } else if (options?.editedRouteId) {
              homeNearbyLoadedOriginRef.current = null;
              invalidateDetailCache(options.editedRouteId);
            }
            await refreshHomeCollections(userId);
          }
        } else if (isPersonalScopedRoute(pathnameRef.current) && !fullLoadedRef.current) {
          const activePersonalKind = getPersonalScopeKind(pathnameRef.current)!;
          if (options?.profileOnly) {
            const updatedProfile = await loadOwnProfile(client, current.user);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            setState(s => {
              const exists = s.users.some(u => u.id === updatedProfile.id);
              return {
                ...s,
                users: exists
                  ? s.users.map(u => (u.id === updatedProfile.id ? updatedProfile : u))
                  : [updatedProfile, ...s.users],
              };
            });
          } else if (options?.deletedRouteId) {
            const removedId = options.deletedRouteId;
            needsFullReloadRef.current = true;
            homeNearbyLoadedOriginRef.current = null;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            invalidateDetailCache(removedId);
            homeBucketsRef.current.nearbyIds.delete(removedId);
            homeBucketsRef.current.collectionIds.delete(removedId);
            setState(s => removeRouteFromAppState(s, removedId));
          } else {
            needsFullReloadRef.current = true;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            if (options?.editedRouteId) {
              homeNearbyLoadedOriginRef.current = null;
              invalidateDetailCache(options.editedRouteId);
            }
            await refreshPersonalCollections(userId, activePersonalKind);
          }
        } else if (detailId && !fullLoadedRef.current) {
          if (options?.profileOnly) {
            const updatedProfile = await loadOwnProfile(client, current.user);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            setState(s => {
              const exists = s.users.some(u => u.id === updatedProfile.id);
              return {
                ...s,
                users: exists
                  ? s.users.map(u => (u.id === updatedProfile.id ? updatedProfile : u))
                  : [updatedProfile, ...s.users],
              };
            });
          } else if (options?.deletedRouteId === detailId) {
            needsFullReloadRef.current = true;
            homeNearbyLoadedOriginRef.current = null;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            invalidateDetailCache(detailId);
            homeBucketsRef.current.nearbyIds.delete(detailId);
            homeBucketsRef.current.collectionIds.delete(detailId);
            setState(s => removeRouteFromAppState(s, detailId));
          } else {
            needsFullReloadRef.current = true;
            homeNearbyLoadedOriginRef.current = null;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            invalidateDetailCache(options?.editedRouteId ?? detailId);
            const slice = await loadRouteDetailState(client, current.user, detailId);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            if (slice) {
              homeBucketsRef.current.detailIds.add(detailId);
              hydratedDetailIdsRef.current.add(detailId);
              setState(s => ({
                ...mergeRouteDetailState(s, slice, userId),
                manualLocation: s.manualLocation,
                photos: s.photos,
              }));
            }
          }
        } else if (
          !fullLoadedRef.current &&
          (isAncillaryScopedRoute(pathnameRef.current) ||
            isLeaderboardsRoute(pathnameRef.current) ||
            !isKnownAppRoute(pathnameRef.current))
        ) {
          if (options?.profileOnly) {
            const updatedProfile = await loadOwnProfile(client, current.user);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            setState(s => {
              const exists = s.users.some(u => u.id === updatedProfile.id);
              return {
                ...s,
                users: exists
                  ? s.users.map(u => (u.id === updatedProfile.id ? updatedProfile : u))
                  : [updatedProfile, ...s.users],
              };
            });
          } else if (options?.deletedRouteId) {
            const removedId = options.deletedRouteId;
            needsFullReloadRef.current = true;
            homeNearbyLoadedOriginRef.current = null;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            invalidateDetailCache(removedId);
            homeBucketsRef.current.nearbyIds.delete(removedId);
            homeBucketsRef.current.collectionIds.delete(removedId);
            setState(s => removeRouteFromAppState(s, removedId));
          } else if (options?.editedRouteId) {
            const editedId = options.editedRouteId;
            needsFullReloadRef.current = true;
            homeNearbyLoadedOriginRef.current = null;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            invalidateDetailCache(editedId);
            const slice = await loadRouteDetailState(client, current.user, editedId);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            if (slice) {
              homeBucketsRef.current.detailIds.add(editedId);
              hydratedDetailIdsRef.current.add(editedId);
              setState(s => ({
                ...mergeRouteDetailState(s, slice, userId),
                manualLocation: s.manualLocation,
                photos: s.photos,
              }));
            }
          } else {
            needsFullReloadRef.current = true;
            homeNearbyLoadedOriginRef.current = null;
            homeCollectionsLoadedRef.current = false;
            personalLoadedFlagsRef.current = { collections: false, ownRoutes: false, tripRouteIds: false };
            invalidateDetailCache();
            const updatedProfile = await loadOwnProfile(client, current.user);
            const postSession = (await client.auth.getSession()).data.session;
            if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
            setState(s => {
              const exists = s.users.some(u => u.id === updatedProfile.id);
              return {
                ...s,
                users: exists
                  ? s.users.map(u => (u.id === updatedProfile.id ? updatedProfile : u))
                  : [updatedProfile, ...s.users],
              };
            });
          }
        } else {
          if (options?.deletedRouteId) {
            invalidateDetailCache(options.deletedRouteId);
          } else if (options?.editedRouteId) {
            invalidateDetailCache(options.editedRouteId);
          }
          const fresh = await loadState(client, current.user);
          const postSession = (await client.auth.getSession()).data.session;
          if (writeToken !== refreshTokenRef.current || postSession?.user.id !== userId) return false;
          fullLoadedRef.current = true;
          needsFullReloadRef.current = false;
          setHomeScopeStatus(INITIAL_HOME_SCOPE_STATUS);
          setPersonalScopeStatus(INITIAL_PERSONAL_SCOPE_STATUS);
          setState(s => ({
            ...fresh,
            manualLocation: s.activeUserId === fresh.activeUserId ? s.manualLocation : null,
            photos: s.photos,
          }));
        }
        notify(message);
        return true;
      } catch (e) {
        const code = (e as { code?: string }).code;
        notify(saved ? 'Saved. Reload to see the changes.' :
          code === '23503' ? 'Route still has linked contributions or history.' :
            code === 'PGRST202' ? 'Apply the RocketMoto v2 migration before saving.' :
              e instanceof Error ? e.message : 'Unable to save changes');
        return saved;
      } finally { busy.current = false; }
    }
    function toggle(table: string, routeId: string, remove: boolean) {
      return write(id => {
        const key = { route_id: routeId, user_id: id };
        return checked(remove ? client.from(table).delete().match(key).select('id').single() : client.from(table).insert(key));
      }, remove ? 'Removed' : 'Saved');
    }
    value.switchUser = () => { };
    value.resetDemoData = () => { };
    value.updateProfile = p => write(id => saveProfile(client, id, p), 'Profile updated', undefined, { profileOnly: true });
    value.setTheme = theme => userId ? value.updateProfile({ theme }) : setGuestTheme(theme);
    value.setDistanceUnit = nextUnit => {
      if (!userId) {
        setGuestDistanceUnit(nextUnit);
        writeGuestDistanceUnit(nextUnit);
        writeEffectiveDistanceUnit(nextUnit);
        notify(`Units set to ${nextUnit === 'mi' ? 'miles' : 'kilometers'}`);
        return;
      }
      return value.updateProfile({ distanceUnit: nextUnit });
    };
    value.setUseCurrentLocation = enabled => {
      if (!enabled) {
        gpsRequests.cancel();
        setGpsLocation(null);
      } else autoGpsAttemptedRef.current = false;
      if (!userId) {
        if (enabled) hadSignedInSession.current = false;
        setGuestUseCurrentLocation(enabled);
        notify(`Current location ${enabled ? 'enabled' : 'disabled'}`);
        return true;
      }
      return write(id => saveProfile(client, id, { useCurrentLocation: enabled }), `Current location ${enabled ? 'enabled' : 'disabled'}`, undefined, { profileOnly: true });
    };
    value.setAutoRoadRouting = enabled => {
      if (!userId) {
        setGuestAutoRoadRouting(enabled);
        notify(`Automatic road routing ${enabled ? 'enabled' : 'disabled'}`);
        return true;
      }
      return write(id => saveProfile(client, id, { autoRoadRouting: enabled }), `Automatic road routing ${enabled ? 'enabled' : 'disabled'}`, undefined, { profileOnly: true });
    };
    value.toggleVote = (id, v) => write(() => checked(client.rpc('vote_stage', { p_id: id, p_up: v === 1 })), 'Vote updated');
    value.toggleBookmark = id => toggle('route_bookmarks', id, state.bookmarks[userId ?? '']?.includes(id) ?? false);
    value.toggleCompletion = id => toggle('completed_routes', id, state.completions.some(c => c.userId === userId && c.routeId === id));
    value.removeCompletion = id => write(uid => checked(client.from('completed_routes').delete().match({ id, user_id: uid }).select('id').single()), 'Ride removed');
    const requiresModeration = moderation.supported && !moderation.isTrusted;
    async function checkRequiresModeration(): Promise<boolean> {
      if (!requiresModeration) return false;
      try {
        const fresh = await loadModerationStatus(client);
        setModeration(fresh);
        return fresh.supported && !fresh.isTrusted;
      } catch {
        setModeration({ isAdmin: false, isTrusted: false, supported: true });
        return true;
      }
    }
    value.addComment = async (route_id, content) =>
      (await checkRequiresModeration())
        ? write(
            () => submitPendingContribution(client, { kind: 'comment', targetRouteId: route_id, payload: { content: content.trim() } }),
            'Submitted for review. Your note will appear publicly once approved.',
            undefined,
            { profileOnly: true },
          )
        : write(user_id => checked(client.from('route_comments').insert({ user_id, route_id, content: content.trim() })), 'Note posted');
    value.addPhoto = async (route_id, url, caption) => {
      const media = normalizeMediaSource(url);
      if (!media || media.url.startsWith('blob:')) {
        notify('Use a web image URL, HTTPS YouTube link, or upload a photo');
        return false;
      }
      const photo = media.kind === 'photo' && media.url.startsWith('data:')
        ? { photo_blob: media.url }
        : { photo_url: media.url };
      if (await checkRequiresModeration()) {
        return write(
          () => submitPendingContribution(client, {
            kind: 'photo',
            targetRouteId: route_id,
            payload: { ...photo, caption: caption.trim() },
          }),
          'Submitted for review. Your media will appear publicly once approved.',
          undefined,
          { profileOnly: true },
        );
      }
      return write(() => {
        return checked(client.from('route_photos').insert({ route_id, caption, order: state.photos.filter(p => p.routeId === route_id).length, ...photo }));
      }, 'Saved to route gallery', () => {
        if (!isYouTubeUrl(url)) {
          invalidateCoverPhoto(route_id);
        }
        photosFor(client, route_id)
          .then(photos => setState(s => ({ ...s, photos: [...s.photos.filter(p => p.routeId !== route_id), ...photos] })))
          .catch(() => { });
      });
    };
    value.addReport = (route_id, reason, text) => write(user_id => checked(client.from('route_reports').insert({ route_id, user_id, details: '[' + reason + '] ' + text.trim() })), 'Report submitted');
    value.createRoute = async payload => {
      let id = '';
      const stamped = { ...payload, updatedAt: new Date().toISOString() };
      if (await checkRequiresModeration()) {
        const ok = await write(
          async () => {
            await submitPendingContribution(client, { kind: 'route_create', payload: stamped });
          },
          'Route submitted for review before publishing.',
          undefined,
          { profileOnly: true },
        );
        return ok ? { id: 'pending' } : null;
      }
      const ok = await write(async () => { id = await checked(client.rpc('save_stage', { p_id: null, p_data: stamped })); }, 'Route created');
      return ok && id ? { id } : null;
    };
    value.updateRoute = async (id, payload) => {
      const stamped = { ...payload, updatedAt: new Date().toISOString() };
      if (await checkRequiresModeration()) {
        return write(
          () => submitPendingContribution(client, { kind: 'route_edit', targetRouteId: id, payload: stamped }),
          'Edit submitted for review. The current public route stays live until approved.',
          undefined,
          { profileOnly: true },
        );
      }
      return write(() => checked(client.rpc('save_stage', { p_id: id, p_data: stamped })), 'Route updated', undefined, { editedRouteId: id });
    };
    value.deleteRoute = id => write(() => checked(client.rpc('delete_stage', { p_id: id })), 'Route deleted', () => invalidateCoverPhoto(id), { deletedRouteId: id });
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
