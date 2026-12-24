import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Clock, Shield, X } from 'lucide-react';
import { Account } from '../components/Account';
import { useApp } from '../context/AppStore';
import { db, live } from '../lib/backend';
import { formatDateShort, formatDistance } from '../lib/geo';
import {
  formatSubmissionKindLabel,
  loadAdminPendingQueue,
  loadMySubmissions,
  reviewPendingSubmission,
  type PendingSubmission,
} from '../lib/moderation';
import { normalizeMediaSource, youTubeThumbnailUrl } from '../lib/video';

function SubmissionPreview({ item }: { item: PendingSubmission }) {
  const { distanceUnit } = useApp();
  const p = item.payload;

  if (item.kind === 'route_create' || item.kind === 'route_edit') {
    const title = typeof p.title === 'string' ? p.title : 'Untitled route';
    const region = typeof p.region === 'string' ? p.region : '';
    const surface = typeof p.surface === 'string' ? p.surface : '';
    const distanceKm = typeof p.distanceKm === 'number' ? p.distanceKm : 0;
    const waypoints = Array.isArray(p.waypoints) ? p.waypoints : [];
    const description = typeof p.description === 'string' ? p.description : '';
    return (
      <div style={{ display: 'grid', gap: '0.35rem' }}>
        <div style={{ fontWeight: 700, fontSize: '1rem' }}>{title}</div>
        <div className="tabular" style={{ fontSize: '0.8rem', color: 'var(--ink-dim)' }}>
          {distanceKm > 0 ? formatDistance(distanceKm, distanceUnit) : 'Distance TBD'}
          {surface ? ` · ${surface}` : ''}
          {region ? ` · ${region}` : ''}
          {waypoints.length > 0 ? ` · ${waypoints.length} waypoints` : ''}
        </div>
        {description && (
          <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink-muted)' }}>
            {description.slice(0, 260)}
          </p>
        )}
      </div>
    );
  }

  if (item.kind === 'photo') {
    const raw = (typeof p.photo_url === 'string' && p.photo_url) || (typeof p.photo_blob === 'string' && p.photo_blob) || '';
    const media = normalizeMediaSource(raw);
    const caption = typeof p.caption === 'string' ? p.caption : '';
    const thumbSrc = media?.kind === 'youtube' && media.videoId ? youTubeThumbnailUrl(media.videoId) : media?.url ?? '';
    return (
      <div style={{ display: 'grid', gap: '0.4rem' }}>
        {thumbSrc ? (
          <img
            src={thumbSrc}
            alt={caption || 'Pending media preview'}
            style={{ width: '100%', maxWidth: 280, aspectRatio: '3 / 2', objectFit: 'cover', borderRadius: 6, border: '1px solid var(--line)' }}
          />
        ) : (
          <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ink-dim)' }}>Media preview unavailable.</p>
        )}
        {media?.kind === 'youtube' && (
          <span style={{ fontSize: '0.78rem', color: 'var(--course)', fontWeight: 600 }}>
            YouTube video: {media.url}
          </span>
        )}
        {caption && <p style={{ margin: 0, fontSize: '0.86rem', color: 'var(--ink-muted)' }}>{caption}</p>}
      </div>
    );
  }

  const content = typeof p.content === 'string' ? p.content : '';
  return (
    <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink)', whiteSpace: 'pre-wrap' }}>
      {content}
    </p>
  );
}

