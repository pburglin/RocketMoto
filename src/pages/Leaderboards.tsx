import { Link } from 'react-router-dom';
import { Award, ThumbsUp } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { formatDistance } from '../lib/geo';

export function Leaderboards() {
  const { state, distanceUnit, getRouteStats } = useApp();

  const topRoutes = state.routes
    .map((route) => ({ route, stats: getRouteStats(route) }))
    .sort((a, b) => b.stats.score - a.stats.score);

  const topRiders = state.users
    .map((user) => {
      const routesCreated = state.routes.filter((r) => r.createdBy === user.id).length;
      const completions = state.completions.filter((c) => c.userId === user.id).length;
      const notes = state.comments.filter((c) => c.userId === user.id).length;
      return { user, routesCreated, completions, notes };
    })
    .sort((a, b) => b.routesCreated - a.routesCreated || b.completions - a.completions);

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

      <div className="detail-grid" style={{ alignItems: 'start' }}>
        <div className="panel" style={{ overflowX: 'auto' }}>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <ThumbsUp size={18} color="var(--course)" aria-hidden="true" />
            Top stages by score
          </h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Stage</th>
                <th>Length</th>
                <th>Score</th>
                <th>Ridden</th>
              </tr>
            </thead>
            <tbody>
              {topRoutes.map(({ route, stats }, i) => (
                <tr key={route.id}>
                  <td className="tabular font-display" style={{ fontWeight: 800, color: i === 0 ? 'var(--course)' : 'var(--ink-dim)' }}>
                    {String(i + 1).padStart(2, '0')}
                  </td>
                  <td>
                    <Link to={`/routes/${route.id}`} style={{ fontWeight: 700, color: 'var(--ink)' }}>
                      {route.title}
                    </Link>
                    <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>{route.region}</div>
                  </td>
                  <td className="tabular">{formatDistance(route.distanceKm, distanceUnit)}</td>
                  <td className="tabular" style={{ fontWeight: 700, color: 'var(--course)' }}>{stats.score}</td>
                  <td className="tabular">{stats.completionCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="panel" style={{ overflowX: 'auto' }}>
          <h2 className="panel-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <Award size={18} color="var(--course)" aria-hidden="true" />
            Top contributors
          </h2>
          <table className="data-table">
            <thead>
              <tr>
                <th>Rider</th>
                <th>Stages</th>
                <th>Ridden</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {topRiders.map(({ user, routesCreated, completions, notes }) => (
                <tr key={user.id}>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                      <span className="avatar-dot" style={{ backgroundColor: user.accentColor }} aria-hidden="true">
                        {user.avatarInitials}
                      </span>
                      <div>
                        <div style={{ fontWeight: 700 }}>{user.displayName}</div>
                        <div style={{ fontSize: '0.76rem', color: 'var(--ink-dim)' }}>{user.homeBase}</div>
                      </div>
                    </div>
                  </td>
                  <td className="tabular" style={{ fontWeight: 700 }}>{routesCreated}</td>
                  <td className="tabular">{completions}</td>
                  <td className="tabular">{notes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
