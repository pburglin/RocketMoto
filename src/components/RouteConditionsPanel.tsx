import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Check,
  Clock,
  Edit3,
  ExternalLink,
  HelpCircle,
  MapPin,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import { formatCoord, formatDateShort } from '../lib/geo';
import {
  ConditionPhotoGallery,
  MAX_CONDITION_PHOTO_FILE_BYTES,
  filterConditionPhotoUrls,
  isConditionHttpsPhotoUrl,
  validateEncodedConditionPhotoDataUrl,
} from './ConditionPhotos';
import {
  CONDITION_CATEGORY_LABELS,
  CONDITION_SEVERITY_LABELS,
  DEFAULT_CONDITION_TTL_DAYS,
  MAX_CONDITION_PHOTOS,
  MAX_CONDITION_TTL_DAYS,
  MIN_CONDITION_TTL_DAYS,
  formatConditionAge,
  formatConditionExpiry,
  isConditionExpired,
  partitionConditions,
  summarizeRouteConditions,
  type ConditionCategory,
  type ConditionDraftInput,
  type ConditionSeverity,
  type ConditionSourceType,
  type RouteCondition,
} from '../lib/routeConditions';
import type { ModerationStatus } from '../lib/moderation';
import type { LatLng } from '../types';

interface RouteConditionsPanelProps {
  routeId: string;
  waypoints: LatLng[];
  conditions: RouteCondition[];
  loading: boolean;
  supported: boolean;
  loadError: string | null;
  isLive: boolean;
  activeUserId: string | null;
  moderation: ModerationStatus;
  pickedLocation: LatLng | null;
  pickingLocation: boolean;
  onTogglePickLocation: (next: boolean) => void;
  onSelectMapLocation: (point: LatLng) => void;
  onSubmitCondition: (draft: ConditionDraftInput) => Promise<{ ok: boolean; error?: string }>;
  onResolveCondition: (conditionId: string) => Promise<void>;
  onModerateCondition: (conditionId: string, decision: 'approve' | 'reject' | 'expire') => Promise<void>;
}

const CATEGORIES = Object.keys(CONDITION_CATEGORY_LABELS) as ConditionCategory[];
const SEVERITIES = Object.keys(CONDITION_SEVERITY_LABELS) as ConditionSeverity[];

