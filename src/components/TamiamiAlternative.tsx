import { useId, useMemo } from 'react';
import { AlertTriangle, Download, ExternalLink } from 'lucide-react';
import { RouteMap } from './RouteMap';
import evoTriangleRaw from '../data/evoTriangle.json';
import burrTrailRaw from '../data/burrTrail.json';
import poudreRaw from '../data/poudre.json';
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

export type AlternativePreviewId = 'tamiami' | 'poudre' | 'burrTrail' | 'evoTriangle';

interface AlternativeDirectionData {
  waypoints: LatLng[];
  polyline: string;
  distanceKm: number;
  durationMinutes: number;
}

interface AlternativeDataset {
  forward: AlternativeDirectionData;
  reverse: AlternativeDirectionData;
}

interface AlternativeDirectionConfig {
  directionLabel: string;
  corridor: string;
  accessNote: string;
  gpxFilename: string;
}

interface AlternativeConfig {
  heading: string;
  downloadLabel: string;
  warningLead: string;
  advisoryTail?: string;
  surface?: 'paved' | 'mixed';
  rideTimeUnavailable?: boolean;
  sourceCredit?: {
    label: string;
    url: string;
  };
  dataset: AlternativeDataset;
  forward: AlternativeDirectionConfig;
  reverse: AlternativeDirectionConfig;
}

export interface TamiamiAlternativeProps {
  alternative?: AlternativePreviewId;
  distanceUnit: DistanceUnit;
  theme: 'dark' | 'light';
  reversed: boolean;
  onReverse?: () => void;
}

const ALTERNATIVE_CONFIGS: Record<AlternativePreviewId, AlternativeConfig> = {
  tamiami: {
    heading: 'US 41 alternative',
    downloadLabel: 'Download US 41 GPX',
    warningLead:
      'Use the US 41 download below for this alternative. The main planner and offline package still use the original route.',
    advisoryTail: 'Verify road access, closures, and local conditions before riding.',
    dataset: tamiamiRaw as AlternativeDataset,
    forward: {
      directionLabel: 'Miami → Tampa',
      corridor: 'Big Cypress, Naples and Sarasota',
      accessNote: 'Check the Miami approach and downtown Tampa streets before riding.',
      gpxFilename: 'us-41-tamiami-alternative-miami-to-tampa',
    },
    reverse: {
      directionLabel: 'Tampa → Miami',
      corridor: 'Sarasota, Naples and Big Cypress',
      accessNote: 'Check the downtown Tampa streets, Palmetto ramps and Miami approach before riding.',
      gpxFilename: 'us-41-tamiami-alternative-tampa-to-miami',
    },
  },
  poudre: {
    heading: 'CO 14 alternative',
    downloadLabel: 'Download CO 14 GPX',
    warningLead:
      'Download the CO 14 GPX below for the canyon. The main map, planner and offline package still follow the Wyoming detour.',
    advisoryTail: 'The saved ride and offline package use a different track through Wyoming.',
    rideTimeUnavailable: true,
    dataset: poudreRaw as AlternativeDataset,
    forward: {
      directionLabel: 'US 287 junction → Walden',
      corridor: 'Cameron Pass on CO 14 west',
      accessNote:
        'Starts on CO 14 just west of US 287. The Fort Collins approach is excluded. Check COtrip, weather, and winter restrictions before riding.',
      gpxFilename: 'co-14-poudre-canyon-alternative-us-287-to-walden',
    },
    reverse: {
      directionLabel: 'Walden → US 287 junction',
      corridor: 'Cameron Pass on CO 14 east',
      accessNote:
        'Ends on CO 14 just west of US 287. The Fort Collins approach is excluded. Check COtrip, weather, and winter restrictions before riding.',
      gpxFilename: 'co-14-poudre-canyon-alternative-walden-to-us-287',
    },
  },
  evoTriangle: {
    heading: 'Closed Evo Triangle loop',
    downloadLabel: 'Download loop GPX',
    warningLead: 'Use the loop GPX below to return to Cerrigydrudion. The main planner and offline package keep the original open track.',
    sourceCredit: { label: 'Welsh Government road safety', url: 'https://www.gov.wales/safety-improvements-evo-triangle' },
    dataset: evoTriangleRaw as AlternativeDataset,
    forward: {
      directionLabel: 'Clockwise from Cerrigydrudion',
      corridor: 'A5 west, A543 northeast and B4501 south',
      accessNote: 'Follow Ffordd Tan Lan back to the A5. Check closures and observe posted limits.',
      gpxFilename: 'evo-triangle-loop-clockwise',
    },
    reverse: {
      directionLabel: 'Counterclockwise from Cerrigydrudion',
      corridor: 'Ffordd Tan Lan, B4501 north, A543 southwest and A5 east',
      accessNote: 'Follow signs through the village. Check closures and observe posted limits.',
      gpxFilename: 'evo-triangle-loop-counterclockwise',
    },
  },
  burrTrail: {
    heading: 'Burr Trail without Wolverine Loop',
    downloadLabel: 'Download Burr Trail GPX',
    warningLead:
      'Download the Burr Trail GPX below for the main road without Wolverine Loop. The main map, planner and offline package still include Wolverine Loop.',
    advisoryTail: 'The saved ride and offline package still include Wolverine Loop.',
    surface: 'mixed',
    rideTimeUnavailable: true,
    sourceCredit: {
      label: 'NPS: Driving the Burr Trail',
      url: 'https://www.nps.gov/thingstodo/driving-the-burr-trail.htm',
    },
    dataset: burrTrailRaw as AlternativeDataset,
    forward: {
      directionLabel: 'Boulder (SR 12) → Burr Trail switchbacks',
      corridor: 'Burr Trail Road without Wolverine Loop',
      accessNote:
        'Starts in Boulder on SR 12 and ends near the Burr Trail switchbacks. Mixed surface with unpaved sections. Check current road and weather conditions before riding. Do not stop on the switchbacks.',
      gpxFilename: 'burr-trail-without-wolverine-loop-boulder-to-switchbacks',
    },
    reverse: {
      directionLabel: 'Burr Trail switchbacks → Boulder (SR 12)',
      corridor: 'Burr Trail Road without Wolverine Loop',
      accessNote:
        'Starts near the Burr Trail switchbacks and ends in Boulder on SR 12. Mixed surface with unpaved sections. Check current road and weather conditions before riding. Do not stop on the switchbacks.',
      gpxFilename: 'burr-trail-without-wolverine-loop-switchbacks-to-boulder',
    },
  },
};

