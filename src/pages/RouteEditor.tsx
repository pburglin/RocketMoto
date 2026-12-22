import { live } from '../lib/backend';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, MapPin, Route, Trash2, Undo2 } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { RouteMap } from '../components/RouteMap';
import {
  estimateDurationMinutes,
  formatCoord,
  formatDistance,
  formatDuration,
  lookupAddressOnline,
  polylineDistanceKm,
} from '../lib/geo';
import {
  fetchRoadRoute,
  hasDistinctWaypoints,
  resolveSaveMetrics,
  waypointsEqual,
  type RoadRouteResult,
} from '../lib/routing';
import type { LatLng, RouteTag, SurfaceType } from '../types';

const ALL_TAGS: RouteTag[] = [
  'curves',
  'mountain',
  'scenic',
  'desert',
  'forest',
  'street',
  'dirt',
  'touring',
  'water',
];

const ART_OPTIONS = [
  { label: 'Yarnell Sunset Switchbacks', value: '/yarnell.webp' },
  { label: 'Bartlett Desert Lake', value: '/bartlett.webp' },
  { label: 'Seven Springs / Gravel Wash', value: '/gravel.webp' },
  { label: 'Castle Hot Springs Canyon', value: '/castle.webp' },
  { label: 'Oak Creek Pines', value: '/pines.webp' },
  { label: 'Mingus Mountain', value: '/mingus.webp' },
  { label: 'Apache Trail', value: '/apache.webp' },
  { label: 'Mount Lemmon', value: '/lemmon.webp' },
  { label: 'Beeline Rim Run', value: '/beeline.webp' },
];

