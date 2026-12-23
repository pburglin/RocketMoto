import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Award, ThumbsUp, X } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { db } from '../lib/backend';
import { loadLeaderboardDemoRiders } from '../lib/repository';
import { formatDistance } from '../lib/geo';
import { normalizeDisplayText } from '../lib/artwork';
import {
  LEADERBOARD_PAGE_SIZE,
  appendDemoContributors,
  paginateRows,
  rankContributorRoutes,
  rankTopContributors,
  rankTopRoutes,
  type LeaderboardDemoRider,
} from '../lib/leaderboards';

export function Leaderboards() {
  const { state, distanceUnit, getRouteStats } = useApp();
  const [searchParams] = useSearchParams();
  const selectedContributorId = searchParams.get('contributor')?.trim() || '';

  const [routesVisible, setRoutesVisible] = useState(LEADERBOARD_PAGE_SIZE);
  const [contributorsVisible, setContributorsVisible] = useState(LEADERBOARD_PAGE_SIZE);
  const [contributorRoutesVisible, setContributorRoutesVisible] = useState(LEADERBOARD_PAGE_SIZE);
  const [demoRiders, setDemoRiders] = useState<LeaderboardDemoRider[]>([]);
  const contributorPanelRef = useRef<HTMLElement | null>(null);
  const contributorHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    if (!db) {
      setDemoRiders([]);
      return;
    }
    let active = true;
    loadLeaderboardDemoRiders(db)
      .then((rows) => {
        if (active) setDemoRiders(rows);
      })
      .catch(() => {
        if (active) setDemoRiders([]);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    setContributorRoutesVisible(LEADERBOARD_PAGE_SIZE);
    if (!selectedContributorId) return;
    const rafId = window.requestAnimationFrame(() => {
      contributorHeadingRef.current?.focus({ preventScroll: true });
      contributorPanelRef.current?.scrollIntoView?.({ block: 'start', behavior: 'auto' });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [selectedContributorId]);

  const topRoutes = useMemo(
    () => rankTopRoutes(state.routes, getRouteStats),
    [state.routes, getRouteStats],
  );

  const topRiders = useMemo(
    () => rankTopContributors(state.users, state.routes, state.completions, state.comments),
    [state.users, state.routes, state.completions, state.comments],
  );

  const selectedContributor = useMemo(
    () => (selectedContributorId ? state.users.find((u) => u.id === selectedContributorId) ?? null : null),
    [state.users, selectedContributorId],
  );

  const contributorRoutes = useMemo(
    () => (selectedContributorId ? rankContributorRoutes(state.routes, selectedContributorId, getRouteStats) : []),
    [state.routes, selectedContributorId, getRouteStats],
  );

  const allContributorRows = useMemo(
    () => appendDemoContributors(topRiders, db ? demoRiders : []),
    [topRiders, demoRiders],
  );

  const routesPage = paginateRows(topRoutes, routesVisible);
  const ridersPage = paginateRows(allContributorRows, contributorsVisible);
  const contributorPage = paginateRows(contributorRoutes, contributorRoutesVisible);

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">Leaderboards</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            Rankings based on rides and rider contributions.
          </p>
        </div>
      </div>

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
              {selectedContributor
                ? `Routes by ${selectedContributor.displayName}`
                : 'Contributor routes'}
            </h2>
            <Link to="/leaderboards" className="btn btn-ghost btn-sm">
              <X size={14} aria-hidden="true" />
              Clear
            </Link>
          </div>

          {!selectedContributor ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              No rider was found for that ID.
            </p>
          ) : contributorRoutes.length === 0 ? (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
              {selectedContributor.displayName} has not created any routes yet.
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
                    {contributorPage.items.map(({ route, stats }, i) => (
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
                        <td className="tabular" style={{ fontWeight: 700, color: 'var(--course)' }}>{stats.score}</td>
                        <td className="tabular">{stats.completionCount}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {contributorPage.hasMore && (
                <div className="leaderboard-more-wrap">
                  <button
                    type="button"
                    className="leaderboard-more-btn"
                    onClick={() => setContributorRoutesVisible((prev) => prev + LEADERBOARD_PAGE_SIZE)}
                    aria-label={`Show more routes by ${selectedContributor.displayName}`}
                  >
                    More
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
                {routesPage.items.map(({ route, stats }, i) => (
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
                    <td className="tabular" style={{ fontWeight: 700, color: 'var(--course)' }}>{stats.score}</td>
                    <td className="tabular">{stats.completionCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {routesPage.hasMore && (
            <div className="leaderboard-more-wrap">
              <button
                type="button"
                className="leaderboard-more-btn"
                onClick={() => setRoutesVisible((prev) => prev + LEADERBOARD_PAGE_SIZE)}
                aria-label="Show more top routes"
              >
                More
              </button>
            </div>
          )}
        </section>

        <section className="panel" aria-label="Top contributors">
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Award size={18} color="var(--course)" aria-hidden="true" />
            Top contributors
          </h2>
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
                {ridersPage.items.map((row) => {
                  if (row.kind === 'demo') {
                    return (
                      <tr key={row.id}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                            <span
                              className="avatar-dot"
                              style={{ backgroundColor: 'var(--bg-elevated)', color: 'var(--ink-dim)', border: '1px solid var(--line-strong)' }}
                              aria-hidden="true"
                            >
                              {row.username.slice(0, 2).toUpperCase()}
                            </span>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap', minWidth: 0 }}>
                              <span style={{ fontWeight: 700, color: 'var(--ink-muted)' }}>
                                {row.username}
                              </span>
                              <span className="tag-chip" style={{ fontSize: '0.68rem', padding: '0.1rem 0.4rem' }}>
                                Demo
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="tabular" style={{ color: 'var(--ink-dim)' }}>0</td>
                        <td className="tabular" style={{ color: 'var(--ink-dim)' }}>0</td>
                        <td className="tabular" style={{ color: 'var(--ink-dim)' }}>0</td>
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
                })}
              </tbody>
            </table>
          </div>
          {ridersPage.hasMore && (
            <div className="leaderboard-more-wrap">
              <button
                type="button"
                className="leaderboard-more-btn"
                onClick={() => setContributorsVisible((prev) => prev + LEADERBOARD_PAGE_SIZE)}
                aria-label="Show more top contributors"
              >
                More
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
