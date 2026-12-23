import { live } from '../lib/backend';
import { Link } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { InstallRocketMotoButton } from './InstallRocketMoto';

export function Footer() {
  return (
    <footer className="site-footer">
      <div className="container footer-grid">
        <div style={{ maxWidth: '46ch', display: 'grid', gap: '0.5rem' }}>
          <div className="font-display" style={{ fontSize: '1.25rem', fontWeight: 900, textTransform: 'uppercase', color: 'var(--ink)' }}>
            RocketMoto
          </div>
          <p style={{ margin: 0, color: 'var(--ink-muted)' }}>
            Discover, map, and share motorcycle routes. Map lines show the general corridor; verify actual road conditions before you ride.
          </p>
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-dim)', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
            <AlertTriangle size={14} aria-hidden="true" />
            <span>Check ADOT closures, weather, and surface conditions before every ride. Never operate your phone while moving.</span>
          </p>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '1.5rem 2.25rem' }}>
          <div style={{ display: 'grid', gap: '0.35rem' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-dim)' }}>
              Navigate
            </span>
            <Link to="/">Routes</Link>
            <Link to="/search">Explore &amp; filter</Link>
            <Link to="/favorites">Favorites</Link>
            <Link to="/leaderboards">Leaderboards</Link>
          </div>
          <div style={{ display: 'grid', gap: '0.35rem' }}>
            <span style={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', color: 'var(--ink-dim)' }}>
              Rider
            </span>
            <Link to="/routes/new">Add route</Link>
            <Link to="/profile">Profile &amp; preferences</Link>
            <Link to="/faq">FAQ &amp; safety</Link>
            <Link to="/terms">Terms of service</Link>
          </div>
        </div>
      </div>
      <div className="container" style={{ marginTop: '1.5rem', paddingTop: '1rem', borderTop: '1px solid var(--line)', fontSize: '0.75rem', color: 'var(--ink-dim)', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem 1rem' }}>
        <span>Map tiles © OpenStreetMap contributors, © CARTO.</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem', flexWrap: 'wrap' }}>
          <InstallRocketMotoButton variant="footer" />
          <span>{live ? 'RocketMoto community routes' : 'RocketMoto · Demo mode (in-memory)'}</span>
        </div>
      </div>
    </footer>
  );
}
