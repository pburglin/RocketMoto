import { live, db } from '../lib/backend';
import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Check, Clock, HardDrive, ListOrdered, Menu, Moon, Plus, Shield, Sun, User, X, RotateCcw, ChevronDown } from 'lucide-react';
import { useApp } from '../context/AppStore';

export function TopBar() {
  const { state, activeUser, moderation, theme, distanceUnit, setTheme, setDistanceUnit, switchUser, resetDemoData } = useApp();
  const [menuOpen, setMenuOpen] = useState(false);
  const [riderOpen, setRiderOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
    setRiderOpen(false);
  }, [location.pathname, location.search]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setRiderOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const navItems = [
    { to: '/', label: 'Routes', end: true },
    { to: '/search', label: 'Explore' },
    { to: '/favorites', label: 'Favorites' },
    { to: '/leaderboards', label: 'Leaderboards' },
    { to: '/faq', label: 'FAQ' },
  ];

  // Use a document navigation so the service worker can serve the same screen offline.
  const offlineContent = activeUser && (
    <a className="dropdown-item" role="menuitem" href="/offline.html#downloads" onClick={() => setRiderOpen(false)}>
      <HardDrive size={15} aria-hidden="true" />
      <span>Offline content</span>
    </a>
  );

  const renderDistanceUnitsMenu = () => (
    <div
      role="group"
      aria-labelledby="topbar-distance-units-heading"
      style={{
        borderTop: '1px solid var(--line)',
        marginTop: '0.25rem',
        paddingTop: '0.35rem',
        display: 'grid',
        gap: '0.2rem',
      }}
    >
      <div
        id="topbar-distance-units-heading"
        style={{
          padding: '0.25rem 0.6rem 0.15rem',
          fontSize: '0.72rem',
          fontWeight: 600,
          color: 'var(--ink-dim)',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
        }}
      >
        Distance units
      </div>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={distanceUnit === 'mi'}
        className={`dropdown-item${distanceUnit === 'mi' ? ' active' : ''}`}
        onClick={() => {
          setDistanceUnit('mi');
          setRiderOpen(false);
        }}
      >
        <span>Miles (mi)</span>
        {distanceUnit === 'mi' && <Check size={15} aria-hidden="true" style={{ marginLeft: 'auto', flexShrink: 0 }} />}
      </button>
      <button
        type="button"
        role="menuitemradio"
        aria-checked={distanceUnit === 'km'}
        className={`dropdown-item${distanceUnit === 'km' ? ' active' : ''}`}
        onClick={() => {
          setDistanceUnit('km');
          setRiderOpen(false);
        }}
      >
        <span>Kilometers (km)</span>
        {distanceUnit === 'km' && <Check size={15} aria-hidden="true" style={{ marginLeft: 'auto', flexShrink: 0 }} />}
      </button>
    </div>
  );

  return (
    <header className="topbar">
      <div className="topbar-inner">
          <Link to="/" className="brand" aria-label="RocketMoto home">
          <span className="brand-mark" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="square">
              <path d="M4 18 L11 6 L15 13 L20 6" />
              <path d="M4 18 H20" strokeOpacity="0.65" />
            </svg>
          </span>
          <span className="brand-name">RocketMoto</span>
        </Link>

        <nav className="nav-links" aria-label="Primary navigation">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="topbar-actions">
          <Link to="/routes/new" className="btn btn-primary btn-sm" aria-label="Create route">
            <Plus size={16} aria-hidden="true" />
            <span className="rider-pill-name">Add route</span>
          </Link>

          <button
            type="button"
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          </button>

          <div className="dropdown-wrap" ref={dropdownRef}>
            <button
              type="button"
              className="rider-pill"
              onClick={() => setRiderOpen((open) => !open)}
              aria-expanded={riderOpen}
              aria-haspopup="menu"
              aria-label={live?"Account":"Switch demo rider"}
            >
              {activeUser ? (
                <>
                  <span className="avatar-dot" style={{ backgroundColor: activeUser.accentColor }} aria-hidden="true">
                    {activeUser.avatarInitials}
                  </span>
                  <span className="rider-pill-name">{activeUser.username}</span>
                </>
              ) : (
                <>
                  <User size={15} aria-hidden="true" />
                  <span className="rider-pill-name">{live ? 'Sign in' : 'Guest'}</span>
                </>
              )}
              <ChevronDown size={14} aria-hidden="true" />
            </button>

            {live && riderOpen && <div className="dropdown-menu" role="menu">
              {activeUser && <Link className="dropdown-item" role="menuitem" to="/my-list" onClick={()=>setRiderOpen(false)}>
                <ListOrdered size={15} aria-hidden="true" />
                <span>My list</span>
              </Link>}
              {offlineContent}
              {activeUser && <Link className="dropdown-item" role="menuitem" to="/submissions" onClick={()=>setRiderOpen(false)}>
                <Clock size={15} aria-hidden="true" />
                <span>My submissions</span>
              </Link>}
              {activeUser && moderation.isAdmin && <Link className="dropdown-item" role="menuitem" to="/admin/moderation" onClick={()=>setRiderOpen(false)}>
                <Shield size={15} aria-hidden="true" />
                <span>Moderation queue</span>
              </Link>}
              <Link className="dropdown-item" role="menuitem" to="/profile" onClick={()=>setRiderOpen(false)}>{activeUser?'Profile & preferences':'Sign in or register'}</Link>
              {renderDistanceUnitsMenu()}
              {activeUser && <button className="dropdown-item" role="menuitem" onClick={async()=>{
                const {error}=await db!.auth.signOut();
                if(error) window.alert(error.message);
                setRiderOpen(false);
              }}>Sign out</button>}
            </div>}
            {!live && riderOpen && (
              <div className="dropdown-menu" role="menu">
                <div style={{ padding: '0.35rem 0.6rem', fontSize: '0.72rem', color: 'var(--ink-dim)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                  Demo rider (in-memory)
                </div>
                {state.users.map((rider) => (
                  <button
                    key={rider.id}
                    type="button"
                    role="menuitem"
                    className={`dropdown-item${activeUser?.id === rider.id ? ' active' : ''}`}
                    onClick={() => {
                      switchUser(rider.id);
                      setRiderOpen(false);
                    }}
                  >
                    <span className="avatar-dot" style={{ backgroundColor: rider.accentColor }}>
                      {rider.avatarInitials}
                    </span>
                    <span style={{ display: 'grid', lineHeight: 1.2 }}>
                      <strong style={{ fontSize: '0.85rem' }}>{rider.displayName}</strong>
                      <span style={{ fontSize: '0.75rem', color: 'var(--ink-dim)' }}>{rider.homeBase}</span>
                    </span>
                  </button>
                ))}
                <button
                  type="button"
                  role="menuitem"
                  className={`dropdown-item${!activeUser ? ' active' : ''}`}
                  onClick={() => {
                    switchUser(null);
                    setRiderOpen(false);
                  }}
                >
                  <User size={16} aria-hidden="true" />
                  <span>Browse as guest</span>
                </button>
                <div style={{ borderTop: '1px solid var(--line)', marginTop: '0.25rem', paddingTop: '0.35rem', display: 'grid', gap: '0.2rem' }}>
                  {activeUser && (
                    <Link to="/my-list" className="dropdown-item" role="menuitem" onClick={() => setRiderOpen(false)}>
                      <ListOrdered size={15} aria-hidden="true" />
                      <span>My list</span>
                    </Link>
                  )}
                  {offlineContent}
                  <Link to="/profile" className="dropdown-item" role="menuitem">
                    <User size={15} aria-hidden="true" />
                    <span>Profile &amp; preferences</span>
                  </Link>
                  {renderDistanceUnitsMenu()}
                  <button
                    type="button"
                    className="dropdown-item"
                    role="menuitem"
                    onClick={() => {
                      resetDemoData();
                      setRiderOpen(false);
                    }}
                  >
                    <RotateCcw size={15} aria-hidden="true" />
                    <span>Reset demo data</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setMenuOpen((o) => !o)}
            aria-expanded={menuOpen}
            aria-label="Toggle navigation menu"
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>
      </div>

      {menuOpen && (
        <nav className="mobile-drawer" aria-label="Mobile navigation" style={{ position: 'absolute', top: '64px', left: 0, right: 0 }}>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              {item.label}
            </NavLink>
          ))}
          <Link to="/profile">Profile &amp; history</Link>
          <Link to="/terms">Terms of service</Link>
        </nav>
      )}
    </header>
  );
}
