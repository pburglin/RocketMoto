import { useId, useMemo } from 'react';
import { AlertTriangle, Download, ExternalLink } from 'lucide-react';
import { RouteMap } from './RouteMap';
import tamiamiRaw from '../data/tamiami.json';
import { formatDistance, formatDuration } from '../lib/geo';
import { decodePolyline5 } from '../lib/polyline';
import {
  buildGoogleMapsSegments,
  buildGpxTrackXml,
  GOOGLE_MAPS_MAX_INTERMEDIATE,
  sanitizeGpxFilename,
} from '../lib/trailFidelity';
import type { DistanceUnit, LatLng } from '../types';

interface TamiamiDirectionData {
  waypoints: LatLng[];
  polyline: string;
  distanceKm: number;
  durationMinutes: number;
}

interface TamiamiDataset {
  forward: TamiamiDirectionData;
  reverse: TamiamiDirectionData;
}

export interface TamiamiAlternativeProps {
  distanceUnit: DistanceUnit;
  theme: 'dark' | 'light';
  reversed: boolean;
  onReverse: () => void;
}

const tamiamiData = tamiamiRaw as TamiamiDataset;


const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const OSRM_URL = 'https://project-osrm.org/';

export default function TamiamiAlternative({
  distanceUnit,
  theme,
  reversed,
  onReverse,
}: TamiamiAlternativeProps) {
  const headingId = useId();
  const segmentsHeadingId = useId();

  const corridor = reversed ? 'Sarasota, Naples and Big Cypress' : 'Big Cypress, Naples and Sarasota';
  const activeData = reversed ? tamiamiData.reverse : tamiamiData.forward;
  const directionLabel = reversed ? 'Tampa → Miami' : 'Miami → Tampa';

  const decodedGeometry = useMemo(
    () => decodePolyline5(activeData.polyline),
    [activeData.polyline],
  );

  const hasGeometry = decodedGeometry.length >= 2;
  const mapsSegments = useMemo(
    () => buildGoogleMapsSegments(activeData.waypoints, GOOGLE_MAPS_MAX_INTERMEDIATE),
    [activeData.waypoints],
  );

  const distanceText = formatDistance(activeData.distanceKm, distanceUnit);
  const durationText = formatDuration(activeData.durationMinutes);

  const accessNote = reversed
    ? 'Check the downtown Tampa streets, Palmetto ramps and Miami approach before riding.'
    : 'Check the Miami approach and downtown Tampa streets before riding.';
  const advisoryText = [
    `US 41 alternative (${directionLabel} via ${corridor}).`,
    'Separate planning preview only — the main route planner and offline downloads still use the original route.',
    'Distance and duration are estimates.',
    accessNote,
    'Verify road access, closures, and local conditions before riding.',
    'Google Maps calculates directions from waypoints and may reroute between stops.',
    'Map data © OpenStreetMap contributors. Routing via OSRM.',
  ].join(' ');

  const handleDownloadGpx = () => {
    const trackPoints = decodedGeometry;
    if (trackPoints.length < 2) return;

    const title = `US 41 alternative (${directionLabel})`;
    const xml = buildGpxTrackXml(
      {
        title,
        description: advisoryText,
        surface: 'paved',
        tags: ['scenic', 'touring'],
      },
      trackPoints,
      activeData.waypoints,
    );

    const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeGpxFilename(
      reversed ? 'us-41-tamiami-alternative-tampa-to-miami' : 'us-41-tamiami-alternative-miami-to-tampa',
    );
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section
      className="panel"
      aria-labelledby={headingId}
      style={{ display: 'grid', gap: '0.85rem', minWidth: 0 }}
    >
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '0.35rem 0.75rem',
        }}
      >
        <h2 id={headingId} className="panel-title" style={{ margin: 0 }}>
          US 41 alternative
        </h2>
        <span className="tabular" style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
          {distanceText} · {durationText} est.
        </span>
      </div>

      <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--ink)' }}>
        <strong>{directionLabel}</strong> via {corridor}.
      </p>

      <div
        className="notice notice-warn"
        role="note"
        style={{ display: 'flex', gap: '0.5rem', alignItems: 'flex-start', margin: 0 }}
      >
        <AlertTriangle
          size={15}
          aria-hidden="true"
          style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent)' }}
        />
        <p style={{ margin: 0, fontSize: '0.8rem', lineHeight: 1.45 }}>
          Use the US 41 download below for this alternative. The main planner and offline package still use the original route.
          {accessNote} Google Maps may reroute between pins.
        </p>
      </div>

      <button type="button" className="btn btn-ghost btn-sm" onClick={onReverse}>
        Switch direction for preview and saved route
      </button>

      <RouteMap
        key={reversed ? 'tamiami-reverse' : 'tamiami-forward'}
        waypoints={activeData.waypoints}
        roadGeometry={hasGeometry ? decodedGeometry : null}
        theme={theme}
        height={320}
        label={`US 41 alternative map: ${directionLabel} via ${corridor}`}
      />

      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.6rem',
        }}
      >
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleDownloadGpx}
          disabled={!hasGeometry}
        >
          <Download size={14} aria-hidden="true" />
          <span>Download US 41 GPX</span>
        </button>

        <span style={{ fontSize: '0.75rem', color: 'var(--ink-dim)' }}>
          Map data{' '}
          <a
            href={OSM_COPYRIGHT_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--ink-muted)', textDecoration: 'underline' }}
          >
            © OpenStreetMap contributors
          </a>{' '}
          · Routing via{' '}
          <a
            href={OSRM_URL}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: 'var(--ink-muted)', textDecoration: 'underline' }}
          >
            OSRM
          </a>
        </span>
      </div>

      {!hasGeometry && (
        <p role="status" style={{ margin: 0, fontSize: '0.78rem', color: 'var(--warn)' }}>
          Track unavailable. Only the waypoints are shown.
        </p>
      )}

      {mapsSegments.length > 0 && (
        <div style={{ display: 'grid', gap: '0.45rem', borderTop: '1px solid var(--line)', paddingTop: '0.75rem' }}>
          <h3
            id={segmentsHeadingId}
            style={{
              margin: 0,
              fontSize: '0.76rem',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: 'var(--ink-dim)',
            }}
          >
            Google Maps legs ({mapsSegments.length})
          </h3>
          <ol
            aria-labelledby={segmentsHeadingId}
            style={{
              margin: 0,
              padding: 0,
              listStyle: 'none',
              display: 'flex',
              flexWrap: 'wrap',
              gap: '0.45rem',
            }}
          >
            {mapsSegments.map((seg) => (
              <li key={seg.index}>
                <a
                  href={seg.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-ghost btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                >
                  <span>{seg.label}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
