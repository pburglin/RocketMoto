import { Account } from '../components/Account';
import { live } from '../lib/backend';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Moon, Sun, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { useRideQueue } from '../context/RideQueueContext';
import { RouteCard } from '../components/RouteCard';
import { GaragePanel } from '../components/GaragePanel';
import { SavedRideDigestPanel } from '../components/SavedRideDigestPanel';
import { InstallRocketMotoButton } from '../components/InstallRocketMoto';
import { MoreButton, useVisibleItems } from '../components/PagedMore';
import { formatDateShort, formatDistance, lookupLocalPlace } from '../lib/geo';
import type { DistanceUnit } from '../types';
import { Passport } from './Passport';
import '../components/RiderExperience.css';

function DistanceUnitSetting({
  distanceUnit,
  onChange,
  description,
}: {
  distanceUnit: DistanceUnit;
  onChange: (unit: DistanceUnit) => void;
  description: string;
}) {
  return (
    <div style={{ display: 'grid', gap: '0.45rem' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '0.75rem',
          flexWrap: 'wrap',
        }}
      >
        <span id="profile-distance-units-label" style={{ fontSize: '0.88rem', fontWeight: 600 }}>
          Distance units
        </span>
        <div
          role="group"
          aria-labelledby="profile-distance-units-label"
          style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}
        >
          <button
            type="button"
            aria-pressed={distanceUnit === 'mi'}
            className={`btn btn-sm ${distanceUnit === 'mi' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onChange('mi')}
          >
            Miles (mi)
          </button>
          <button
            type="button"
            aria-pressed={distanceUnit === 'km'}
            className={`btn btn-sm ${distanceUnit === 'km' ? 'btn-primary' : 'btn-secondary'}`}
            onClick={() => onChange('km')}
          >
            Kilometers (km)
          </button>
        </div>
      </div>
      <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
        {description}
      </p>
    </div>
  );
}

export function Profile() {
  const {
    state,
    activeUser,
    distanceUnit,
    theme,
    useCurrentLocation,
    setDistanceUnit,
    setTheme,
    setUseCurrentLocation,
    updateProfile,
    removeCompletion,
    resetDemoData,
    personalScope,
    retryPersonalLoad,
    hydratePersonalRouteIds,
  } = useApp();
  const { queue } = useRideQueue();

  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState(activeUser?.displayName ?? '');
  const [bike, setBike] = useState(activeUser?.bike ?? '');
  const [homeBase, setHomeBase] = useState(activeUser?.homeBase ?? '');
  const [bio, setBio] = useState(activeUser?.bio ?? '');

  // Forward queued route IDs so SavedRideDigestPanel on scoped Profile has titles/metadata.
  const queueRouteKey = useMemo(
    () => queue.items.map((item) => item.routeId).join('|'),
    [queue.items],
  );
  useEffect(() => {
    if (!personalScope.active || !activeUser?.id || !queueRouteKey) return;
    void hydratePersonalRouteIds(queueRouteKey.split('|'));
  }, [personalScope.active, activeUser?.id, queueRouteKey, hydratePersonalRouteIds]);

  const activeUserId = activeUser?.id ?? null;
  const myRoutes = useMemo(
    () => (activeUserId ? state.routes.filter((r) => r.createdBy === activeUserId) : []),
    [state.routes, activeUserId],
  );
  const myCompletions = useMemo(
    () => (activeUserId ? state.completions.filter((c) => c.userId === activeUserId) : []),
    [state.completions, activeUserId],
  );
  const {
    visibleItems: visibleCompletions,
    hasMore: completionsHasMore,
    showMore: showMoreCompletions,
  } = useVisibleItems(myCompletions, activeUserId);
  const {
    visibleItems: visibleRoutes,
    hasMore: routesHasMore,
    showMore: showMoreRoutes,
  } = useVisibleItems(myRoutes, activeUserId);

  useEffect(() => {
    setEditing(false);
    setDisplayName(activeUser?.displayName ?? '');
    setBike(activeUser?.bike ?? '');
    setHomeBase(activeUser?.homeBase ?? '');
    setBio(activeUser?.bio ?? '');
  }, [activeUser?.id]);

  if (live && !activeUser) {
    return (
      <main className="container section" style={{ maxWidth: 500, display: 'grid', gap: '1rem' }}>
        <Account />
        <section className="panel" aria-label="Distance preferences">
          <DistanceUnitSetting
            distanceUnit={distanceUnit}
            onChange={setDistanceUnit}
            description="Defaults to your region's distance unit. Choosing Miles (mi) or Kilometers (km) saves your override on this device."
          />
        </section>
      </main>
    );
  }
  if (!activeUser) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 520, margin: '2rem auto', textAlign: 'center', display: 'grid', gap: '1rem' }}>
          <h1 className="panel-title" style={{ marginBottom: 0 }}>Guest mode</h1>
          <p style={{ color: 'var(--ink-muted)', margin: 0 }}>
            Pick a demo rider in the top bar to manage profile details, preferences, and ride history.
          </p>
          <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem', textAlign: 'left' }}>
            <DistanceUnitSetting
              distanceUnit={distanceUnit}
              onChange={setDistanceUnit}
              description="Defaults to your region's distance unit. Choosing Miles (mi) or Kilometers (km) saves your override for this demo session."
            />
          </div>
        </div>
      </div>
    );
  }

  const myVotes = state.ratings.filter((r) => r.userId === activeUser.id).length;

  const openEdit = () => {
    setDisplayName(activeUser.displayName);
    setBike(activeUser.bike);
    setHomeBase(activeUser.homeBase);
    setBio(activeUser.bio);
    setEditing(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const matched = lookupLocalPlace(homeBase);
    if (live && homeBase !== activeUser.homeBase && homeBase.trim() && !matched) {
      window.alert('Use a listed Arizona city, ZIP code or latitude, longitude.');
      return;
    }
    const saved = await updateProfile({
      displayName: displayName.trim() || activeUser.displayName,
      bike: bike.trim() || activeUser.bike,
      bio: bio.trim(),
      homeBase: matched ? matched.label : homeBase.trim(),
      homeCoords: matched ? matched.coords : homeBase.trim() ? activeUser.homeCoords : null,
    });
    if (saved !== false) setEditing(false);
  };

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">Rider Profile</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {live
              ? 'Preferences and history are saved to your account.'
              : 'Demo mode keeps changes in memory only for this session.'}
          </p>
        </div>
        {!live && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={resetDemoData}>
            Reset demo data
          </button>
        )}
      </div>

      {personalScope.active && personalScope.error && (
        <div
          role="alert"
          className="notice notice-warn"
          style={{ marginBottom: '1rem', display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem' }}
        >
          <span>Could not load all profile history: {personalScope.error}</span>
          <button type="button" className="btn btn-secondary btn-sm" onClick={retryPersonalLoad}>
            Retry
          </button>
        </div>
      )}

      {personalScope.active && personalScope.truncated && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          Showing the first batch cap of your ride history, saves, and created routes. Older items beyond the batch limit are omitted here.
        </div>
      )}

      <div className="detail-grid" style={{ alignItems: 'start' }}>
        <div className="panel" style={{ display: 'grid', gap: '1rem', minWidth: 0 }}>
          <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
            <div className="avatar-dot avatar-lg" style={{ backgroundColor: activeUser.accentColor }} aria-hidden="true">
              {activeUser.avatarInitials}
            </div>
            <div style={{ minWidth: 0 }}>
              <h2 className="font-display" style={{ margin: 0, fontSize: '1.85rem', textTransform: 'uppercase', lineHeight: 1 }}>
                {activeUser.displayName}
              </h2>
              <div style={{ fontSize: '0.85rem', color: 'var(--ink-muted)', marginTop: '0.2rem' }}>
                @{activeUser.username}
                {activeUser.homeBase ? ` · ${activeUser.homeBase}` : ''}
              </div>
              {activeUser.bike && (
                <div style={{ fontSize: '0.82rem', color: 'var(--course)' }}>{activeUser.bike}</div>
              )}
            </div>
          </div>

          {activeUser.bio && (
            <p style={{ margin: 0, color: 'var(--ink-muted)', fontSize: '0.92rem' }}>{activeUser.bio}</p>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', borderTop: '1px solid var(--line)', borderBottom: '1px solid var(--line)', padding: '0.75rem 0', textAlign: 'center' }}>
            <div>
              <div className="font-display tabular" style={{ fontSize: '1.6rem', fontWeight: 800 }}>{myRoutes.length}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ink-dim)', textTransform: 'uppercase' }}>Routes</div>
            </div>
            <div>
              <div className="font-display tabular" style={{ fontSize: '1.6rem', fontWeight: 800 }}>{myCompletions.length}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ink-dim)', textTransform: 'uppercase' }}>Ridden</div>
            </div>
            <div>
              <div className="font-display tabular" style={{ fontSize: '1.6rem', fontWeight: 800 }}>{myVotes}</div>
              <div style={{ fontSize: '0.72rem', color: 'var(--ink-dim)', textTransform: 'uppercase' }}>Votes</div>
            </div>
          </div>

          <div style={{ display: 'grid', gap: '0.85rem' }}>
            <DistanceUnitSetting
              distanceUnit={distanceUnit}
              onChange={setDistanceUnit}
              description={
                live
                  ? "Defaults to your region's distance unit. Choosing Miles (mi) or Kilometers (km) saves your override to your account."
                  : "Defaults to your region's distance unit. Choosing Miles (mi) or Kilometers (km) saves your override for this demo session."
              }
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>Interface theme</span>
              <div style={{ display: 'flex', gap: '0.35rem' }}>
                <button
                  type="button"
                  className={`btn btn-sm ${theme === 'dark' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setTheme('dark')}
                >
                  <Moon size={14} aria-hidden="true" />
                  Dark
                </button>
                <button
                  type="button"
                  className={`btn btn-sm ${theme === 'light' ? 'btn-primary' : 'btn-secondary'}`}
                  onClick={() => setTheme('light')}
                >
                  <Sun size={14} aria-hidden="true" />
                  Light
                </button>
              </div>
            </div>

            <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem', display: 'grid', gap: '0.85rem' }}>
              <label style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.75rem', cursor: 'pointer' }}>
                <span style={{ display: 'grid', gap: '0.18rem' }}>
                  <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>Use current location</span>
                  <span style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                    Requests browser GPS once on Routes home. Manual location always wins; falls back to your profile home base or ZIP if denied.
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={useCurrentLocation}
                  onChange={(e) => void setUseCurrentLocation(e.target.checked)}
                  style={{ width: 18, height: 18, marginTop: 2, accentColor: 'var(--accent)', flexShrink: 0 }}
                />
              </label>

              <div style={{ display: 'grid', gap: '0.18rem' }}>
                <span style={{ fontSize: '0.88rem', fontWeight: 600 }}>Road routing cache</span>
                <span style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                  Road geometry is calculated once when a route is created or its ordered waypoints are edited, then saved for all riders. Viewing routes loads the cached path without calling OSRM. Privacy notice: sends ordered route waypoints to the public OSRM server (router.project-osrm.org).
                </span>
              </div>

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '0.85rem' }}>
                <InstallRocketMotoButton variant="profile" />
              </div>
            </div>
          </div>

          {!editing ? (
            <button type="button" className="btn btn-secondary" onClick={openEdit}>
              Edit profile
            </button>
          ) : (
            <form onSubmit={handleSaveProfile} style={{ display: 'grid', gap: '0.7rem', borderTop: '1px solid var(--line)', paddingTop: '0.85rem' }}>
              <div className="field">
                <label htmlFor="prof-name">Display name</label>
                <input id="prof-name" className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="prof-bike">Motorcycle</label>
                <input id="prof-bike" className="input" value={bike} onChange={(e) => setBike(e.target.value)} />
              </div>
              <div className="field">
                {live && <small>Saved coordinates may be public. Use a nearby city instead of a home address.</small>}
                <label htmlFor="prof-home">Home base (AZ city or ZIP)</label>
                <input id="prof-home" className="input" value={homeBase} onChange={(e) => setHomeBase(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="prof-bio">Bio</label>
                <textarea id="prof-bio" className="textarea" value={bio} onChange={(e) => setBio(e.target.value)} />
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary btn-sm">Save</button>
              </div>
            </form>
          )}
        </div>

        <div className="panel" style={{ display: 'grid', gap: '0.85rem', minWidth: 0 }}>
          <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Check size={18} color="var(--ok)" aria-hidden="true" />
            Completion history ({myCompletions.length})
          </h2>

          {myCompletions.length > 0 ? (
            <>
              <div>
                {visibleCompletions.map((comp) => {
                  const route = state.routes.find((r) => r.id === comp.routeId);
                  return (
                    <div
                      key={comp.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        padding: '0.7rem 0',
                        borderBottom: '1px solid var(--line)',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        {route ? (
                          <Link to={`/routes/${route.id}`} style={{ fontWeight: 700, color: 'var(--ink)' }}>
                            RTE {route.stageNumber}: {route.title}
                          </Link>
                        ) : (
                          <span>Deleted route</span>
                        )}
                        <div style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }} className="tabular">
                          {formatDateShort(comp.completedAt)}
                          {route ? ` · ${formatDistance(route.distanceKm, distanceUnit)}` : ''}
                        </div>
                        {comp.note && <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)', marginTop: 2 }}>{comp.note}</div>}
                      </div>
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => removeCompletion(comp.id)}
                        aria-label="Remove completion entry"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  );
                })}
              </div>
              {completionsHasMore && (
                <MoreButton
                  onClick={showMoreCompletions}
                  ariaLabel="Show more completion history"
                />
              )}
            </>
          ) : personalScope.active && personalScope.loading ? (
            <p role="status" style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.9rem' }}>
              Loading ride history…
            </p>
          ) : (
            <p style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.9rem' }}>
              You have not logged any completed routes yet.
            </p>
          )}
        </div>
      </div>

      <div className="profile-modules-grid">
        <GaragePanel />
        <SavedRideDigestPanel />
      </div>

      <section style={{ marginTop: '2rem' }}>
        <Passport />
      </section>

      <section style={{ marginTop: '2.5rem' }}>
        <div className="section-header">
          <h2 className="section-title">My Created Routes</h2>
          <Link to="/routes/new" className="btn btn-primary btn-sm">
            Add route
          </Link>
        </div>

        {myRoutes.length > 0 ? (
          <>
            <div className="route-grid">
              {visibleRoutes.map((route) => (
                <RouteCard key={route.id} route={route} showEdit />
              ))}
            </div>
            {routesHasMore && (
              <MoreButton
                onClick={showMoreRoutes}
                ariaLabel="Show more created routes"
              />
            )}
          </>
        ) : personalScope.active && personalScope.loading ? (
          <div className="panel" role="status" style={{ textAlign: 'center', padding: '2rem', color: 'var(--ink-muted)' }}>
            Loading your created routes…
          </div>
        ) : (
          <div className="panel" style={{ textAlign: 'center', padding: '2rem' }}>
            <p style={{ margin: 0, color: 'var(--ink-muted)' }}>No routes created yet under this rider.</p>
          </div>
        )}
      </section>
    </div>
  );
}
