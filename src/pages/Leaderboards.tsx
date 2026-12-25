import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, ShieldCheck, ThumbsUp, X } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { db } from '../lib/backend';
import { formatDistance } from '../lib/geo';
import { normalizeDisplayText } from '../lib/artwork';
import {
  LEADERBOARD_PAGE_SIZE,
  paginateRows,
  rankContributorRoutes,
  rankTopContributors,
  rankTopRoutes,
  type LeaderboardDemoRider,
} from '../lib/leaderboards';
import { evaluateSyntheticRetirementPolicy } from '../lib/leaderboardPolicy';
import {
  dedupeLeaderboardItems,
  evaluatePagedSyntheticPolicy,
  loadBoundedLeaderboardDemoRiders,
  loadLeaderboardContributorsPage,
  loadLeaderboardRoutesPage,
  type LeaderboardContributorIdentity,
  type LeaderboardContributorSummary,
  type LeaderboardRouteSummary,
} from '../lib/leaderboardScope';
import '../styles/tripPassport.css';

interface PagedSectionState<T> {
  items: T[];
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  unavailable: boolean;
}

function emptySection<T>(loading = false): PagedSectionState<T> {
  return {
    items: [],
    hasMore: false,
    loading,
    loadingMore: false,
    error: null,
    unavailable: false,
  };
}