export function RouteConditionsPanel({
  routeId,
  waypoints,
  conditions,
  loading,
  supported,
  loadError,
  isLive,
  activeUserId,
  moderation,
  pickedLocation,
  pickingLocation,
  onTogglePickLocation,
  onSelectMapLocation,
  onSubmitCondition,
  onResolveCondition,
  onModerateCondition,
}: RouteConditionsPanelProps) {
  const [showForm, setShowForm] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [supersedesTarget, setSupersedesTarget] = useState<RouteCondition | null>(null);
  const [sourceType, setSourceType] = useState<ConditionSourceType>('community_observation');
  const [category, setCategory] = useState<ConditionCategory>('obstacle');
  const [severity, setSeverity] = useState<ConditionSeverity>('caution');
  const [summary, setSummary] = useState('');
  const [details, setDetails] = useState('');
  const [sourceRef, setSourceRef] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [ttlDays, setTtlDays] = useState(String(DEFAULT_CONDITION_TTL_DAYS.obstacle));
  const [photoInput, setPhotoInput] = useState('');
  const [photoUrls, setPhotoUrls] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const nowMs = Date.now();
  const summaryStats = useMemo(() => summarizeRouteConditions(conditions, nowMs), [conditions, nowMs]);
  const partitioned = useMemo(
    () => partitionConditions(conditions, nowMs, activeUserId, moderation.isAdmin),
    [conditions, nowMs, activeUserId, moderation.isAdmin],
  );

  const effectiveLocation = pickedLocation ?? supersedesTarget ?? waypoints[0] ?? null;

  const openNewForm = (correctionOf?: RouteCondition) => {
    setFormError(null);
    if (correctionOf) {
      setSupersedesTarget(correctionOf);
      setSourceType(correctionOf.sourceType);
      setCategory(correctionOf.category);
      setSeverity(correctionOf.severity);
      setSummary(`Update: ${correctionOf.summary}`.slice(0, 140));
      setDetails('');
      setSourceRef(correctionOf.sourceRef ?? '');
      setSourceUrl(correctionOf.sourceUrl ?? '');
      setTtlDays(String(DEFAULT_CONDITION_TTL_DAYS[correctionOf.category]));
      onSelectMapLocation({ lat: correctionOf.lat, lng: correctionOf.lng });
    } else {
      setSupersedesTarget(null);
      setSourceType('community_observation');
      setCategory('obstacle');
      setSeverity('caution');
      setSummary('');
      setDetails('');
      setSourceRef('');
      setSourceUrl('');
      setTtlDays(String(DEFAULT_CONDITION_TTL_DAYS.obstacle));
    }
    setPhotoInput('');
    setPhotoUrls([]);
    setShowForm(true);
  };

  const handleCategoryChange = (next: ConditionCategory) => {
    setCategory(next);
    setTtlDays(String(DEFAULT_CONDITION_TTL_DAYS[next]));
    if (next === 'closure') setSeverity('closure');
    else if (next === 'clear') setSeverity('clear');
  };

  const handleAddPhotoUrl = () => {
    const trimmed = photoInput.trim();
    if (!trimmed) return;
    if (!isConditionHttpsPhotoUrl(trimmed)) {
      setFormError('Condition photo links must use HTTPS.');
      return;
    }
    if (photoUrls.includes(trimmed)) {
      setFormError(null);
      setPhotoInput('');
      return;
    }
    if (photoUrls.length >= MAX_CONDITION_PHOTOS) {
      setFormError(`Up to ${MAX_CONDITION_PHOTOS} photos allowed per report.`);
      return;
    }
    setFormError(null);
    setPhotoUrls((prev) => (prev.includes(trimmed) || prev.length >= MAX_CONDITION_PHOTOS ? prev : [...prev, trimmed]));
    setPhotoInput('');
  };

  const handlePhotoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    setFormError(null);
    if (!file) return;
    if (photoUrls.length >= MAX_CONDITION_PHOTOS) {
      setFormError(`Up to ${MAX_CONDITION_PHOTOS} photos allowed per report.`);
      return;
    }
    if (!file.type.startsWith('image/')) {
      setFormError('Select an image file (JPEG, PNG, WebP, GIF, or AVIF).');
      return;
    }
    if (file.size > MAX_CONDITION_PHOTO_FILE_BYTES) {
      setFormError('Image must be 6 MB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setFormError('Could not read that image file.');
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setFormError('Could not read that image file.');
        return;
      }
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1024;
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setFormError('Could not encode that image in this browser. Try another image or an HTTPS URL.');
          return;
        }
        let compressed: string;
        try {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          compressed = canvas.toDataURL('image/jpeg', 0.76);
        } catch {
          setFormError('Could not encode that image. Try another image or an HTTPS URL.');
          return;
        }
        const validated = validateEncodedConditionPhotoDataUrl(compressed);
        if (!validated.ok) {
          setFormError(validated.error);
          return;
        }
        setPhotoUrls((prev) => {
          if (prev.includes(validated.dataUrl)) return prev;
          if (prev.length >= MAX_CONDITION_PHOTOS) {
            setFormError(`Up to ${MAX_CONDITION_PHOTOS} photos allowed per report.`);
            return prev;
          }
          return [...prev, validated.dataUrl];
        });
      };
      img.onerror = () => setFormError('Could not read that image file.');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!effectiveLocation) {
      setFormError('Pick a location on the map or choose start/end point.');
      return;
    }
    const validPhotoUrls = filterConditionPhotoUrls(photoUrls, MAX_CONDITION_PHOTOS);
    if (validPhotoUrls.length !== photoUrls.length) {
      setFormError('Condition photos must be valid HTTPS URLs or accepted image data URLs (up to 5).');
      return;
    }
    setSubmitting(true);
    try {
      const outcome = await onSubmitCondition({
        routeId,
        location: effectiveLocation,
        sourceType,
        category,
        severity,
        summary,
        details,
        sourceRef: sourceRef.trim() || undefined,
        sourceUrl: sourceUrl.trim() || undefined,
        photoUrls: validPhotoUrls,
        ttlDays: Number(ttlDays) || DEFAULT_CONDITION_TTL_DAYS[category],
        supersedesId: supersedesTarget?.id ?? null,
      });
      if (!outcome.ok) {
        setFormError(outcome.error ?? 'Unable to submit condition report.');
        return;
      }
      setShowForm(false);
      setSupersedesTarget(null);
      setSummary('');
      setDetails('');
      setPhotoUrls([]);
      onTogglePickLocation(false);
    } finally {
      setSubmitting(false);
    }
  };

  const SummaryIcon =
    summaryStats.overallStatus === 'official_restriction'
      ? ShieldAlert
      : summaryStats.overallStatus === 'community_observation'
        ? AlertTriangle
        : HelpCircle;

  const renderConditionCard = (cond: RouteCondition, isHistory: boolean) => {
    const isOfficial = cond.sourceType === 'official_restriction';
    const isSuperseded = partitioned.supersededIds.has(cond.id);
    const expired = isConditionExpired(cond, nowMs);
    const canResolve =
      !isHistory &&
      cond.status === 'active' &&
      Boolean(activeUserId) &&
      (cond.createdBy === activeUserId || moderation.isAdmin);

    return (
      <article
        key={cond.id}
        className={`rm-cond-card ${isOfficial ? 'rm-cond-card--official' : 'rm-cond-card--community'}${isHistory ? ' rm-cond-card--history' : ''}`}
      >
        <div className="rm-cond-card-head">
          <div className="rm-cond-badges">
            <span className={`rm-cond-pill ${isOfficial ? 'rm-cond-pill--official' : 'rm-cond-pill--community'}`}>
              {isOfficial ? 'Official restriction' : 'Community observation'}
            </span>
            <span className={`rm-cond-pill rm-cond-pill--${cond.severity}`}>
              {CONDITION_SEVERITY_LABELS[cond.severity]}
            </span>
            <span className="rm-cond-pill">
              {CONDITION_CATEGORY_LABELS[cond.category]}
            </span>
            {cond.status === 'pending_review' && (
              <span className="rm-cond-pill rm-cond-pill--pending">Pending review</span>
            )}
            {cond.status === 'rejected' && (
              <span className="rm-cond-pill rm-cond-pill--closure">Rejected</span>
            )}
            {isSuperseded && <span className="rm-cond-pill">Superseded</span>}
            {!isSuperseded && cond.status === 'resolved' && <span className="rm-cond-pill rm-cond-pill--clear">Resolved</span>}
            {!isSuperseded && expired && cond.status !== 'resolved' && (
              <span className="rm-cond-pill">Expired</span>
            )}
          </div>
          <span className="tabular" style={{ fontSize: '0.75rem', color: 'var(--ink-dim)' }}>
            {formatConditionAge(cond.reportedAt, nowMs)}
          </span>
        </div>

        <strong style={{ fontSize: '0.94rem', color: 'var(--ink)' }}>{cond.summary}</strong>
        {cond.details && (
          <p className="detail-wrap" style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>
            {cond.details}
          </p>
        )}

        {cond.photoUrls.length > 0 && (
          <ConditionPhotoGallery
            urls={cond.photoUrls}
            altForIndex={(idx) => `Condition photo ${idx + 1} for ${cond.summary}`}
          />
        )}

        <div className="rm-cond-meta tabular">
          <span>
            <MapPin size={11} style={{ verticalAlign: '-1px', marginRight: 2 }} aria-hidden="true" />
            {formatCoord({ lat: cond.lat, lng: cond.lng })}
          </span>
          <span>
            <Clock size={11} style={{ verticalAlign: '-1px', marginRight: 2 }} aria-hidden="true" />
            {expired ? `Expired ${formatDateShort(cond.expiresAt)}` : formatConditionExpiry(cond.expiresAt, nowMs)}
          </span>
          {(cond.sourceRef || cond.sourceUrl) && (
            <span>
              Source: {cond.sourceRef || 'Official link'}
              {cond.sourceUrl && (
                <>
                  {' '}
                  <a
                    href={cond.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{ color: 'var(--course)', display: 'inline-flex', alignItems: 'center', gap: '0.15rem' }}
                  >
                    Link <ExternalLink size={11} aria-hidden="true" />
                  </a>
                </>
              )}
            </span>
          )}
        </div>

        {moderation.isAdmin && cond.moderationNote && (
          <p style={{ margin: 0, fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
            <strong>Moderator note:</strong> {cond.moderationNote}
          </p>
        )}

        <div className="rm-cond-actions">
          {!isHistory && activeUserId && cond.status === 'active' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => openNewForm(cond)}
            >
              <Edit3 size={13} aria-hidden="true" />
              Post correction
            </button>
          )}
          {canResolve && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void onResolveCondition(cond.id)}
            >
              <Check size={13} aria-hidden="true" />
              Mark resolved
            </button>
          )}
          {moderation.isAdmin && cond.status === 'pending_review' && (
            <>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void onModerateCondition(cond.id, 'approve')}
              >
                <Check size={13} aria-hidden="true" />
                Approve
              </button>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => void onModerateCondition(cond.id, 'reject')}
              >
                <X size={13} aria-hidden="true" />
                Reject
              </button>
            </>
          )}
          {moderation.isAdmin && cond.status === 'active' && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => void onModerateCondition(cond.id, 'expire')}
            >
              Expire now
            </button>
          )}
        </div>
      </article>
    );
  };

  return (
    <section className="panel" style={{ display: 'grid', gap: '1rem' }} aria-label="Current route conditions">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
        <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <AlertOctagon size={18} aria-hidden="true" />
          Current conditions
        </h2>
        {activeUserId && supported && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => (showForm ? setShowForm(false) : openNewForm())}
          >
            <Plus size={14} aria-hidden="true" />
            {showForm ? 'Close form' : 'Report condition'}
          </button>
        )}
      </div>

      {/* Explicit three-way status summary: official restriction vs community observation vs unknown */}
      <div className={`rm-cond-summary rm-cond-summary--${summaryStats.overallStatus}`} role="status">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <SummaryIcon size={18} aria-hidden="true" />
          <div>
            <strong style={{ display: 'block', fontSize: '0.92rem' }}>{summaryStats.label}</strong>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
              {loadError
                ? 'Condition records may be incomplete. Check agency notices before riding.'
                : summaryStats.overallStatus === 'official_restriction'
                ? 'Active official land-manager or agency restriction on record.'
                : summaryStats.overallStatus === 'community_observation'
                  ? 'Rider-submitted observations only — no official restriction confirmed here.'
                  : 'No fresh official or rider reports. Always check agency alerts before departing.'}
            </span>
          </div>
        </div>
        {summaryStats.latestReportedAt && (
          <span className="tabular" style={{ fontSize: '0.75rem', color: 'var(--ink-dim)' }}>
            Latest: {formatDateShort(summaryStats.latestReportedAt)}
          </span>
        )}
      </div>

      {!supported && isLive && (
        <div className="notice" role="note">
          Live condition reporting requires migration <code>20261224000300_route_conditions.sql</code>. Showing unknown status until applied.
        </div>
      )}

      {!isLive && (
        <p style={{ margin: 0, fontSize: '0.76rem', color: 'var(--ink-dim)' }}>
          Demo mode: condition reports stay in memory for this session only.
        </p>
      )}

      {loadError && (
        <div className="notice notice-warn" role="alert">
          {loadError}
        </div>
      )}

      {!activeUserId && (
        <p style={{ margin: 0, fontSize: '0.84rem', color: 'var(--ink-dim)' }}>
          Sign in to report dated, geolocated obstacles, closures, or corrections.
        </p>
      )}

      {showForm && activeUserId && (
        <form onSubmit={handleSubmit} className="rm-cond-form">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <strong style={{ fontSize: '0.9rem' }}>
              {supersedesTarget ? `Post correction for: ${supersedesTarget.summary}` : 'New geolocated condition report'}
            </strong>
          </div>

          {isLive && moderation.supported && !moderation.isTrusted && (
            <p role="note" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--course)' }}>
              First-contribution review: your report will be held privately until a moderator approves it.
            </p>
          )}
          {sourceType === 'official_restriction' && !moderation.isAdmin && (
            <p role="note" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--course)' }}>
              Official restrictions require admin verification and will enter review before appearing as official.
            </p>
          )}

          <div className="rm-cond-form-row">
            <div className="field">
              <label htmlFor="cond-source-type">Report type</label>
              <select
                id="cond-source-type"
                className="select"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as ConditionSourceType)}
              >
                <option value="community_observation">Community observation</option>
                <option value="official_restriction">Official restriction (agency / BLM / USFS)</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="cond-category">Category</label>
              <select
                id="cond-category"
                className="select"
                value={category}
                onChange={(e) => handleCategoryChange(e.target.value as ConditionCategory)}
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>{CONDITION_CATEGORY_LABELS[cat]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cond-severity">Severity</label>
              <select
                id="cond-severity"
                className="select"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as ConditionSeverity)}
              >
                {SEVERITIES.map((sev) => (
                  <option key={sev} value={sev}>{CONDITION_SEVERITY_LABELS[sev]}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="cond-ttl">Expires in (days)</label>
              <input
                id="cond-ttl"
                type="number"
                min={MIN_CONDITION_TTL_DAYS}
                max={MAX_CONDITION_TTL_DAYS}
                className="input"
                value={ttlDays}
                onChange={(e) => setTtlDays(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="cond-summary">Summary *</label>
            <input
              id="cond-summary"
              type="text"
              className="input"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="e.g. Deep washout near creek crossing"
              maxLength={140}
              required
            />
          </div>

          <div className="field">
            <label htmlFor="cond-details">Details</label>
            <textarea
              id="cond-details"
              className="textarea"
              style={{ minHeight: 72 }}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Surface state, clearance needed, bypass guidance, date observed..."
              maxLength={1000}
            />
          </div>

          <div className="rm-cond-form-row">
            <div className="field">
              <label htmlFor="cond-source-ref">
                Agency / source reference {sourceType === 'official_restriction' ? '*' : '(optional)'}
              </label>
              <input
                id="cond-source-ref"
                type="text"
                className="input"
                value={sourceRef}
                onChange={(e) => setSourceRef(e.target.value)}
                placeholder="e.g. ADOT 511 / Tonto NF Order #12"
              />
            </div>
            <div className="field">
              <label htmlFor="cond-source-url">Source URL (HTTPS, optional)</label>
              <input
                id="cond-source-url"
                type="url"
                className="input"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
              />
            </div>
          </div>

          {/* Geolocation controls */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
            <button
              type="button"
              className={`btn btn-sm ${pickingLocation ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => onTogglePickLocation(!pickingLocation)}
              aria-pressed={pickingLocation}
            >
              <MapPin size={13} aria-hidden="true" />
              {pickingLocation ? 'Click map to set pin…' : 'Pick pin on map'}
            </button>
            {waypoints.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onSelectMapLocation(waypoints[0])}
              >
                Use start
              </button>
            )}
            {waypoints.length >= 2 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => onSelectMapLocation(waypoints[Math.floor(waypoints.length / 2)])}
              >
                Use midpoint
              </button>
            )}
            {effectiveLocation && (
              <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-muted)' }}>
                Pin: {formatCoord(effectiveLocation)}
              </span>
            )}
          </div>

          {/* Optional photos */}
          <div style={{ display: 'grid', gap: '0.45rem' }}>
            <span className="rm-meta-label">Photos (optional, up to {MAX_CONDITION_PHOTOS})</span>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem' }}>
              <input
                type="url"
                className="input"
                style={{ flex: '1 1 200px' }}
                value={photoInput}
                onChange={(e) => setPhotoInput(e.target.value)}
                placeholder="https://... image URL"
                aria-label="Condition photo HTTPS URL"
              />
              <button type="button" className="btn btn-secondary btn-sm" onClick={handleAddPhotoUrl}>
                Add URL
              </button>
            </div>
            <input type="file" accept="image/*" onChange={handlePhotoFile} aria-label="Upload condition photo" />
            {photoUrls.length > 0 && (
              <ConditionPhotoGallery
                urls={photoUrls}
                altForIndex={(idx) => `Draft condition photo ${idx + 1}`}
                onRemove={(idx) => setPhotoUrls((prev) => prev.filter((_, i) => i !== idx))}
              />
            )}
          </div>

          {formError && (
            <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--danger)' }}>
              {formError}
            </p>
          )}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
            <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
              {submitting ? 'Saving...' : supersedesTarget ? 'Submit correction' : 'Submit report'}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setShowForm(false);
                setSupersedesTarget(null);
                onTogglePickLocation(false);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p role="status" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-dim)' }}>
          Loading condition reports…
        </p>
      ) : (
        <>
          {partitioned.pending.length > 0 && (
            <div style={{ display: 'grid', gap: '0.55rem' }}>
              <span className="rm-meta-label">Awaiting moderation / rejected ({partitioned.pending.length})</span>
              <div className="rm-cond-list">
                {partitioned.pending.map((c) => renderConditionCard(c, false))}
              </div>
            </div>
          )}

          {partitioned.fresh.length > 0 ? (
            <div className="rm-cond-list">
              {partitioned.fresh.map((c) => renderConditionCard(c, false))}
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-dim)' }}>
              No active fresh condition reports for this route.
            </p>
          )}

          {partitioned.history.length > 0 && (
            <div style={{ display: 'grid', gap: '0.55rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ justifySelf: 'start' }}
                onClick={() => setShowHistory((v) => !v)}
                aria-expanded={showHistory}
              >
                {showHistory
                  ? 'Hide expired / resolved history'
                  : `Show expired / resolved / superseded history (${partitioned.history.length})`}
              </button>
              {showHistory && (
                <div className="rm-cond-list">
                  {partitioned.history.map((c) => renderConditionCard(c, true))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
