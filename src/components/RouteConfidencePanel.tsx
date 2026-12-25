import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  ExternalLink,
  HelpCircle,
  MapPin,
  ShieldCheck,
  Undo2,
} from 'lucide-react';
import { formatCoord, formatDateShort } from '../lib/geo';
import { useApp } from '../context/AppStore';
import {
  detectNavigationDeviations,
  formatCorrectionReportDetails,
  formatNavigationDeviationSummary,
  type NavigationDeviationReport,
  type RouteConfidenceAssessment,
  type RouteProvenanceMeta,
} from '../lib/routeConfidence';
import type { LatLng } from '../types';

interface RouteConfidencePanelProps {
  assessment: RouteConfidenceAssessment;
  provenance: RouteProvenanceMeta;
  referenceTrack: LatLng[];
  candidateTrack: LatLng[] | null;
  canProposeCorrection: boolean;
  isLive: boolean;
  isAuthor: boolean;
  pickingCorrectionPoints: boolean;
  correctionPoints: LatLng[];
  onTogglePickMode: (next: boolean) => void;
  onUndoCorrectionPoint: () => void;
  onClearCorrectionPoints: () => void;
  onSubmitCorrection: (details: string) => Promise<boolean>;
}

export function RouteConfidencePanel({
  assessment,
  provenance,
  referenceTrack,
  candidateTrack,
  canProposeCorrection,
  isLive,
  isAuthor,
  pickingCorrectionPoints,
  correctionPoints,
  onTogglePickMode,
  onUndoCorrectionPoint,
  onClearCorrectionPoints,
  onSubmitCorrection,
}: RouteConfidencePanelProps) {
  const { distanceUnit } = useApp();
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitMsg, setSubmitMsg] = useState<string | null>(null);

  // Detect bypass/deviation between preserved GPX/reference track and loaded calculated track
  const trackDeviation: NavigationDeviationReport | null = useMemo(() => {
    const preserved = provenance.preservedTrack;
    if (preserved && preserved.length >= 2 && candidateTrack && candidateTrack.length >= 2) {
      return detectNavigationDeviations(preserved, candidateTrack, { unit: distanceUnit });
    }
    return null;
  }, [provenance.preservedTrack, candidateTrack, distanceUnit]);

  // Detect deviation between user's proposed map-based correction pins and the current route line
  const correctionDeviation: NavigationDeviationReport | null = useMemo(() => {
    if (correctionPoints.length < 2 || referenceTrack.length < 2) return null;
    return detectNavigationDeviations(referenceTrack, correctionPoints, { unit: distanceUnit });
  }, [correctionPoints, referenceTrack, distanceUnit]);

  const Icon =
    assessment.tier === 'verified_track'
      ? ShieldCheck
      : assessment.tier === 'calculated_route'
        ? Compass
        : HelpCircle;

  const handleCorrectionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!note.trim() && correctionPoints.length === 0) return;
    setSubmitting(true);
    setSubmitMsg(null);
    try {
      const formatted = formatCorrectionReportDetails({
        note: note.trim() || 'See proposed map correction coordinates.',
        proposedPoints: correctionPoints,
        deviation: correctionDeviation,
        unit: distanceUnit,
      });
      const ok = await onSubmitCorrection(formatted);
      if (ok) {
        setNote('');
        onClearCorrectionPoints();
        onTogglePickMode(false);
        setSubmitMsg(
          isLive
            ? 'Correction proposal submitted for review. The public track stays unchanged until approved.'
            : 'Correction proposal saved in memory for review.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="panel" style={{ display: 'grid', gap: '0.85rem' }} aria-label="Route confidence and provenance">
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
        <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
          <Icon size={18} aria-hidden="true" />
          Route confidence
        </h2>
        <span className={`rm-conf-badge rm-conf-badge--${assessment.tier}`}>
          {assessment.badgeLabel}
        </span>
      </div>

      <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--ink)' }}>
        <strong>{assessment.headline}.</strong>{' '}
        <span style={{ color: 'var(--ink-muted)' }}>{assessment.detail}</span>
      </p>

      <div className="rm-meta-grid">
        <div className="rm-meta-item">
          <span className="rm-meta-label">Source / provenance</span>
          <span className="rm-meta-value">
            {assessment.sourceLabel}
            {provenance.provenanceUrl && (
              <>
                {' '}
                <a
                  href={provenance.provenanceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--course)', display: 'inline-flex', alignItems: 'center', gap: '0.2rem' }}
                >
                  Source <ExternalLink size={12} aria-hidden="true" />
                </a>
              </>
            )}
          </span>
        </div>

        <div className="rm-meta-item">
          <span className="rm-meta-label">Verification date</span>
          <span className="rm-meta-value tabular">
            {assessment.verifiedAt ? formatDateShort(assessment.verifiedAt) : 'Not verified'}
          </span>
        </div>

        <div className="rm-meta-item">
          <span className="rm-meta-label">Geometry type</span>
          <span className="rm-meta-value">
            {assessment.isLoop ? 'Loop track' : 'Point-to-point / corridor'}
            {assessment.hasImportedGpx && assessment.preservedTrackPointCount >= 2 && (
              <> · GPX preserved ({assessment.preservedTrackPointCount} pts)</>
            )}
          </span>
        </div>

        {assessment.originalFilename && (
          <div className="rm-meta-item">
            <span className="rm-meta-label">Original GPX file</span>
            <span className="rm-meta-value">{assessment.originalFilename}</span>
          </div>
        )}
      </div>

      {provenance.verificationNote && (
        <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
          <strong>Verification note:</strong> {provenance.verificationNote}
        </p>
      )}

      {trackDeviation && (
        <div
          className={`rm-deviation-box${trackDeviation.hasDeviation ? '' : ' rm-deviation-box--ok'}`}
          role={trackDeviation.hasDeviation ? 'alert' : 'note'}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', fontWeight: 700 }}>
            {trackDeviation.hasDeviation ? (
              <AlertTriangle size={15} color="var(--warn)" aria-hidden="true" />
            ) : (
              <CheckCircle2 size={15} color="var(--ok)" aria-hidden="true" />
            )}
            <span>
              {trackDeviation.bypassDetected
                ? 'Navigation bypass warning'
                : trackDeviation.hasDeviation
                  ? 'Track deviation detected'
                  : 'Preserved GPX matches active track'}
            </span>
          </div>
          <span style={{ color: 'var(--ink-muted)' }}>{formatNavigationDeviationSummary(trackDeviation, distanceUnit)}</span>
        </div>
      )}

      {canProposeCorrection && (
        <div className="rm-correction-box">
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
            <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)' }}>
              {isAuthor
                ? 'Spot a wrong turn or bypass? Suggest a correction below or open Edit to adjust waypoints directly.'
                : 'Spot a wrong turn, trail bypass, or missing loop leg? Propose a map-based correction for review.'}
            </div>
            <button
              type="button"
              className={`btn btn-sm ${pickingCorrectionPoints ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => onTogglePickMode(!pickingCorrectionPoints)}
              aria-pressed={pickingCorrectionPoints}
            >
              <MapPin size={14} aria-hidden="true" />
              {pickingCorrectionPoints ? 'Stop placing pins' : 'Propose map correction'}
            </button>
          </div>

          {pickingCorrectionPoints && (
            <form onSubmit={handleCorrectionSubmit} style={{ display: 'grid', gap: '0.6rem' }}>
              <p role="status" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--course)' }}>
                Click the route map above to drop correction pins along the true road or trail ({correctionPoints.length} placed).
              </p>

              {correctionPoints.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem', alignItems: 'center' }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onUndoCorrectionPoint}
                  >
                    <Undo2 size={13} aria-hidden="true" />
                    Undo pin
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={onClearCorrectionPoints}
                  >
                    Clear pins
                  </button>
                  <span className="tabular" style={{ fontSize: '0.76rem', color: 'var(--ink-dim)' }}>
                    Last: {formatCoord(correctionPoints[correctionPoints.length - 1])}
                  </span>
                </div>
              )}

              {correctionDeviation && (
                <div
                  className={`rm-deviation-box${correctionDeviation.hasDeviation ? '' : ' rm-deviation-box--ok'}`}
                  role="status"
                >
                  <span>{formatNavigationDeviationSummary(correctionDeviation, distanceUnit)}</span>
                </div>
              )}

              <div className="field">
                <label htmlFor="correction-note">Correction note</label>
                <textarea
                  id="correction-note"
                  className="textarea"
                  style={{ minHeight: 72 }}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Describe where the current track diverges (e.g., stays on FR 300 instead of highway bypass)..."
                />
              </div>

              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={submitting || (!note.trim() && correctionPoints.length === 0)}
                >
                  {submitting ? 'Submitting...' : isLive ? 'Submit correction for review' : 'Save correction (demo)'}
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onTogglePickMode(false)}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {submitMsg && (
            <p role="status" style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ok)' }}>
              {submitMsg}
            </p>
          )}
        </div>
      )}
    </section>
  );
}