const OSM_COPYRIGHT_URL = 'https://www.openstreetmap.org/copyright';
const OSRM_URL = 'https://project-osrm.org/';

export default function TamiamiAlternative({
  alternative = 'tamiami',
  distanceUnit,
  theme,
  reversed,
  onReverse,
}: TamiamiAlternativeProps) {
  const headingId = useId();
  const segmentsHeadingId = useId();

  const config = ALTERNATIVE_CONFIGS[alternative];
  const directionConfig = reversed ? config.reverse : config.forward;
  const { corridor, directionLabel, accessNote, gpxFilename } = directionConfig;
  const activeData = reversed ? config.dataset.reverse : config.dataset.forward;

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

  const advisoryText = [
    `${config.heading} (${directionLabel} via ${corridor}).`,
    'Separate planning preview only — the main route planner and offline downloads still use the original route.',
    config.rideTimeUnavailable ? 'Distance is estimated. Ride time unavailable.' : 'Distance and duration are estimates.',
    accessNote,
    config.advisoryTail,
    config.sourceCredit ? `Source: ${config.sourceCredit.label} (${config.sourceCredit.url}).` : '',
    'Google Maps calculates directions from waypoints and may reroute between stops.',
    'Map data © OpenStreetMap contributors. Routing via OSRM.',
  ]
    .filter(Boolean)
    .join(' ');

  const handleDownloadGpx = () => {
    const trackPoints = decodedGeometry;
    if (trackPoints.length < 2) return;

    const title = `${config.heading} (${directionLabel})`;
    const xml = buildGpxTrackXml(
      {
        title,
        description: advisoryText,
        surface: config.surface ?? 'paved',
        tags: ['scenic', 'touring'],
      },
      trackPoints,
      activeData.waypoints,
    );

    const blob = new Blob([xml], { type: 'application/gpx+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = sanitizeGpxFilename(gpxFilename);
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
          {config.heading}
        </h2>
        <span className="tabular" style={{ fontSize: '0.86rem', color: 'var(--ink-muted)', fontWeight: 600 }}>
          {distanceText} · {config.rideTimeUnavailable ? 'Ride time unavailable' : `${durationText} est.`}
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
          {config.warningLead} {accessNote} Google Maps may reroute between pins.
        </p>
      </div>

      <button type="button" className="btn btn-ghost btn-sm" disabled={!onReverse} onClick={onReverse}>
        Switch direction for preview and saved route
      </button>

      <RouteMap
        key={`${alternative}-${reversed ? 'reverse' : 'forward'}`}
        waypoints={activeData.waypoints}
        roadGeometry={hasGeometry ? decodedGeometry : null}
        theme={theme}
        height={320}
        label={`${config.heading} map: ${directionLabel} via ${corridor}`}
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
          <span>{config.downloadLabel}</span>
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
          {config.sourceCredit && (
            <>
              {' '}· Source:{' '}
              <a
                href={config.sourceCredit.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ color: 'var(--ink-muted)', textDecoration: 'underline' }}
              >
                {config.sourceCredit.label}
              </a>
            </>
          )}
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