export function Leaderboards() {
  const { state, activeUser, distanceUnit, getRouteStats } = useApp();
  const [searchParams] = useSearchParams();
  const selectedContributorId = searchParams.get('contributor')?.trim() || '';
  const sessionKey = activeUser?.id ?? 'guest';

  // Demo-mode pagination counts
  const [routesVisible, setRoutesVisible] = useState(LEADERBOARD_PAGE_SIZE);
  const [contributorsVisible, setContributorsVisible] = useState(LEADERBOARD_PAGE_SIZE);
  const [contributorRoutesVisible, setContributorRoutesVisible] = useState(LEADERBOARD_PAGE_SIZE);

  // Live bounded RPC state
  const [demoRiders, setDemoRiders] = useState<LeaderboardDemoRider[]>([]);
  const [retryTick, setRetryTick] = useState(0);
  const [liveRoutes, setLiveRoutes] = useState<PagedSectionState<LeaderboardRouteSummary>>(() =>
    emptySection(Boolean(db)),
  );
  const [liveContributors, setLiveContributors] = useState<
    PagedSectionState<LeaderboardContributorSummary> & {
      total: number;
      activeContributorCount: number;
      realCompletionCount: number;
    }
  >(() => ({
    ...emptySection(Boolean(db)),
    total: 0,
    activeContributorCount: 0,
    realCompletionCount: 0,
  }));
  const [liveContributorRoutes, setLiveContributorRoutes] = useState<
    PagedSectionState<LeaderboardRouteSummary> & {
      contributor: LeaderboardContributorIdentity | null;
    }
  >(() => ({
    ...emptySection(false),
    contributor: null,
  }));

  const sessionGenRef = useRef(0);
  const contributorGenRef = useRef(0);
  const contributorPanelRef = useRef<HTMLElement | null>(null);
  const contributorHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Reset all live/paginated state immediately whenever the signed-in rider changes
  // (including sign-out) so stale page data can never remain visible.
  useEffect(() => {
    sessionGenRef.current += 1;
    contributorGenRef.current += 1;
    setRoutesVisible(LEADERBOARD_PAGE_SIZE);
    setContributorsVisible(LEADERBOARD_PAGE_SIZE);
    setContributorRoutesVisible(LEADERBOARD_PAGE_SIZE);
    setDemoRiders([]);
    setLiveRoutes(emptySection(Boolean(db)));
    setLiveContributors({
      ...emptySection(Boolean(db)),
      total: 0,
      activeContributorCount: 0,
      realCompletionCount: 0,
    });
    setLiveContributorRoutes({
      ...emptySection(Boolean(db && selectedContributorId)),
      contributor: null,
    });
  }, [sessionKey]);

  // Initial bounded load of top routes, contributors, and optional demo placeholder list.
  useEffect(() => {
    if (!db) return;
    const client = db;
    const controller = new AbortController();
    const gen = ++sessionGenRef.current;

    setLiveRoutes(emptySection(true));
    setLiveContributors({
      ...emptySection(true),
      total: 0,
      activeContributorCount: 0,
      realCompletionCount: 0,
    });

    loadLeaderboardRoutesPage(client, {
      limit: LEADERBOARD_PAGE_SIZE,
      offset: 0,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || gen !== sessionGenRef.current) return;
        if (res.status === 'unavailable') {
          setLiveRoutes({
            ...emptySection(false),
            unavailable: true,
          });
          return;
        }
        setLiveRoutes({
          items: res.items,
          hasMore: res.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
          unavailable: false,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || gen !== sessionGenRef.current) return;
        setLiveRoutes({
          ...emptySection(false),
          error: err instanceof Error ? err.message : 'Unable to load route rankings.',
        });
      });

    loadLeaderboardContributorsPage(client, {
      limit: LEADERBOARD_PAGE_SIZE,
      offset: 0,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || gen !== sessionGenRef.current) return;
        if (res.status === 'unavailable') {
          setLiveContributors({
            ...emptySection(false),
            unavailable: true,
            total: 0,
            activeContributorCount: 0,
            realCompletionCount: 0,
          });
          return;
        }
        setLiveContributors({
          items: res.items,
          hasMore: res.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
          unavailable: false,
          total: res.total,
          activeContributorCount: res.activeContributorCount,
          realCompletionCount: res.realCompletionCount,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || gen !== sessionGenRef.current) return;
        setLiveContributors({
          ...emptySection(false),
          error: err instanceof Error ? err.message : 'Unable to load contributor rankings.',
          total: 0,
          activeContributorCount: 0,
          realCompletionCount: 0,
        });
      });

    loadBoundedLeaderboardDemoRiders(client, { signal: controller.signal })
      .then((rows) => {
        if (controller.signal.aborted || gen !== sessionGenRef.current) return;
        setDemoRiders(rows);
      })
      .catch(() => {
        if (controller.signal.aborted || gen !== sessionGenRef.current) return;
        setDemoRiders([]);
      });

    return () => {
      controller.abort();
    };
  }, [sessionKey, retryTick]);

  // Selected contributor routes load (live bounded RPC + focus/scroll behavior).
  useEffect(() => {
    setContributorRoutesVisible(LEADERBOARD_PAGE_SIZE);
    if (!selectedContributorId) {
      contributorGenRef.current += 1;
      setLiveContributorRoutes({
        ...emptySection(false),
        contributor: null,
      });
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      contributorHeadingRef.current?.focus({ preventScroll: true });
      contributorPanelRef.current?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    });

    if (!db) {
      return () => window.cancelAnimationFrame(rafId);
    }

    const client = db;
    const controller = new AbortController();
    const gen = ++contributorGenRef.current;

    setLiveContributorRoutes({
      ...emptySection(true),
      contributor: null,
    });

    loadLeaderboardRoutesPage(client, {
      limit: LEADERBOARD_PAGE_SIZE,
      offset: 0,
      contributorId: selectedContributorId,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || gen !== contributorGenRef.current) return;
        if (res.status === 'unavailable') {
          setLiveContributorRoutes({
            ...emptySection(false),
            unavailable: true,
            contributor: null,
          });
          return;
        }
        setLiveContributorRoutes({
          items: res.items,
          hasMore: res.hasMore,
          loading: false,
          loadingMore: false,
          error: null,
          unavailable: false,
          contributor: res.contributor,
        });
      })
      .catch((err) => {
        if (controller.signal.aborted || gen !== contributorGenRef.current) return;
        setLiveContributorRoutes({
          ...emptySection(false),
          error: err instanceof Error ? err.message : 'Unable to load contributor routes.',
          contributor: null,
        });
      });

    return () => {
      window.cancelAnimationFrame(rafId);
      controller.abort();
    };
  }, [selectedContributorId, sessionKey, retryTick]);

  const loadMoreRoutes = useCallback(() => {
    if (!db) {
      setRoutesVisible((prev) => prev + LEADERBOARD_PAGE_SIZE);
      return;
    }
    if (liveRoutes.loading || liveRoutes.loadingMore || !liveRoutes.hasMore) return;
    const client = db;
    const gen = sessionGenRef.current;
    const nextOffset = liveRoutes.items.length;

    setLiveRoutes((prev) => ({ ...prev, loadingMore: true, error: null }));
    loadLeaderboardRoutesPage(client, {
      limit: LEADERBOARD_PAGE_SIZE,
      offset: nextOffset,
    })
      .then((res) => {
        if (gen !== sessionGenRef.current) return;
        if (res.status === 'unavailable') {
          setLiveRoutes((prev) => ({ ...prev, loadingMore: false, hasMore: false, unavailable: true }));
          return;
        }
        setLiveRoutes((prev) => ({
          ...prev,
          items: dedupeLeaderboardItems(prev.items, res.items),
          hasMore: res.hasMore,
          loadingMore: false,
          error: null,
        }));
      })
      .catch((err) => {
        if (gen !== sessionGenRef.current) return;
        setLiveRoutes((prev) => ({
          ...prev,
          loadingMore: false,
          error: err instanceof Error ? err.message : 'Unable to load more routes.',
        }));
      });
  }, [liveRoutes.hasMore, liveRoutes.items.length, liveRoutes.loading, liveRoutes.loadingMore]);

  const loadMoreContributors = useCallback(() => {
    if (!db) {
      setContributorsVisible((prev) => prev + LEADERBOARD_PAGE_SIZE);
      return;
    }
    if (liveContributors.loading || liveContributors.loadingMore || !liveContributors.hasMore) return;
    const client = db;
    const gen = sessionGenRef.current;
    const nextOffset = liveContributors.items.length;

    setLiveContributors((prev) => ({ ...prev, loadingMore: true, error: null }));
    loadLeaderboardContributorsPage(client, {
      limit: LEADERBOARD_PAGE_SIZE,
      offset: nextOffset,
    })
      .then((res) => {
        if (gen !== sessionGenRef.current) return;
        if (res.status === 'unavailable') {
          setLiveContributors((prev) => ({ ...prev, loadingMore: false, hasMore: false, unavailable: true }));
          return;
        }
        setLiveContributors((prev) => ({
          ...prev,
          items: dedupeLeaderboardItems(prev.items, res.items),
          hasMore: res.hasMore,
          loadingMore: false,
          error: null,
          total: res.total,
          activeContributorCount: res.activeContributorCount,
          realCompletionCount: res.realCompletionCount,
        }));
      })
      .catch((err) => {
        if (gen !== sessionGenRef.current) return;
        setLiveContributors((prev) => ({
          ...prev,
          loadingMore: false,
          error: err instanceof Error ? err.message : 'Unable to load more contributors.',
        }));
      });
  }, [
    liveContributors.hasMore,
    liveContributors.items.length,
    liveContributors.loading,
    liveContributors.loadingMore,
  ]);

  const loadMoreContributorRoutes = useCallback(() => {
    if (!db) {
      setContributorRoutesVisible((prev) => prev + LEADERBOARD_PAGE_SIZE);
      return;
    }
    if (
      !selectedContributorId ||
      liveContributorRoutes.loading ||
      liveContributorRoutes.loadingMore ||
      !liveContributorRoutes.hasMore
    ) {
      return;
    }
    const client = db;
    const gen = contributorGenRef.current;
    const nextOffset = liveContributorRoutes.items.length;

    setLiveContributorRoutes((prev) => ({ ...prev, loadingMore: true, error: null }));
    loadLeaderboardRoutesPage(client, {
      limit: LEADERBOARD_PAGE_SIZE,
      offset: nextOffset,
      contributorId: selectedContributorId,
    })
      .then((res) => {
        if (gen !== contributorGenRef.current) return;
        if (res.status === 'unavailable') {
          setLiveContributorRoutes((prev) => ({ ...prev, loadingMore: false, hasMore: false, unavailable: true }));
          return;
        }
        setLiveContributorRoutes((prev) => ({
          ...prev,
          items: dedupeLeaderboardItems(prev.items, res.items),
          hasMore: res.hasMore,
          loadingMore: false,
          error: null,
        }));
      })
      .catch((err) => {
        if (gen !== contributorGenRef.current) return;
        setLiveContributorRoutes((prev) => ({
          ...prev,
          loadingMore: false,
          error: err instanceof Error ? err.message : 'Unable to load more routes.',
        }));
      });
  }, [
    liveContributorRoutes.hasMore,
    liveContributorRoutes.items.length,
    liveContributorRoutes.loading,
    liveContributorRoutes.loadingMore,
    selectedContributorId,
  ]);

  // Demo-mode memoized rankings (unused when db is live).
  const demoTopRoutes = useMemo(
    () => (db ? [] : rankTopRoutes(state.routes, getRouteStats)),
    [state.routes, getRouteStats],
  );
  const demoTopRiders = useMemo(
    () => (db ? [] : rankTopContributors(state.users, state.routes, state.completions, state.comments)),
    [state.users, state.routes, state.completions, state.comments],
  );
  const demoSelectedContributor = useMemo(
    () => (!db && selectedContributorId ? state.users.find((u) => u.id === selectedContributorId) ?? null : null),
    [state.users, selectedContributorId],
  );
  const demoContributorRoutes = useMemo(
    () => (!db && selectedContributorId ? rankContributorRoutes(state.routes, selectedContributorId, getRouteStats) : []),
    [state.routes, selectedContributorId, getRouteStats],
  );
  const demoSyntheticPolicy = useMemo(
    () => (db ? null : evaluateSyntheticRetirementPolicy(demoTopRiders, [])),
    [demoTopRiders],
  );

  // Live synthetic retirement policy using server-reported global counts.
  const liveSyntheticPolicy = useMemo(() => {
    if (!db) return null;
    return evaluatePagedSyntheticPolicy({
      loadedRealUsernames: liveContributors.items.map((item) => item.username),
      realRiderCount: liveContributors.total,
      activeContributorCount: liveContributors.activeContributorCount,
      realCompletionCount: liveContributors.realCompletionCount,
      hasMoreReal: liveContributors.hasMore,
      demoRiders,
    });
  }, [
    demoRiders,
    liveContributors.activeContributorCount,
    liveContributors.hasMore,
    liveContributors.items,
    liveContributors.realCompletionCount,
    liveContributors.total,
  ]);

  const demoRoutesPage = paginateRows(demoTopRoutes, routesVisible);
  const demoRidersPage = paginateRows(demoSyntheticPolicy?.rows ?? [], contributorsVisible);
  const demoContributorPage = paginateRows(demoContributorRoutes, contributorRoutesVisible);

  const displayedRoutes: LeaderboardRouteSummary[] = db
    ? liveRoutes.items
    : demoRoutesPage.items.map(({ route, stats }) => ({
        id: route.id,
        title: route.title,
        region: route.region,
        distanceKm: route.distanceKm,
        upvotes: stats.upvotes,
        downvotes: stats.downvotes,
        score: stats.score,
        completionCount: stats.completionCount,
      }));
  const routesHasMore = db ? liveRoutes.hasMore : demoRoutesPage.hasMore;

  const displayedContributorRoutes: LeaderboardRouteSummary[] = db
    ? liveContributorRoutes.items
    : demoContributorPage.items.map(({ route, stats }) => ({
        id: route.id,
        title: route.title,
        region: route.region,
        distanceKm: route.distanceKm,
        upvotes: stats.upvotes,
        downvotes: stats.downvotes,
        score: stats.score,
        completionCount: stats.completionCount,
      }));
  const contributorRoutesHasMore = db ? liveContributorRoutes.hasMore : demoContributorPage.hasMore;

  const contributorDisplayName = db
    ? liveContributorRoutes.contributor?.username ?? null
    : demoSelectedContributor?.displayName ?? null;
  const contributorFound = Boolean(contributorDisplayName);

  const activePolicy = db ? liveSyntheticPolicy : demoSyntheticPolicy;
  const showUnavailableBanner = Boolean(db && (liveRoutes.unavailable || liveContributors.unavailable));

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">Leaderboards</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            Rankings based on genuine rides and rider contributions.
          </p>
        </div>
      </div>

      {showUnavailableBanner && (
        <div className="notice" role="status" style={{ marginBottom: '1rem' }}>
          <span>
            Paginated leaderboards require the latest database migration. No unbounded scan was performed.
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setRetryTick((n) => n + 1)}
          >
            Retry
          </button>
        </div>
      )}

      {db &&
        activePolicy &&
        !liveContributors.loading &&
        !liveContributors.unavailable &&
        (activePolicy.syntheticAvailableCount > 0 || activePolicy.status === 'retired') && (
          <div
            className={`notice leaderboard-policy-banner${activePolicy.status === 'retired' ? ' notice-ok' : ''}`}
            role="status"
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <ShieldCheck size={16} aria-hidden="true" />
              <span>{activePolicy.explanation}</span>
            </span>
            <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-dim)', fontWeight: 700 }}>
              {activePolicy.activeContributorCount} active · {activePolicy.realCompletionCount} completed rides
              {activePolicy.syntheticShownCount > 0
                ? ` · ${activePolicy.syntheticShownCount} demo placeholder${activePolicy.syntheticShownCount === 1 ? '' : 's'}`
                : ''}
            </span>
          </div>
        )}

      {selectedContributorId && (
        <section
          ref={contributorPanelRef}
          className="panel leaderboard-contributor-panel"
          style={{ marginBottom: '1.5rem' }}
          aria-label="Selected contributor routes"
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '1rem' }}>
            <h2
              ref={contributorHeadingRef}
              tabIndex={-1}
              className="panel-title"
              style={{ margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}
            >
              <Award size={18} color="var(--course)" aria-hidden="true" />
              {contributorDisplayName
                ? `Routes by ${contributorDisplayName}`
                : 'Contributor routes'}
            </h2>
            <Link to="/leaderboards" className="btn btn-ghost btn-sm">
              <X size={14} aria-hidden="true" />
              Clear
            </Link>
          </div>

          {db && liveContributorRoutes.loading ? (
            <p role="status" style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              Loading contributor routes…
            </p>
          ) : db && liveContributorRoutes.unavailable ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              Contributor rankings are unavailable until the leaderboard migration is applied.
            </p>
          ) : db && liveContributorRoutes.error ? (
            <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.9rem' }}>{liveContributorRoutes.error}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetryTick((n) => n + 1)}>
                Retry
              </button>
            </div>
          ) : !contributorFound ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              No rider was found for that ID.
            </p>
          ) : displayedContributorRoutes.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              {contributorDisplayName} has not created any routes yet.
            </p>
          ) : (
            <>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Route</th>
                      <th scope="col">Length</th>
                      <th scope="col">Votes</th>
                      <th scope="col">Ridden</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedContributorRoutes.map((route, i) => (
                      <tr key={route.id}>
                        <td className="tabular font-display" style={{ fontWeight: 800, color: i === 0 ? 'var(--course)' : 'var(--ink-dim)' }}>
                          {String(i + 1).padStart(2, '0')}
                        </td>
                        <td>
                          <Link to={`/routes/${route.id}`} className="leaderboard-link">
                            {normalizeDisplayText(route.title)}
                          </Link>
                          {route.region && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>{normalizeDisplayText(route.region)}</div>
                          )}
                        </td>
                        <td className="tabular">{formatDistance(route.distanceKm, distanceUnit)}</td>
                        <td className="tabular" style={{ fontWeight: 700, color: 'var(--course)' }}>{route.score}</td>
                        <td className="tabular">{route.completionCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {contributorRoutesHasMore && (
                <div className="leaderboard-more-wrap">
                  <button
                    type="button"
                    className="leaderboard-more-btn"
                    onClick={loadMoreContributorRoutes}
                    disabled={Boolean(db && liveContributorRoutes.loadingMore)}
                    aria-label={`Show more routes by ${contributorDisplayName}`}
                  >
                    {db && liveContributorRoutes.loadingMore ? 'Loading…' : 'More'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <div className="detail-grid" style={{ alignItems: 'start' }}>
        <section className="panel" aria-label="Top routes by score">
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ThumbsUp size={18} color="var(--course)" aria-hidden="true" />
            Top routes by score
          </h2>
          {db && liveRoutes.loading ? (
            <p role="status" style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              Loading top routes…
            </p>
          ) : db && liveRoutes.unavailable ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              Top routes are unavailable until the leaderboard migration is applied.
            </p>
          ) : db && liveRoutes.error && displayedRoutes.length === 0 ? (
            <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.9rem' }}>{liveRoutes.error}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetryTick((n) => n + 1)}>
                Retry
              </button>
            </div>
          ) : displayedRoutes.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              No routes ranked yet.
            </p>
          ) : (
            <>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">Route</th>
                      <th scope="col">Length</th>
                      <th scope="col">Score</th>
                      <th scope="col">Ridden</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedRoutes.map((route, i) => (
                      <tr key={route.id}>
                        <td className="tabular font-display" style={{ fontWeight: 800, color: i === 0 ? 'var(--course)' : 'var(--ink-dim)' }}>
                          {String(i + 1).padStart(2, '0')}
                        </td>
                        <td>
                          <Link to={`/routes/${route.id}`} className="leaderboard-link">
                            {normalizeDisplayText(route.title)}
                          </Link>
                          {route.region && (
                            <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>{normalizeDisplayText(route.region)}</div>
                          )}
                        </td>
                        <td className="tabular">{formatDistance(route.distanceKm, distanceUnit)}</td>
                        <td className="tabular" style={{ fontWeight: 700, color: 'var(--course)' }}>{route.score}</td>
                        <td className="tabular">{route.completionCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {db && liveRoutes.error && (
                <p role="alert" style={{ margin: '0.75rem 0 0', color: 'var(--ink-muted)', fontSize: '0.85rem' }}>
                  {liveRoutes.error}
                </p>
              )}
              {routesHasMore && (
                <div className="leaderboard-more-wrap">
                  <button
                    type="button"
                    className="leaderboard-more-btn"
                    onClick={loadMoreRoutes}
                    disabled={Boolean(db && liveRoutes.loadingMore)}
                    aria-label="Show more top routes"
                  >
                    {db && liveRoutes.loadingMore ? 'Loading…' : 'More'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        <section className="panel" aria-label="Top contributors">
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Award size={18} color="var(--course)" aria-hidden="true" />
            Top contributors
          </h2>
          {db && liveContributors.loading ? (
            <p role="status" style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              Loading contributors…
            </p>
          ) : db && liveContributors.unavailable ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              Contributor rankings are unavailable until the leaderboard migration is applied.
            </p>
          ) : db && liveContributors.error && liveContributors.items.length === 0 ? (
            <div role="alert" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '0.75rem' }}>
              <span style={{ color: 'var(--ink-muted)', fontSize: '0.9rem' }}>{liveContributors.error}</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetryTick((n) => n + 1)}>
                Retry
              </button>
            </div>
          ) : (
            <>
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th scope="col">Rider</th>
                      <th scope="col">Routes</th>
                      <th scope="col">Ridden</th>
                      <th scope="col">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db ? (
                      <>
                        {liveContributors.items.map((rider) => {
                          const isSelected = rider.id === selectedContributorId;
                          return (
                            <tr key={rider.id} className={isSelected ? 'leaderboard-row-active' : undefined}>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                                  <span className="avatar-dot" style={{ backgroundColor: '#996127' }} aria-hidden="true">
                                    {rider.username.slice(0, 2).toUpperCase()}
                                  </span>
                                  <div style={{ minWidth: 0 }}>
                                    <Link
                                      to={`/leaderboards?contributor=${encodeURIComponent(rider.id)}`}
                                      className="leaderboard-link"
                                      aria-current={isSelected ? 'true' : undefined}
                                    >
                                      {rider.username}
                                    </Link>
                                  </div>
                                </div>
                              </td>
                              <td className="tabular" style={{ fontWeight: 700 }}>{rider.routesCreated}</td>
                              <td className="tabular">{rider.completions}</td>
                              <td className="tabular">{rider.notes}</td>
                            </tr>
                          );
                        })}
                        {(liveSyntheticPolicy?.demoRows ?? []).map((row) => (
                          <tr key={row.id}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                                <span
                                  className="avatar-dot"
                                  style={{ backgroundColor: '#665b4f' }}
                                  aria-hidden="true"
                                >
                                  {row.username.slice(0, 2).toUpperCase()}
                                </span>
                                <div style={{ minWidth: 0 }}>
                                  <span style={{ fontWeight: 700, color: 'var(--ink-muted)' }}>
                                    {row.username}
                                  </span>
                                  <span className="leaderboard-demo-badge" title="Synthetic placeholder rider; retires automatically as genuine riders participate">
                                    Demo
                                  </span>
                                </div>
                              </div>
                            </td>
                            <td className="tabular" style={{ fontWeight: 700 }}>0</td>
                            <td className="tabular">0</td>
                            <td className="tabular">0</td>
                          </tr>
                        ))}
                      </>
                    ) : (
                      demoRidersPage.items.map((row) => {
                        if (row.kind === 'demo') {
                          return (
                            <tr key={row.id}>
                              <td>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                                  <span
                                    className="avatar-dot"
                                    style={{ backgroundColor: '#665b4f' }}
                                    aria-hidden="true"
                                  >
                                    {row.username.slice(0, 2).toUpperCase()}
                                  </span>
                                  <div style={{ minWidth: 0 }}>
                                    <span style={{ fontWeight: 700, color: 'var(--ink-muted)' }}>
                                      {row.username}
                                    </span>
                                    <span className="leaderboard-demo-badge" title="Synthetic placeholder rider; retires automatically as genuine riders participate">
                                      Demo
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="tabular" style={{ fontWeight: 700 }}>0</td>
                              <td className="tabular">0</td>
                              <td className="tabular">0</td>
                            </tr>
                          );
                        }
                        const { user, routesCreated, completions, notes } = row;
                        const isSelected = user.id === selectedContributorId;
                        return (
                          <tr key={user.id} className={isSelected ? 'leaderboard-row-active' : undefined}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                                <span className="avatar-dot" style={{ backgroundColor: user.accentColor }} aria-hidden="true">
                                  {user.avatarInitials}
                                </span>
                                <div style={{ minWidth: 0 }}>
                                  <Link
                                    to={`/leaderboards?contributor=${encodeURIComponent(user.id)}`}
                                    className="leaderboard-link"
                                    aria-current={isSelected ? 'true' : undefined}
                                  >
                                    {user.displayName}
                                  </Link>
                                  {user.homeBase && (
                                    <div style={{ fontSize: '0.76rem', color: 'var(--ink-dim)' }}>{user.homeBase}</div>
                                  )}
                                </div>
                              </div>
                            </td>
                            <td className="tabular" style={{ fontWeight: 700 }}>{routesCreated}</td>
                            <td className="tabular">{completions}</td>
                            <td className="tabular">{notes}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              {db && liveContributors.error && (
                <p role="alert" style={{ margin: '0.75rem 0 0', color: 'var(--ink-muted)', fontSize: '0.85rem' }}>
                  {liveContributors.error}
                </p>
              )}
              {(db ? liveContributors.hasMore : demoRidersPage.hasMore) && (
                <div className="leaderboard-more-wrap">
                  <button
                    type="button"
                    className="leaderboard-more-btn"
                    onClick={loadMoreContributors}
                    disabled={Boolean(db && liveContributors.loadingMore)}
                    aria-label="Show more top contributors"
                  >
                    {db && liveContributors.loadingMore ? 'Loading…' : 'More'}
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