export function Moderation({ mode }: { mode: 'mine' | 'admin' }) {
  const { state, activeUser, moderation, notify, refreshState, refreshModerationStatus } = useApp();
  const [items, setItems] = useState<PendingSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!db || !activeUser) {
      setItems([]);
      setLoading(false);
      return;
    }
    if (mode === 'admin' && !moderation.isAdmin) {
      setItems([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const list = mode === 'admin'
        ? await loadAdminPendingQueue(db)
        : await loadMySubmissions(db, activeUser.id);
      setItems(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Unable to load submissions.');
    } finally {
      setLoading(false);
    }
  }, [activeUser, mode, moderation.isAdmin]);

  useEffect(() => {
    void load();
  }, [load]);

  if (live && !activeUser) {
    return (
      <main className="container section" style={{ maxWidth: 500 }}>
        <Account />
      </main>
    );
  }

  if (!live || !moderation.supported) {
    return (
      <div className="container section">
        <div className="panel" style={{ maxWidth: 620, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">{mode === 'admin' ? 'Moderation queue' : 'My submissions'}</h1>
          <p style={{ color: 'var(--ink-muted)', marginBottom: 0 }}>
            {live
              ? 'Apply the first-contribution moderation migration to enable private review queues.'
              : 'Moderation queues run on live Supabase accounts only.'}
          </p>
        </div>
      </div>
    );
  }

  if (mode === 'admin' && !moderation.isAdmin) {
    return (
      <div className="container section">
        <div className="panel" role="alert" style={{ maxWidth: 560, margin: '2rem auto', textAlign: 'center' }}>
          <h1 className="panel-title">Admin access required</h1>
          <p style={{ color: 'var(--ink-muted)' }}>
            Only designated moderation admins can review pending contributions.
          </p>
          <Link to="/" className="btn btn-primary">
            Back to routes
          </Link>
        </div>
      </div>
    );
  }

  const handleReview = async (id: string, decision: 'approve' | 'reject') => {
    if (!db || busyId) return;
    setBusyId(id);
    setError(null);
    try {
      const res = await reviewPendingSubmission(db, id, decision, notes[id] ?? '');
      notify(
        res.status === 'approved'
          ? 'Approved and published. Account is now trusted for future submissions.'
          : 'Submission rejected. Author trust was not granted.',
      );
      setItems((prev) => prev.filter((item) => item.id !== id));
      if (res.status === 'approved') {
        await refreshState();
        await refreshModerationStatus();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Review failed. Reloading queue.');
      void load();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="container section">
      <div className="section-header">
        <div>
          <h1 className="section-title" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {mode === 'admin' ? <Shield size={24} color="var(--course)" aria-hidden="true" /> : <Clock size={24} color="var(--course)" aria-hidden="true" />}
            {mode === 'admin' ? 'Moderation queue' : 'My submissions'}
          </h1>
          <p style={{ margin: '0.35rem 0 0', color: 'var(--ink-muted)', fontSize: '0.9rem' }}>
            {mode === 'admin'
              ? 'First contributions from untrusted accounts. Approving grants account-level trust; older pending items remain pending until reviewed.'
              : moderation.isTrusted
                ? 'Your account is approved. New contributions publish directly.'
                : 'Your first contribution is reviewed privately before appearing publicly.'}
          </p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()} disabled={loading}>
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="notice notice-warn" style={{ marginBottom: '1rem' }}>
          {error}
        </div>
      )}

      {loading ? (
        <div className="panel" role="status" style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--ink-muted)' }}>
          Loading…
        </div>
      ) : items.length === 0 ? (
        <div className="panel" style={{ textAlign: 'center', padding: '3rem 1rem', color: 'var(--ink-muted)' }}>
          {mode === 'admin' ? 'No pending submissions in the review queue.' : 'You have no submitted items in the review queue.'}
        </div>
      ) : (
        <div style={{ display: 'grid', gap: '1rem' }}>
          {items.map((item) => {
            const author = state.users.find((u) => u.id === item.authorId);
            const routeRefId = item.publishedId || item.targetRouteId;
            return (
              <article key={item.id} className="panel" style={{ display: 'grid', gap: '0.75rem' }}>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                    <span className="tag-chip">{formatSubmissionKindLabel(item.kind)}</span>
                    <span
                      className="tag-chip"
                      style={{
                        color: item.status === 'approved' ? 'var(--ok)' : item.status === 'rejected' ? 'var(--danger)' : 'var(--course)',
                      }}
                    >
                      {item.status}
                    </span>
                    <span className="tabular" style={{ fontSize: '0.78rem', color: 'var(--ink-dim)' }}>
                      {formatDateShort(item.createdAt)}
                    </span>
                    {mode === 'admin' && (
                      <span style={{ fontSize: '0.8rem', color: 'var(--ink-muted)' }}>
                        by {author?.displayName ?? item.authorId.slice(0, 8)}
                      </span>
                    )}
                  </div>
                  {routeRefId && item.status !== 'pending' && (
                    <Link to={`/routes/${routeRefId}`} className="btn btn-ghost btn-sm">
                      View route
                    </Link>
                  )}
                </div>

                <SubmissionPreview item={item} />

                {item.reviewNote && (
                  <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)', borderTop: '1px solid var(--line)', paddingTop: '0.5rem' }}>
                    <strong>Reviewer note:</strong> {item.reviewNote}
                  </p>
                )}

                {mode === 'admin' && (
                  <div style={{ display: 'grid', gap: '0.55rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
                    <input
                      type="text"
                      className="input"
                      placeholder="Optional reviewer note"
                      value={notes[item.id] ?? ''}
                      onChange={(e) => setNotes((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      disabled={busyId === item.id}
                      aria-label={`Reviewer note for submission ${item.id}`}
                    />
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => void handleReview(item.id, 'approve')}
                        disabled={busyId !== null}
                      >
                        <Check size={14} aria-hidden="true" />
                        Approve &amp; trust author
                      </button>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => void handleReview(item.id, 'reject')}
                        disabled={busyId !== null}
                      >
                        <X size={14} aria-hidden="true" />
                        Reject
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
