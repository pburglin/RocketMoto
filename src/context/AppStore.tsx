import { useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { Session } from '../components/Account';
import { db } from '../lib/backend';
import { checked, loadState, photosFor, saveProfile } from '../lib/repository';
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createSeedState } from '../data/seed';
import { haversineKm, nextStageNumber } from '../lib/geo';
import type {
  AppState,
  ComputedRouteStats,
  DistanceUnit,
  LatLng,
  RiderProfile,
  RouteItem,
  RouteReport,
  ThemeMode,
} from '../types';

const STORAGE_KEY = 'rocketmoto_v2_local_state_v2';

function loadInitialState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createSeedState();
    const parsed = JSON.parse(raw) as AppState;
    if (!parsed || parsed.version !== 2 || !Array.isArray(parsed.routes) || !Array.isArray(parsed.users)) {
      return createSeedState();
    }
    return parsed;
  } catch {
    return createSeedState();
  }
}

interface ToastState {
  message: string;
  id: number;
}

interface AppContextValue {
  state: AppState;
  activeUser: RiderProfile | null;
  distanceUnit: DistanceUnit;
  theme: ThemeMode;
  activeLocation: { label: string; coords: LatLng; source: 'gps' | 'manual' | 'profile' } | null;
  toast: ToastState | null;
  notify: (message: string) => void;
  dismissToast: () => void;
  switchUser: (userId: string | null) => void;
  updateProfile: (patch: Partial<Pick<RiderProfile, 'displayName' | 'bike' | 'bio' | 'homeBase' | 'homeCoords' | 'distanceUnit' | 'theme'>>) => void | Promise<boolean>;
  setTheme: (theme: ThemeMode) => void;
  setDistanceUnit: (unit: DistanceUnit) => void;
  setManualLocation: (label: string, coords: LatLng) => void;
  clearManualLocation: () => void;
  requestGpsLocation: () => Promise<{ ok: boolean; message: string }>;
  getRouteStats: (route: RouteItem) => ComputedRouteStats;
  toggleVote: (routeId: string, value: 1 | -1) => void;
  toggleBookmark: (routeId: string) => void;
  toggleCompletion: (routeId: string, note?: string) => void;
  removeCompletion: (completionId: string) => void;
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
  return <Session>{initial => <Store key={initial?.activeUserId ?? 'guest'} initial={initial}>{children}</Store>}</Session>;
}