export function RouteEditor({ mode }: { mode: 'create' | 'edit' }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { state, activeUser, distanceUnit, theme, createRoute, updateRoute, deleteRoute } = useApp();

  const existing = mode === 'edit' ? state.routes.find((r) => r.id === id) : undefined;

  const [title, setTitle] = useState(existing?.title ?? '');
  const [shortTitle, setShortTitle] = useState(existing?.shortTitle ?? '');
  const [subtitle, setSubtitle] = useState(existing?.subtitle ?? '');
  const [region, setRegion] = useState(existing?.region ?? (live?'':'Central Arizona'));
  const [description, setDescription] = useState(existing?.description ?? '');
  const [roadNotes, setRoadNotes] = useState(
    existing?.roadNotes ?? 'Verify live road closures, weather, and surface conditions before departing.',
  );
  const [surface, setSurface] = useState<SurfaceType>(existing?.surface ?? 'paved');
  const [difficulty, setDifficulty] = useState<'Moderate' | 'Technical' | 'Backcountry' | 'Unknown'>(
    existing?.difficulty ?? 'Moderate',
  );
  const [elevationGainFt, setElevationGainFt] = useState(String(existing?.elevationGainFt ?? (live?0:1200)));
  const [peakElevationFt, setPeakElevationFt] = useState(String(existing?.peakElevationFt ?? (live?0:4500)));
  const [heroImage, setHeroImage] = useState(existing?.heroImage ?? '/yarnell.webp');
  const [tags, setTags] = useState<Set<RouteTag>>(new Set(existing?.tags ?? ['scenic', 'curves']));
  const [waypoints, setWaypoints] = useState<LatLng[]>(existing?.waypoints ?? []);
  const [calculatedRoad, setCalculatedRoad] = useState<RoadRouteResult | null>(null);
  const [routingLoading, setRoutingLoading] = useState(false);
  const [routingError, setRoutingError] = useState<string | null>(null);
  const [startQuery, setStartQuery] = useState('');
  const [endQuery, setEndQuery] = useState('');
  const [geoMsg, setGeoMsg] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (mode === 'edit' && existing) {
      setTitle(existing.title);
      setShortTitle(existing.shortTitle);
      setSubtitle(existing.subtitle);
      setRegion(existing.region);
      setDescription(existing.description);
      setRoadNotes(existing.roadNotes);
      setSurface(existing.surface);
      setDifficulty(existing.difficulty);
      setElevationGainFt(String(existing.elevationGainFt));
      setPeakElevationFt(String(existing.peakElevationFt));
      setHeroImage(existing.heroImage);
      setTags(new Set(existing.tags));
      setWaypoints(existing.waypoints);
      setCalculatedRoad(null);
      setRoutingError(null);
    }
  }, [mode, existing?.id]);

  const updateWaypoints = (updater: (prev: LatLng[]) => LatLng[]) => {
    setWaypoints(updater);
    setCalculatedRoad(null);
    setRoutingError(null);
  };

  const waypointsUnchanged =
    mode === 'edit' && Boolean(existing) && waypointsEqual(waypoints, existing!.waypoints);

  const previewDistanceKm = useMemo(() => polylineDistanceKm(waypoints), [waypoints]);
  const previewDurationMin = useMemo(
    () => estimateDurationMinutes(previewDistanceKm, surface),
    [previewDistanceKm, surface],
  );

  if (live && !state.stageSupport) return <p className="container section">Route editing requires the v2 database migration. Existing rides are still available.</p>;
  if (!activeUser) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Sign in to manage routes</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            Open the rider menu to continue.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to stages
          </Link>
        </div>
      </div>
    );
  }

  if (mode === 'edit' && (!existing || existing.createdBy !== activeUser.id)) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Author-only edit</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            {existing
              ? 'Only the rider who created this stage can edit or delete it. Switch to that rider in the top bar to modify it.'
              : 'Stage not found.'}
          </p>
          <Link to={existing ? `/routes/${existing.id}` : '/search'} className="btn btn-primary">
            {existing ? 'Return to stage' : 'Explore stages'}
          </Link>
        </div>
      </div>
    );
  }

  const toggleTag = (tag: RouteTag) => {
    setTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  const handleApplyAddresses = async () => {
    setGeoMsg('Looking up locations...');
    const [startMatch, endMatch] = await Promise.all([
      lookupAddressOnline(startQuery),
      lookupAddressOnline(endQuery),
    ]);
    if (!startMatch || !endMatch) {
      setGeoMsg('Could not resolve one or both places. Enter an exact Arizona city, ZIP code, street address, or lat,lng pair.');
      return;
    }
    updateWaypoints(() => [startMatch.coords, endMatch.coords]);
    setGeoMsg(`Placed start (${startMatch.label}) and end (${endMatch.label}). Click the map to refine intermediate waypoints.`);
  };

  const handleCalculateRoad = async () => {
    setRoutingError(null);
    setRoutingLoading(true);
    const outcome = await fetchRoadRoute(waypoints);
    if (outcome.ok) {
      setCalculatedRoad(outcome.route);
    } else {
      setCalculatedRoad(null);
      setRoutingError(outcome.error);
    }
    setRoutingLoading(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!title.trim()) {
      setFormError('Enter a stage title.');
      return;
    }
    if (!hasDistinctWaypoints(waypoints)) {
      setFormError('Add at least two distinct waypoints (more than 50 m apart) before saving.');
      return;
    }

    const metrics = resolveSaveMetrics({
      mode,
      waypoints,
      originalWaypoints: existing?.waypoints,
      originalDistanceKm: existing?.distanceKm,
      originalDurationMinutes: existing?.durationMinutes,
      calculatedRoad,
      previewDistanceKm,
      previewDurationMinutes: previewDurationMin,
    });

    const payload = {
      title: title.trim(),
      shortTitle: shortTitle.trim() || title.trim().slice(0, 22),
      subtitle: subtitle.trim() || `${region} motorcycle stage.`,
      region: region.trim() || (live?'Community ride':'Arizona'),
      description: description.trim() || subtitle.trim() || title.trim(),
      roadNotes: roadNotes.trim() || 'Check road closures and weather before riding.',
      surface,
      difficulty,
      elevationGainFt: Math.max(0, Number(elevationGainFt) || 0),
      peakElevationFt: Math.max(0, Number(peakElevationFt) || 0),
      distanceKm: metrics.distanceKm,
      durationMinutes: metrics.durationMinutes,
      waypoints,
      startPoint: waypoints[0],
      endPoint: waypoints[waypoints.length - 1],
      heroImage,
      heroObjectPosition: '75% 60%',
      tags: Array.from(tags),
    };

    if (mode === 'create') {
      const created = await createRoute(payload);
      if (created) navigate(`/routes/${created.id}`);
    } else if (existing) {
      const ok = await updateRoute(existing.id, payload);
      if (ok) navigate(`/routes/${existing.id}`);
    }
  };

  const handleDelete = async () => {
    if (existing && window.confirm("Delete this route? This cannot be undone.") && await deleteRoute(existing.id)) {
      navigate('/profile');
    }
  };

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title">{mode === 'create' ? 'Add Stage' : 'Edit Stage'}</h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            Plot waypoints by clicking the map or entering Arizona cities / coordinates. {live?'Save to share this ride with the community.':'Changes save to your browser.'}
          </p>
        </div>
        {mode === 'edit' && existing && (
          <button type="button" className="btn btn-danger btn-sm" onClick={handleDelete}>
            <Trash2 size={14} aria-hidden="true" />
            Delete stage
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="detail-grid">
        <div style={{ display: 'grid', gap: '1.25rem' }}>
          <div className="panel" style={{ display: 'grid', gap: '0.9rem' }}>
            <h2 className="panel-title" style={{ marginBottom: 0 }}>Stage waypoints</h2>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '0.65rem', alignItems: 'end' }}>
              <div className="field">
                <label htmlFor="start-addr">Start city or lat,lng</label>
                <input
                  id="start-addr"
                  type="text"
                  className="input"
                  value={startQuery}
                  onChange={(e) => setStartQuery(e.target.value)}
                  placeholder="e.g. Wickenburg"
                />
              </div>
              <div className="field">
                <label htmlFor="end-addr">End city or lat,lng</label>
                <input
                  id="end-addr"
                  type="text"
                  className="input"
                  value={endQuery}
                  onChange={(e) => setEndQuery(e.target.value)}
                  placeholder="e.g. Prescott"
                />
              </div>
              <button type="button" className="btn btn-secondary" onClick={handleApplyAddresses}>
                <MapPin size={15} aria-hidden="true" />
                Place points
              </button>
            </div>

            {geoMsg && (
              <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--course)' }}>{geoMsg}</p>
            )}
            <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-dim)' }}>
              Address lookup runs only on click via OpenStreetMap Nominatim (no autocomplete). Road routing is opt-in and sends these waypoints to the public OSRM demo server.
            </p>

            <RouteMap
              waypoints={waypoints}
              roadGeometry={calculatedRoad?.geometry ?? null}
              interactive
              theme={theme}
              height={390}
              onMapClick={(pt) => updateWaypoints((prev) => [...prev, pt])}
              label="Interactive route builder map"
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.75rem', alignItems: 'center', justifyContent: 'space-between' }}>
              <div className="tabular" style={{ fontSize: '0.9rem', color: 'var(--ink-muted)' }}>
                {calculatedRoad ? (
                  <>
                    Road route (OSRM):{' '}
                    <strong style={{ color: 'var(--course)' }}>
                      {formatDistance(calculatedRoad.distanceKm, distanceUnit)}
                    </strong>{' '}
                    · Est.{' '}
                    <strong style={{ color: 'var(--course)' }}>
                      {formatDuration(calculatedRoad.durationMinutes)}
                    </strong>
                  </>
                ) : waypointsUnchanged && existing ? (
                  <>
                    Saved stage:{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {formatDistance(existing.distanceKm, distanceUnit)}
                    </strong>{' '}
                    · Est.{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {formatDuration(existing.durationMinutes)}
                    </strong>{' '}
                    (preserved)
                  </>
                ) : (
                  <>
                    Straight-line preview:{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {hasDistinctWaypoints(waypoints) ? formatDistance(previewDistanceKm, distanceUnit) : '—'}
                    </strong>{' '}
                    · Est.{' '}
                    <strong style={{ color: 'var(--ink)' }}>
                      {hasDistinctWaypoints(waypoints) ? formatDuration(previewDurationMin) : '—'}
                    </strong>
                  </>
                )}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleCalculateRoad}
                  disabled={routingLoading || !hasDistinctWaypoints(waypoints)}
                >
                  <Route size={14} aria-hidden="true" />
                  {routingLoading ? 'Calculating...' : 'Calculate road route'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => updateWaypoints((prev) => prev.slice(0, -1))}
                  disabled={waypoints.length === 0}
                >
                  <Undo2 size={14} aria-hidden="true" />
                  Undo point
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => updateWaypoints(() => [])}
                  disabled={waypoints.length === 0}
                >
                  Clear points
                </button>
              </div>
            </div>

            {routingError && (
              <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--accent)' }}>
                {routingError}
              </p>
            )}

            {waypoints.length > 0 && (
              <div style={{ fontSize: '0.78rem', color: 'var(--ink-dim)', display: 'flex', flexWrap: 'wrap', gap: '0.5rem 1rem' }} className="tabular">
                <span>Start: {formatCoord(waypoints[0])}</span>
                {waypoints.length > 1 && <span>End: {formatCoord(waypoints[waypoints.length - 1])}</span>}
              </div>
            )}
          </div>
        </div>

        <div className="panel" style={{ display: 'grid', gap: '0.95rem' }}>
          <h2 className="panel-title" style={{ marginBottom: 0 }}>Details</h2>

          <div className="field">
            <label htmlFor="route-title">Stage title *</label>
            <input
              id="route-title"
              type="text"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Skull Valley Loop"
              required
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="route-short">Short strip label</label>
              <input
                id="route-short"
                type="text"
                className="input"
                value={shortTitle}
                onChange={(e) => setShortTitle(e.target.value)}
                placeholder="Skull Valley"
              />
            </div>
            <div className="field">
              <label htmlFor="route-region">Region</label>
              <input
                id="route-region"
                type="text"
                className="input"
                value={region}
                onChange={(e) => setRegion(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="route-subtitle">One-line summary</label>
            <input
              id="route-subtitle"
              type="text"
              className="input"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="Fast granite sweepers west of Prescott."
            />
          </div>

          <div className="field">
            <label htmlFor="route-desc">Description</label>
            <textarea
              id="route-desc"
              className="textarea"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What riders should expect along the stage..."
            />
          </div>

          <div className="field">
            <label htmlFor="route-notes">Road &amp; surface cautions</label>
            <textarea
              id="route-notes"
              className="textarea"
              style={{ minHeight: 72 }}
              value={roadNotes}
              onChange={(e) => setRoadNotes(e.target.value)}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="route-surface">Surface</label>
              <select
                id="route-surface"
                className="select"
                value={surface}
                onChange={(e) => setSurface(e.target.value as SurfaceType)}
              >
                <option value="unknown">Unknown</option>
                <option value="paved">Paved</option>
                <option value="mixed">Mixed</option>
                <option value="gravel">Gravel</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="route-diff">Difficulty</label>
              <select
                id="route-diff"
                className="select"
                value={difficulty}
                onChange={(e) => setDifficulty(e.target.value as 'Moderate' | 'Technical' | 'Backcountry' | 'Unknown')}
              >
                <option value="Unknown">Unknown</option>
                <option value="Moderate">Moderate</option>
                <option value="Technical">Technical</option>
                <option value="Backcountry">Backcountry</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <div className="field">
              <label htmlFor="route-gain">Elevation gain (ft)</label>
              <input
                id="route-gain"
                type="number"
                min="0"
                className="input"
                value={elevationGainFt}
                onChange={(e) => setElevationGainFt(e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="route-peak">Peak elevation (ft)</label>
              <input
                id="route-peak"
                type="number"
                min="0"
                className="input"
                value={peakElevationFt}
                onChange={(e) => setPeakElevationFt(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="route-art">Stage artwork</label>
            <select
              id="route-art"
              className="select"
              value={heroImage}
              onChange={(e) => setHeroImage(e.target.value)}
            >
              {ART_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label>Tags</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
              {ALL_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  className={`tag-chip${tags.has(tag) ? ' active' : ''}`}
                  aria-pressed={tags.has(tag)}
                  onClick={() => toggleTag(tag)}
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {formError && (
            <div className="notice notice-warn" role="alert" style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <AlertTriangle size={15} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
            <Link to={existing ? `/routes/${existing.id}` : '/search'} className="btn btn-ghost">
              Cancel
            </Link>
            <button type="submit" className="btn btn-primary">
              {mode === 'create' ? 'Save stage' : 'Save changes'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
