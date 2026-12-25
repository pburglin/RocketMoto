import { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  Flag,
  Fuel,
  Info,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { buildCorridorKml, type CorridorItinerary } from '../lib/corridorItinerary';
import { formatDistance } from '../lib/geo';
import { STOP_LAYER_META, type RouteStop, type StopLayer } from '../lib/stopsWeather';
import type { DistanceUnit, LatLng } from '../types';
import '../styles/corridorItinerary.css';

const SUGGESTION_PAGE_SIZE = 10;
const COLLAPSE_FOOTER_THRESHOLD = 5;
const MAX_KML_BYTES = 5 * 1024 * 1024;
const MY_MAPS_IMPORT_HELP_URL = 'https://support.google.com/mymaps/answer/3024836';
const LAYER_ORDER: readonly StopLayer[] = ['fuel', 'rest', 'services', 'viewpoints'];

export interface CorridorItineraryPanelProps {
  title: string;
  track: LatLng[];
  itinerary: CorridorItinerary;
  unit: DistanceUnit;
  available: RouteStop[];
  hiddenCount: number;
  onAdd: (id: string) => void;
  onRemove: (id: string) => void;
  onDismiss: (id: string) => void;
  onRestore: () => void;
  onClear: () => void;
  onShow: (id: string) => void;
  onAddAll: () => void;
  recommendedIds: string[];
  canExport: boolean;
}

function sanitizeKmlFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${slug || 'rocketmoto-corridor'}-itinerary.kml`;
}

function formatByteSize(bytes: number): string {
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function CorridorItineraryPanel({
  title,
  track,
  itinerary,
  unit,
  available,
  hiddenCount,
  onAdd,
  onRemove,
  onDismiss,
  onRestore,
  onClear,
  onShow,
  onAddAll,
  recommendedIds,
  canExport,
}: CorridorItineraryPanelProps) {
  const [layerFilter, setLayerFilter] = useState<StopLayer | 'all'>('all');
  const [visibleLimit, setVisibleLimit] = useState(SUGGESTION_PAGE_SIZE);
  const [stopsExpanded, setStopsExpanded] = useState(true);
  const [suggestionsExpanded, setSuggestionsExpanded] = useState(true);
  const [kmlError, setKmlError] = useState<string | null>(null);
  const [kmlNotice, setKmlNotice] = useState<string | null>(null);

  const baseId = useId();
  const stopsPanelId = `${baseId}-stops-panel`;
  const suggestionsPanelId = `${baseId}-suggestions-panel`;
  const stopsToggleRef = useRef<HTMLButtonElement | null>(null);
  const suggestionsToggleRef = useRef<HTMLButtonElement | null>(null);

  const recommendedSet = useMemo(() => new Set(recommendedIds), [recommendedIds]);
  const selectedIds = useMemo(
    () => new Set(itinerary.rows.map((row) => row.stop.id)),
    [itinerary.rows],
  );

  const unselectedRecommendedCount = useMemo(() => {
    let count = 0;
    for (const id of recommendedSet) {
      if (!selectedIds.has(id)) count += 1;
    }
    return count;
  }, [recommendedSet, selectedIds]);

  const layerCounts = useMemo(() => {
    const counts: Record<StopLayer, number> = {
      fuel: 0,
      rest: 0,
      services: 0,
      viewpoints: 0,
    };
    for (const stop of available) {
      counts[stop.layer] += 1;
    }
    return counts;
  }, [available]);

  const filteredAvailable = useMemo(() => {
    if (layerFilter === 'all') return available;
    return available.filter((stop) => stop.layer === layerFilter);
  }, [available, layerFilter]);

  const pagedAvailable = useMemo(
    () => filteredAvailable.slice(0, visibleLimit),
    [filteredAvailable, visibleLimit],
  );

  const remainingCount = Math.max(0, filteredAvailable.length - pagedAvailable.length);

  // Reset export feedback whenever the underlying route or selection changes.
  useEffect(() => {
    setKmlError(null);
    setKmlNotice(null);
  }, [title, track, itinerary, canExport]);

  const handleSelectLayer = (next: StopLayer | 'all') => {
    setLayerFilter(next);
    setVisibleLimit(SUGGESTION_PAGE_SIZE);
  };

  const handleToggleStops = () => {
    setStopsExpanded((prev) => !prev);
  };

  const handleCollapseStopsFromBottom = () => {
    setStopsExpanded(false);
    const toggle = stopsToggleRef.current;
    if (toggle) {
      toggle.focus({ preventScroll: true });
      toggle.scrollIntoView?.({ block: 'nearest' });
    }
  };

  const handleToggleSuggestions = () => {
    if (suggestionsExpanded) {
      setVisibleLimit(SUGGESTION_PAGE_SIZE);
    }
    setSuggestionsExpanded((prev) => !prev);
  };

  const handleCollapseSuggestionsFromBottom = () => {
    setSuggestionsExpanded(false);
    setVisibleLimit(SUGGESTION_PAGE_SIZE);
    const toggle = suggestionsToggleRef.current;
    if (toggle) {
      toggle.focus({ preventScroll: true });
      toggle.scrollIntoView?.({ block: 'nearest' });
    }
  };

  const handleDownloadKml = () => {
    if (!canExport || itinerary.rows.length === 0) return;
    setKmlError(null);
    setKmlNotice(null);

    try {
      const kml = buildCorridorKml(title, track, itinerary, unit);
      const blob = new Blob([kml], { type: 'application/vnd.google-earth.kml+xml;charset=utf-8' });
      if (blob.size > MAX_KML_BYTES) {
        setKmlError(
          `KML file is ${formatByteSize(blob.size)}, which exceeds the 5 MB limit. Remove stops or shorten the track before exporting.`,
        );
        return;
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = sanitizeKmlFilename(title);
      link.rel = 'noopener';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setKmlNotice(`Downloaded ${link.download} (${formatByteSize(blob.size)}).`);
    } catch {
      setKmlError('Could not build KML export for this itinerary.');
    }
  };

  const hasSelected = itinerary.rows.length > 0;

  return (
    <section className="ci-root" aria-label="Corridor itinerary">
      {/* Header & bulk controls */}
      <div className="ci-header">
        <div className="ci-title-group">
          <span className="ci-eyebrow">Corridor itinerary</span>
          <h4 className="ci-title">Your stops</h4>
        </div>

        <div className="ci-header-actions">
          {hiddenCount > 0 && (
            <button
              type="button"
              className="ci-btn ci-btn-secondary"
              onClick={onRestore}
            >
              <RotateCcw size={14} aria-hidden="true" />
              Restore removed ({hiddenCount})
            </button>
          )}
          <button
            type="button"
            className="ci-btn ci-btn-secondary"
            onClick={onClear}
            disabled={!hasSelected}
          >
            <Trash2 size={14} aria-hidden="true" />
            Clear itinerary
          </button>
          <button
            ref={stopsToggleRef}
            type="button"
            className="ci-btn ci-btn-secondary"
            aria-expanded={stopsExpanded}
            aria-controls={stopsPanelId}
            aria-label={stopsExpanded ? 'Collapse Your stops' : 'Expand Your stops'}
            onClick={handleToggleStops}
          >
            {stopsExpanded ? (
              <ChevronUp size={14} aria-hidden="true" />
            ) : (
              <ChevronDown size={14} aria-hidden="true" />
            )}
            {stopsExpanded ? 'Collapse' : 'Expand'}
          </button>
        </div>
      </div>

      {/* Recommended fuel notice */}
      {unselectedRecommendedCount > 0 && (
        <div className="ci-callout ci-callout-warn" role="note">
          <Fuel size={16} aria-hidden="true" className="ci-callout-icon" />
          <span>
            <strong>Recommended fuel is not automatically included.</strong>{' '}
            {unselectedRecommendedCount === 1
              ? '1 suggested fuel stop is flagged below — add it manually if you want it in your itinerary and exports.'
              : `${unselectedRecommendedCount} suggested fuel stops are flagged below — add them manually if you want them in your itinerary and exports.`}
          </span>
        </div>
      )}

      {/* Selected stops table (Start -> numbered chosen visits -> Finish) */}
      {!stopsExpanded ? (
        <p id={stopsPanelId} className="ci-collapsed-summary tabular" role="status">
          {itinerary.rows.length === 0
            ? `0 stops selected · ${formatDistance(itinerary.totalKm, unit, 1)} total`
            : `${itinerary.rows.length} ${itinerary.rows.length === 1 ? 'stop' : 'stops'} selected · ${formatDistance(itinerary.totalKm, unit, 1)} total`}
        </p>
      ) : (
        <div id={stopsPanelId} className="ci-list-region">
          <div className="ci-table-wrap">
        <table className="ci-table">
          <caption className="ci-sr-only">
            Ordered itinerary of your chosen corridor stops with leg and cumulative distances
          </caption>
          <thead>
            <tr>
              <th scope="col" className="ci-col-num">#</th>
              <th scope="col" className="ci-col-stop">Stop</th>
              <th scope="col" className="ci-col-dist">Leg</th>
              <th scope="col" className="ci-col-dist">Total</th>
              <th scope="col" className="ci-col-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr className="ci-row ci-row-anchor">
              <td className="ci-col-num" data-label="#">
                <span className="ci-marker ci-marker-start" aria-label="Start">
                  <Flag size={12} aria-hidden="true" />
                </span>
              </td>
              <td className="ci-col-stop" data-label="Stop">
                <div className="ci-stop-main">
                  <span className="ci-stop-name">Start</span>
                  <span className="ci-stop-meta">Route origin</span>
                </div>
              </td>
              <td className="ci-col-dist tabular" data-label="Leg">
                {formatDistance(0, unit, 1)}
              </td>
              <td className="ci-col-dist tabular" data-label="Total">
                {formatDistance(0, unit, 1)}
              </td>
              <td className="ci-col-actions" data-label="Actions">
                <span className="ci-muted-dash">—</span>
              </td>
            </tr>

            {itinerary.rows.length === 0 && (
              <tr className="ci-row ci-row-empty">
                <td colSpan={5}>
                  No stops selected yet. Add suggestions below to build your itinerary and unlock export links.
                </td>
              </tr>
            )}

            {itinerary.rows.map((row, idx) => {
              const { stop } = row;
              const isRecommended = recommendedSet.has(stop.id);
              const meta = STOP_LAYER_META[stop.layer];
              return (
                <tr key={stop.id} className="ci-row">
                  <td className="ci-col-num" data-label="#">
                    <span className="ci-marker ci-marker-visit tabular">{idx + 1}</span>
                  </td>
                  <td className="ci-col-stop" data-label="Stop">
                    <div className="ci-stop-main">
                      <div className="ci-stop-badges">
                        <span className={`ci-layer-badge ci-layer-badge--${stop.layer}`}>
                          {meta.label}
                        </span>
                        {isRecommended && (
                          <span className="ci-rec-badge">
                            <Fuel size={11} aria-hidden="true" />
                            Recommended fuel
                          </span>
                        )}
                      </div>
                      <span className="ci-stop-name">{stop.name}</span>
                      {(stop.brand || stop.openingHours) && (
                        <span className="ci-stop-meta">
                          {[stop.brand, stop.openingHours].filter(Boolean).join(' · ')}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="ci-col-dist tabular" data-label="Leg">
                    {formatDistance(row.legKm, unit, 1)}
                  </td>
                  <td className="ci-col-dist tabular" data-label="Total">
                    {formatDistance(row.totalKm, unit, 1)}
                  </td>
                  <td className="ci-col-actions" data-label="Actions">
                    <div className="ci-row-actions">
                      <button
                        type="button"
                        className="ci-icon-btn"
                        onClick={() => onShow(stop.id)}
                        aria-label={`Show ${stop.name} on map`}
                        title="Show on map"
                      >
                        <MapPin size={14} aria-hidden="true" />
                        <span className="ci-action-text">Map</span>
                      </button>
                      <button
                        type="button"
                        className="ci-icon-btn ci-icon-btn-danger"
                        onClick={() => onRemove(stop.id)}
                        aria-label={`Remove ${stop.name} from itinerary`}
                        title="Remove from itinerary"
                      >
                        <X size={14} aria-hidden="true" />
                        <span className="ci-action-text">Remove</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}

            <tr className="ci-row ci-row-anchor">
              <td className="ci-col-num" data-label="#">
                <span className="ci-marker ci-marker-finish" aria-label="Finish">
                  <Flag size={12} aria-hidden="true" />
                </span>
              </td>
              <td className="ci-col-stop" data-label="Stop">
                <div className="ci-stop-main">
                  <span className="ci-stop-name">Finish</span>
                  <span className="ci-stop-meta">Route end</span>
                </div>
              </td>
              <td className="ci-col-dist tabular" data-label="Leg">
                {formatDistance(itinerary.finishLegKm, unit, 1)}
              </td>
              <td className="ci-col-dist tabular" data-label="Total">
                {formatDistance(itinerary.totalKm, unit, 1)}
              </td>
              <td className="ci-col-actions" data-label="Actions">
                <span className="ci-muted-dash">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

          {itinerary.rows.length > COLLAPSE_FOOTER_THRESHOLD && (
            <div className="ci-collapse-row">
              <button
                type="button"
                className="ci-btn ci-btn-secondary"
                aria-label="Collapse Your stops and return to top"
                onClick={handleCollapseStopsFromBottom}
              >
                <ChevronUp size={14} aria-hidden="true" />
                Collapse
              </button>
            </div>
          )}
        </div>
      )}

      <p className="ci-disclaimer">
        <Info size={14} aria-hidden="true" className="ci-disclaimer-icon" />
        <span>
          Estimates include straight-line out-and-back offsets from the route corridor. Actual riding distance on roads can be longer.
        </span>
      </p>

      {/* Export section: only available when data is fresh and at least one visit is selected */}
      {hasSelected && !canExport && (
        <div className="ci-callout ci-callout-muted" role="status">
          <AlertTriangle size={16} aria-hidden="true" className="ci-callout-icon" />
          <span>
            Export is paused while corridor stop data is stale or refreshing. Refresh stops before opening Google Maps links or downloading KML.
          </span>
        </div>
      )}

      {canExport && hasSelected && (
        <div className="ci-export-box" aria-label="Export itinerary">
          <div className="ci-export-head">
            <h5 className="ci-subtitle">
              <Navigation size={15} aria-hidden="true" />
              Export itinerary
            </h5>
          </div>

          {itinerary.segments.length > 0 && (
            <div className="ci-export-group">
              <div className="ci-export-links">
                {itinerary.segments.map((segment) => (
                  <a
                    key={`${segment.index}-${segment.url}`}
                    href={segment.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ci-btn ci-btn-primary"
                  >
                    <ExternalLink size={14} aria-hidden="true" />
                    {segment.label}
                  </a>
                ))}
              </div>
              <p className="ci-export-note">
                {itinerary.segments.length > 1
                  ? 'Google Maps mobile caps intermediate stops per link, so your itinerary is split into ordered, overlapping legs to keep every stop. '
                  : 'Google Maps mobile caps intermediate stops per link; longer itineraries split into ordered, overlapping legs. '}
                Exact pins may reroute to nearby roads or a different path than the saved track.
              </p>
            </div>
          )}

          <div className="ci-export-group ci-export-kml-row">
            <button
              type="button"
              className="ci-btn ci-btn-secondary"
              onClick={handleDownloadKml}
            >
              <Download size={14} aria-hidden="true" />
              Download KML (max 5 MB)
            </button>

            <a
              href={MY_MAPS_IMPORT_HELP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="ci-inline-link"
            >
              <ExternalLink size={13} aria-hidden="true" />
              Import into Google My Maps
            </a>
          </div>

          <p className="ci-export-note">
            Google My Maps imports the KML track and preserves your numbered stop labels for reference.
          </p>

          {kmlError && (
            <div className="ci-callout ci-callout-danger" role="alert">
              <AlertTriangle size={15} aria-hidden="true" className="ci-callout-icon" />
              <span>{kmlError}</span>
            </div>
          )}

          {kmlNotice && (
            <p className="ci-export-success" role="status" aria-live="polite">
              {kmlNotice}
            </p>
          )}
        </div>
      )}

      {/* Compact suggestions list below selected table */}
      <div className="ci-suggestions">
        <div className="ci-suggestions-head">
          <div className="ci-title-group">
            <span className="ci-eyebrow">Suggestions</span>
            <h5 className="ci-subtitle">
              Add corridor stops ({available.length})
            </h5>
          </div>

          <div className="ci-header-actions">
            <button
              type="button"
              className="ci-btn ci-btn-secondary"
              onClick={onAddAll}
              disabled={available.length === 0}
            >
              <Plus size={14} aria-hidden="true" />
              Add all visible ({available.length})
            </button>
            <button
              ref={suggestionsToggleRef}
              type="button"
              className="ci-btn ci-btn-secondary"
              aria-expanded={suggestionsExpanded}
              aria-controls={suggestionsPanelId}
              aria-label={
                suggestionsExpanded
                  ? 'Collapse Add corridor stops'
                  : 'Expand Add corridor stops'
              }
              onClick={handleToggleSuggestions}
            >
              {suggestionsExpanded ? (
                <ChevronUp size={14} aria-hidden="true" />
              ) : (
                <ChevronDown size={14} aria-hidden="true" />
              )}
              {suggestionsExpanded ? 'Collapse' : 'Expand'}
            </button>
          </div>
        </div>

        {!suggestionsExpanded ? (
          <p id={suggestionsPanelId} className="ci-collapsed-summary tabular" role="status">
            {available.length === 0
              ? hiddenCount > 0
                ? `0 suggestions visible · ${hiddenCount} removed`
                : '0 suggestions available'
              : layerFilter === 'all'
                ? `${available.length} ${available.length === 1 ? 'suggestion' : 'suggestions'} available`
                : `${filteredAvailable.length} of ${available.length} shown (${STOP_LAYER_META[layerFilter].label} filter active)`}
          </p>
        ) : (
          <div id={suggestionsPanelId} className="ci-list-region">
            {/* Optional layer filters */}
        <div className="ci-filter-bar" role="group" aria-label="Filter suggestions by category">
          <button
            type="button"
            className={`ci-filter-chip${layerFilter === 'all' ? ' active' : ''}`}
            aria-pressed={layerFilter === 'all'}
            onClick={() => handleSelectLayer('all')}
          >
            All ({available.length})
          </button>
          {LAYER_ORDER.map((layer) => {
            const count = layerCounts[layer];
            return (
              <button
                key={layer}
                type="button"
                className={`ci-filter-chip${layerFilter === layer ? ' active' : ''}`}
                aria-pressed={layerFilter === layer}
                onClick={() => handleSelectLayer(layer)}
              >
                {STOP_LAYER_META[layer].label} ({count})
              </button>
            );
          })}
        </div>

        {filteredAvailable.length === 0 ? (
          <p className="ci-empty-suggestions">
            {available.length === 0
              ? hiddenCount > 0
                ? 'All remaining suggestions are hidden. Use Restore removed above to bring them back.'
                : 'No additional corridor suggestions available.'
              : `No ${STOP_LAYER_META[layerFilter as StopLayer].label.toLowerCase()} suggestions left to add.`}
          </p>
        ) : (
          <>
            <ul className="ci-suggestion-list">
              {pagedAvailable.map((stop) => {
                const isRecommended = recommendedSet.has(stop.id);
                const meta = STOP_LAYER_META[stop.layer];
                return (
                  <li key={stop.id} className={`ci-suggestion-row${isRecommended ? ' is-recommended' : ''}`}>
                    <div className="ci-suggestion-info">
                      <div className="ci-stop-badges">
                        <span className={`ci-layer-badge ci-layer-badge--${stop.layer}`}>
                          {meta.label}
                        </span>
                        {isRecommended && (
                          <span className="ci-rec-badge">
                            <Fuel size={11} aria-hidden="true" />
                            Recommended fuel
                          </span>
                        )}
                      </div>
                      <span className="ci-suggestion-name">{stop.name}</span>
                      <span className="ci-suggestion-meta tabular">
                        {formatDistance(stop.distanceAlongKm, unit, 1)} along · {formatDistance(stop.offsetFromRouteKm, unit, 1)} off-route
                        {stop.openingHours ? ` · ${stop.openingHours}` : ''}
                      </span>
                    </div>

                    <div className="ci-suggestion-actions">
                      <button
                        type="button"
                        className="ci-btn ci-btn-add"
                        onClick={() => onAdd(stop.id)}
                        aria-label={`Add ${stop.name} to itinerary`}
                      >
                        <Plus size={14} aria-hidden="true" />
                        Add
                      </button>
                      <button
                        type="button"
                        className="ci-icon-btn"
                        onClick={() => onShow(stop.id)}
                        aria-label={`Show ${stop.name} on map`}
                        title="Show on map"
                      >
                        <MapPin size={14} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="ci-icon-btn ci-icon-btn-danger"
                        onClick={() => onDismiss(stop.id)}
                        aria-label={`Dismiss ${stop.name}`}
                        title="Dismiss suggestion"
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>

            {(remainingCount > 0 || pagedAvailable.length > COLLAPSE_FOOTER_THRESHOLD) && (
              <div className="ci-more-row">
                {remainingCount > 0 && (
                  <button
                    type="button"
                    className="ci-btn ci-btn-secondary"
                    onClick={() => setVisibleLimit((prev) => prev + SUGGESTION_PAGE_SIZE)}
                  >
                    More {Math.min(SUGGESTION_PAGE_SIZE, remainingCount)} ({remainingCount} left)
                  </button>
                )}
                {pagedAvailable.length > COLLAPSE_FOOTER_THRESHOLD && (
                  <button
                    type="button"
                    className="ci-btn ci-btn-secondary"
                    aria-label="Collapse Add corridor stops and return to top"
                    onClick={handleCollapseSuggestionsFromBottom}
                  >
                    <ChevronUp size={14} aria-hidden="true" />
                    Collapse
                  </button>
                )}
              </div>
            )}
          </>
        )}
          </div>
        )}
      </div>
    </section>
  );
}