function Store({ children, initial }: { children: React.ReactNode; initial?: AppState }) {
  const [state, setState] = useState<AppState>(() => initial ?? loadInitialState());
  const [gpsLocation, setGpsLocation] = useState<LatLng | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  const [storageWarningShown, setStorageWarningShown] = useState(false);

  const notify = useCallback((message: string) => {
    const id = Date.now();
    setToast({ message, id });
    window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 3400);
  }, []);

  useEffect(() => {
    if (db) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      if (storageWarningShown) setStorageWarningShown(false);
    } catch {
      if (!storageWarningShown) {
        setStorageWarningShown(true);
        notify('Browser storage full — latest changes were not persisted.');
      }
    }
  }, [state, storageWarningShown, notify]);

  const activeUser = useMemo(
    () => state.users.find((u) => u.id === state.activeUserId) ?? null,
    [state.users, state.activeUserId],
  );

  const [guestTheme, setGuestTheme] = useState<ThemeMode>('dark');
  const theme: ThemeMode = activeUser?.theme ?? guestTheme;
  const distanceUnit: DistanceUnit = activeUser?.distanceUnit ?? 'mi';

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', theme === 'dark' ? '#0d0c0b' : '#f3ede4');
    }
  }, [theme]);

  const activeLocation = useMemo(() => {
    if (state.manualLocation) {
      return { label: state.manualLocation.label, coords: state.manualLocation.coords, source: 'manual' as const };
    }
    if (gpsLocation) {
      return { label: 'Current GPS location', coords: gpsLocation, source: 'gps' as const };
    }
    if (activeUser?.homeCoords) {
      return { label: activeUser.homeBase, coords: activeUser.homeCoords, source: 'profile' as const };
    }
    return null;
  }, [state.manualLocation, gpsLocation, activeUser]);

  const dismissToast = useCallback(() => setToast(null), []);

  const switchUser = useCallback(
    (userId: string | null) => {
      setState((prev) => ({ ...prev, activeUserId: userId }));
      if (userId) {
        const rider = state.users.find((u) => u.id === userId);
        notify(`Signed in as ${rider?.displayName ?? 'rider'} (local demo)`);
      } else {
        notify('Viewing as guest');
      }
    },
    [notify, state.users],
  );

  const updateProfile = useCallback(
    (patch: Partial<Pick<RiderProfile, 'displayName' | 'bike' | 'bio' | 'homeBase' | 'homeCoords' | 'distanceUnit' | 'theme'>>) => {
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
      setState((prev) => {
        if (!prev.activeUserId) return prev;
        return {
          ...prev,
          users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, theme: nextTheme } : u)),
        };
      });
    },
    [],
  );

  const setDistanceUnit = useCallback(
    (unit: DistanceUnit) => {
      setState((prev) => {
        if (!prev.activeUserId) return prev;
        return {
          ...prev,
          users: prev.users.map((u) => (u.id === prev.activeUserId ? { ...u, distanceUnit: unit } : u)),
        };
      });
      notify(`Units set to ${unit === 'mi' ? 'miles' : 'kilometers'}`);
    },
    [notify],
  );

  const setManualLocation = useCallback(
    (label: string, coords: LatLng) => {
      setState((prev) => ({ ...prev, manualLocation: { label, coords } }));
      notify(`Location set to ${label}`);
    },
    [notify],
  );

  const clearManualLocation = useCallback(() => {
    setState((prev) => ({ ...prev, manualLocation: null }));
    setGpsLocation(null);
    notify('Custom location cleared');
  }, [notify]);

  const requestGpsLocation = useCallback(async (): Promise<{ ok: boolean; message: string }> => {
    if (!('geolocation' in navigator)) {
      return { ok: false, message: 'Geolocation is not supported in this browser. Enter an Arizona city or ZIP instead.' };
    }
    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const coords = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setGpsLocation(coords);
          setState((prev) => ({ ...prev, manualLocation: null }));
          notify('Using your current location');
          resolve({ ok: true, message: 'Location updated from browser GPS.' });
        },
        () => {
          resolve({
            ok: false,
            message: 'Location permission denied. Enter an Arizona city, ZIP code, or lat,lng pair.',
          });
        },
        { timeout: 6000, enableHighAccuracy: false },
      );
    });
  }, [notify]);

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
      setState((prev) => {
        const existing = prev.ratings.find((r) => r.routeId === routeId && r.userId === activeUser.id);
        let nextRatings = prev.ratings.filter((r) => !(r.routeId === routeId && r.userId === activeUser.id));
        if (!existing || existing.value !== value) {
          nextRatings = [...nextRatings, { routeId, userId: activeUser.id, value }];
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
      notify('Comment posted');
    },
    [activeUser, notify],
  );

  const addPhoto = useCallback(
    (routeId: string, url: string, caption: string) => {
      if (!activeUser || !url.trim()) return;
      setState((prev) => ({
        ...prev,
        photos: [
          {
            id: `p-${Date.now()}`,
            routeId,
            url: url.trim(),
            caption: caption.trim(),
            uploadedBy: activeUser.id,
            createdAt: new Date().toISOString(),
          },
          ...prev.photos,
        ],
      }));
      notify('Photo added to stage');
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
      notify('Report saved locally for review');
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
      const created: RouteItem = {
        ...payload,
        id,
        stageNumber: nextNum,
        createdBy: activeUser.id,
        createdAt: new Date().toISOString(),
        baseUpvotes: 1,
        baseDownvotes: 0,
      };
      setState((prev) => ({
        ...prev,
        routes: [...prev.routes, created],
      }));
      notify(`Created stage ${nextNum}: ${created.shortTitle}`);
      return created;
    },
    [activeUser, notify, state.routes.length],
  );

  const updateRoute = useCallback(
    (routeId: string, patch: Partial<Omit<RouteItem, 'id' | 'createdBy' | 'createdAt'>>): boolean => {
      if (!activeUser) return false;
      const existing = state.routes.find((r) => r.id === routeId);
      if (!existing || existing.createdBy !== activeUser.id) return false;
      setState((prev) => ({
        ...prev,
        routes: prev.routes.map((r) => (r.id === routeId ? { ...r, ...patch } : r)),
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
    const fresh = createSeedState();
    setState(fresh);
    setGpsLocation(null);
    notify('Local demo data reset');
  }, [notify]);

  const value: AppContextValue = {
    state,
    activeUser,
    distanceUnit,
    theme,
    activeLocation,
    toast,
    notify,
    dismissToast,
    switchUser,
    updateProfile,
    setTheme,
    setDistanceUnit,
    setManualLocation,
    clearManualLocation,
    requestGpsLocation,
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

  const busy = useRef(false);
  const { pathname } = useLocation();
  const photoId = pathname.match(/^\/routes\/([^/]+)\/?$/)?.[1];
  useEffect(() => {
    if (!db || !photoId || !state.routes.some(r => r.id === photoId)) return;
    let current = true;
    photosFor(db, photoId).then(photos => {
      if (current) setState(s => ({ ...s, photos }));
    }).catch(() => { if (current) notify('Could not load photos') });
    return () => { current = false };
  }, [photoId, state.routes, notify]);

  if (db) {
    const client = db;
    const userId = activeUser?.id;
    async function write(operation: (id: string) => Promise<unknown>, message: string) {
      if (!userId) { notify('Sign in from the rider menu first'); return false; }
      if (busy.current) { notify('Please wait for the previous save'); return false; }
      busy.current = true;
      let saved = false;
      try {
        const session = (await client.auth.getSession()).data.session;
        if (session?.user.id !== userId) throw new Error('Sign in again to continue');
        await operation(userId);
        saved = true;
        const current = (await client.auth.getSession()).data.session;
        if (current?.user.id !== userId) return false;
        const fresh = await loadState(client, current.user);
        setState(s => ({ ...fresh, manualLocation: s.manualLocation, photos: s.photos }));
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
    value.updateProfile = p => write(id => saveProfile(client, id, p), 'Profile updated');
    value.setTheme = theme => userId ? value.updateProfile({ theme }) : setGuestTheme(theme);
    value.setDistanceUnit = distanceUnit => value.updateProfile({ distanceUnit });
    value.toggleVote = (id, v) => write(() => checked(client.rpc('vote_stage', { p_id: id, p_up: v === 1 })), 'Vote updated');
    value.toggleBookmark = id => toggle('route_bookmarks', id, state.bookmarks[userId ?? '']?.includes(id) ?? false);
    value.toggleCompletion = id => toggle('completed_routes', id, state.completions.some(c => c.userId === userId && c.routeId === id));
    value.removeCompletion = id => write(uid => checked(client.from('completed_routes').delete().match({ id, user_id: uid }).select('id').single()), 'Ride removed');
    value.addComment = (route_id, content) => write(user_id => checked(client.from('route_comments').insert({ user_id, route_id, content: content.trim() })), 'Comment posted');
    value.addPhoto = (route_id, url, caption) => write(() => {
      const image = url.trim();
      if (!/^(https?:\/\/|data:image\/(png|jpeg|gif|webp|avif);base64,)/i.test(image)) throw new Error('Use a web image URL or upload a photo');
      const photo = image.startsWith('data:') ? { photo_blob: image } : { photo_url: image };
      return checked(client.from('route_photos').insert({ route_id, caption, order: state.photos.length, ...photo }));
    }, 'Photo saved');
    value.addReport = (route_id, reason, text) => write(user_id => checked(client.from('route_reports').insert({ route_id, user_id, details: '[' + reason + '] ' + text.trim() })), 'Report submitted');
    value.createRoute = async payload => {
      let id = '';
      const ok = await write(async () => { id = await checked(client.rpc('save_stage', { p_id: null, p_data: payload })); }, 'Route created');
      return ok && id ? { id } : null;
    };
    value.updateRoute = (id, payload) => write(() => checked(client.rpc('save_stage', { p_id: id, p_data: payload })), 'Route updated');
    value.deleteRoute = id => write(() => checked(client.rpc('delete_stage', { p_id: id })), 'Route deleted');
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
