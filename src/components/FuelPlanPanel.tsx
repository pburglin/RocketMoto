import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  Fuel,
  Gauge,
  Loader2,
  MapPin,
  Navigation,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type { FuelPlan } from '../lib/fuelPlan';
import { formatCoord, formatDistance, formatDuration } from '../lib/geo';
import type { RouteStop, StopLayer } from '../lib/stopsWeather';
import type { DistanceUnit, LatLng } from '../types';
import '../styles/fuelPlan.css';

export interface FuelPlanPanelProps {
  plan: FuelPlan;
  distanceKm: number;
  rangeKm: number | null;
  unit: DistanceUnit;
  stops: RouteStop[];
  loaded: boolean;
  loading: boolean;
  onShowStop: (id: string) => void;
  onLoadFuel: () => void;
}

const FUEL_LAYER: StopLayer = 'fuel';

function finiteOrZero(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function isValidFuelStop(stop: RouteStop): boolean {
  return (
    stop.layer === FUEL_LAYER &&
    Number.isFinite(stop.lat) &&
    Math.abs(stop.lat) <= 90 &&
    Number.isFinite(stop.lng) &&
    Math.abs(stop.lng) <= 180 &&
    Number.isFinite(stop.distanceAlongKm) &&
    Number.isFinite(stop.offsetFromRouteKm) &&
    stop.offsetFromRouteKm >= 0
  );
}

function getStopTitle(stop: RouteStop): { title: string; usedCoordsFallback: boolean } {
  const rawName = stop.name?.trim() ?? '';
  const isUnnamed = !rawName || rawName.toLowerCase() === 'fuel';
  if (!isUnnamed) {
    return { title: rawName, usedCoordsFallback: false };
  }
  const brand = stop.brand?.trim() ?? '';
  if (brand) {
    return { title: `${brand} (unnamed fuel)`, usedCoordsFallback: false };
  }
  return {
    title: `Fuel at ${formatCoord({ lat: stop.lat, lng: stop.lng })}`,
    usedCoordsFallback: true,
  };
}

function buildStationMapsUrl(point: LatLng): string {
  const query = `${point.lat.toFixed(6)},${point.lng.toFixed(6)}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function pickBackupFuelStop(
  stops: readonly RouteStop[],
  distanceKm: number,
  usableKm: number,
): RouteStop | null {
  if (!Number.isFinite(usableKm) || usableKm <= 0) return null;
  if (!Number.isFinite(distanceKm) || distanceKm < 0) return null;
  const candidates = stops.filter((s) => {
    if (!isValidFuelStop(s)) return false;
    if (s.distanceAlongKm < 0 || s.distanceAlongKm > distanceKm) return false;
    const outboundKm = s.distanceAlongKm + s.offsetFromRouteKm;
    const returnKm = (distanceKm - s.distanceAlongKm) + s.offsetFromRouteKm;
    return outboundKm <= usableKm && returnKm <= usableKm;
  });
  if (candidates.length === 0) return null;
  const midpoint = distanceKm / 2;
  return candidates.reduce((best, curr) => {
    const offsetDiff = curr.offsetFromRouteKm - best.offsetFromRouteKm;
    if (Math.abs(offsetDiff) > 0.25) return offsetDiff < 0 ? curr : best;
    return Math.abs(curr.distanceAlongKm - midpoint) < Math.abs(best.distanceAlongKm - midpoint)
      ? curr
      : best;
  });
}

function getStatusBadge(status: FuelPlan['status'], legCount: number): { label: string; tone: string } {
  switch (status) {
    case 'direct':
      return { label: 'No stop needed', tone: 'ok' };
    case 'refuel':
      return { label: `${legCount} suggested ${legCount === 1 ? 'stop' : 'stops'}`, tone: 'warn' };
    case 'unreachable':
      return { label: 'Out of range', tone: 'danger' };
    case 'need_data':
      return { label: 'Load fuel stops', tone: 'warn' };
    case 'no_range':
      return { label: 'Set bike range', tone: 'neutral' };
  }
}

interface StopCardProps {
  index: number;
  stop: RouteStop;
  travelKm: number;
  marginKm: number;
  unit: DistanceUnit;
  instruction: string;
  partial?: boolean;
  onShowStop: (id: string) => void;
}

function FuelStopCard({
  index,
  stop,
  travelKm,
  marginKm,
  unit,
  instruction,
  partial = false,
  onShowStop,
}: StopCardProps) {
  const { title, usedCoordsFallback } = getStopTitle(stop);
  const coordText = formatCoord({ lat: stop.lat, lng: stop.lng });
  const brand = stop.brand?.trim() ?? '';
  const showBrandChip = Boolean(brand) && !title.toLowerCase().includes(brand.toLowerCase());
  const etaText = Number.isFinite(stop.etaMinutes) && stop.etaMinutes >= 0
    ? formatDuration(stop.etaMinutes)
    : null;
  const mapsUrl = buildStationMapsUrl({ lat: stop.lat, lng: stop.lng });

  return (
    <li className={`fuel-plan-stop ${partial ? 'is-partial' : ''}`}>
      <div className="fuel-plan-stop-head">
        <span className="fuel-plan-step font-display tabular" aria-hidden="true">
          {index}
        </span>
        <div className="fuel-plan-stop-title-wrap">
          <p className="fuel-plan-stop-title">{title}</p>
          <p className="fuel-plan-stop-sub tabular">
            {!usedCoordsFallback ? <span>{coordText}</span> : <span>Map pin</span>}
            {showBrandChip && <span> · {brand}</span>}
            {stop.openingHours?.trim() && (
              <span> · Hours: {stop.openingHours.trim()}</span>
            )}
          </p>
        </div>
      </div>

      <dl className="fuel-plan-stop-metrics tabular">
        <div>
          <dt>Along route</dt>
          <dd>{formatDistance(finiteOrZero(stop.distanceAlongKm), unit, 1)}</dd>
        </div>
        <div>
          <dt>Leg distance</dt>
          <dd>{formatDistance(finiteOrZero(travelKm), unit, 1)}</dd>
        </div>
        <div>
          <dt>ETA to turnoff</dt>
          <dd>{etaText ?? '—'}</dd>
        </div>
        <div>
          <dt>Off track</dt>
          <dd>{formatDistance(finiteOrZero(stop.offsetFromRouteKm), unit, 1)} straight-line</dd>
        </div>
        <div>
          <dt>Fuel margin</dt>
          <dd className={marginKm < 0 ? 'fuel-plan-neg' : 'fuel-plan-pos'}>
            {formatDistance(Math.abs(marginKm), unit, 1)} {marginKm >= 0 ? 'before reserve' : 'into reserve'}
          </dd>
        </div>
      </dl>

      <p className="fuel-plan-instruction">{instruction}</p>

      <div className="fuel-plan-stop-actions">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => onShowStop(stop.id)}
          aria-label={`Show ${title} on map`}
        >
          <MapPin size={15} aria-hidden="true" />
          Show on map
        </button>
        <a
          className="btn btn-ghost btn-sm"
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open ${title} in Google Maps`}
        >
          Google Maps
          <ArrowUpRight size={15} aria-hidden="true" />
        </a>
      </div>
    </li>
  );
}

export function FuelPlanPanel({
  plan,
  distanceKm,
  rangeKm,
  unit,
  stops,
  loaded,
  loading,
  onShowStop,
  onLoadFuel,
}: FuelPlanPanelProps) {
  const safeDist = finiteOrZero(distanceKm);
  const validRange =
    typeof rangeKm === 'number' && Number.isFinite(rangeKm) && rangeKm > 0 ? rangeKm : null;
  const usableKm = finiteOrZero(plan.usableKm);
  const reserveKm = validRange !== null ? Math.max(0, validRange - usableKm) : null;
  const badge = getStatusBadge(plan.status, plan.legs.length);
  const backupStop =
    plan.status === 'direct' && loaded ? pickBackupFuelStop(stops, safeDist, usableKm) : null;
  const backupEtaText =
    backupStop && Number.isFinite(backupStop.etaMinutes) && backupStop.etaMinutes >= 0
      ? formatDuration(backupStop.etaMinutes)
      : null;
  const directMarginKm =
    plan.arrivalMarginKm !== null && Number.isFinite(plan.arrivalMarginKm)
      ? plan.arrivalMarginKm
      : validRange !== null
      ? usableKm - safeDist
      : null;

  return (
    <section
      className={`fuel-plan-panel tone-${badge.tone}`}
      aria-labelledby="fuel-plan-heading"
    >
      <header className="fuel-plan-header">
        <div className="fuel-plan-heading-group">
          <Fuel size={18} className="fuel-plan-heading-icon" aria-hidden="true" />
          <h3 id="fuel-plan-heading" className="fuel-plan-heading font-display">
            Fuel plan
          </h3>
        </div>
        <span className={`fuel-plan-badge tone-${badge.tone}`}>{badge.label}</span>
      </header>

      {validRange !== null && reserveKm !== null && (
        <dl className="fuel-plan-telemetry tabular" aria-label="Tank range assumptions">
          <div>
            <dt>Route</dt>
            <dd>{formatDistance(safeDist, unit, 1)}</dd>
          </div>
          <div>
            <dt>Full tank</dt>
            <dd>{formatDistance(validRange, unit, 0)}</dd>
          </div>
          <div>
            <dt>Usable (80%)</dt>
            <dd>{formatDistance(usableKm, unit, 0)}</dd>
          </div>
          <div>
            <dt>Reserve (20%)</dt>
            <dd>{formatDistance(reserveKm, unit, 0)}</dd>
          </div>
        </dl>
      )}

      {plan.status === 'no_range' && (
        <div className="fuel-plan-body">
          <div className="fuel-plan-callout tone-neutral">
            <Gauge size={18} aria-hidden="true" />
            <div>
              <p className="fuel-plan-verdict">Set your bike range</p>
              <p className="fuel-plan-copy">
                Pick a bike in Garage or enter a full-tank range above to check this{' '}
                <strong className="tabular">{formatDistance(safeDist, unit, 1)}</strong> ride with
                a 20% reserve.
              </p>
            </div>
          </div>
          {!loaded && (
            <div className="fuel-plan-cta-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onLoadFuel}
                disabled={loading}
                aria-busy={loading}
              >
                {loading ? (
                  <Loader2 size={15} className="fuel-plan-spin" aria-hidden="true" />
                ) : (
                  <Fuel size={15} aria-hidden="true" />
                )}
                {loading ? 'Loading fuel…' : 'Load fuel stations'}
              </button>
            </div>
          )}
        </div>
      )}

      {plan.status === 'need_data' && (
        <div className="fuel-plan-body">
          <div className="fuel-plan-callout tone-warn">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <p className="fuel-plan-verdict">Load fuel stations to plan stops</p>
              <p className="fuel-plan-copy">
                {safeDist > usableKm && usableKm > 0 ? (
                  <>
                    This <strong className="tabular">{formatDistance(safeDist, unit, 1)}</strong>{' '}
                    ride exceeds your{' '}
                    <strong className="tabular">{formatDistance(usableKm, unit, 0)}</strong> usable
                    range by{' '}
                    <strong className="tabular">{formatDistance(safeDist - usableKm, unit, 1)}</strong>.
                  </>
                ) : (
                  <>
                    Check nearby stations along this{' '}
                    <strong className="tabular">{formatDistance(safeDist, unit, 1)}</strong> ride.
                  </>
                )}
              </p>
            </div>
          </div>
          <div className="fuel-plan-cta-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={onLoadFuel}
              disabled={loading}
              aria-busy={loading}
            >
              {loading ? (
                <Loader2 size={16} className="fuel-plan-spin" aria-hidden="true" />
              ) : (
                <Fuel size={16} aria-hidden="true" />
              )}
              {loading ? 'Loading fuel stations…' : 'Load fuel stations'}
            </button>
          </div>
        </div>
      )}

      {plan.status === 'direct' && (
        <div className="fuel-plan-body">
          <div className="fuel-plan-callout tone-ok">
            <CheckCircle2 size={18} aria-hidden="true" />
            <div>
              <p className="fuel-plan-verdict">No fuel stop expected with a full tank</p>
              <p className="fuel-plan-copy tabular">
                {directMarginKm !== null && directMarginKm >= 0 ? (
                  <>
                    Finish in <strong>{formatDistance(safeDist, unit, 1)}</strong> with{' '}
                    <strong>{formatDistance(directMarginKm, unit, 1)}</strong> remaining above your
                    20% reserve.
                  </>
                ) : directMarginKm !== null ? (
                  <>
                    Finish in <strong>{formatDistance(safeDist, unit, 1)}</strong>, using{' '}
                    <strong>{formatDistance(Math.abs(directMarginKm), unit, 1)}</strong> of your 20%
                    reserve.
                  </>
                ) : (
                  <>Finish in <strong>{formatDistance(safeDist, unit, 1)}</strong>.</>
                )}
              </p>
            </div>
          </div>

          {backupStop && (
            <div className="fuel-plan-backup">
              <div className="fuel-plan-backup-head">
                <span className="fuel-plan-backup-label">Optional reachable backup</span>
                <span className="fuel-plan-backup-name">{getStopTitle(backupStop).title}</span>
              </div>
              <p className="fuel-plan-backup-meta tabular">
                At {formatDistance(finiteOrZero(backupStop.distanceAlongKm), unit, 1)}
                {backupEtaText ? ` · ETA ${backupEtaText} to turnoff` : ''} ·{' '}
                {formatDistance(finiteOrZero(backupStop.offsetFromRouteKm), unit, 1)} off track
                (straight-line only; road detours can be longer)
              </p>
              <div className="fuel-plan-stop-actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onShowStop(backupStop.id)}
                  aria-label={`Show backup station ${getStopTitle(backupStop).title} on map`}
                >
                  <MapPin size={15} aria-hidden="true" />
                  Show on map
                </button>
                <a
                  className="btn btn-ghost btn-sm"
                  href={buildStationMapsUrl({ lat: backupStop.lat, lng: backupStop.lng })}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Open backup station ${getStopTitle(backupStop).title} in Google Maps`}
                >
                  Google Maps
                  <ArrowUpRight size={15} aria-hidden="true" />
                </a>
              </div>
            </div>
          )}

          {!loaded && (
            <div className="fuel-plan-cta-row">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onLoadFuel}
                disabled={loading}
                aria-busy={loading}
              >
                {loading ? (
                  <Loader2 size={15} className="fuel-plan-spin" aria-hidden="true" />
                ) : (
                  <Fuel size={15} aria-hidden="true" />
                )}
                {loading ? 'Loading fuel…' : 'Load backup fuel stations'}
              </button>
            </div>
          )}
        </div>
      )}

      {plan.status === 'refuel' && (
        <div className="fuel-plan-body">
          <p className="fuel-plan-summary">
            Start full and plan{' '}
            <strong className="tabular">
              {plan.legs.length} suggested {plan.legs.length === 1 ? 'stop' : 'stops'}
            </strong>{' '}
            to keep your 20% reserve. Check access and opening hours for each station. Changing stops can affect the next leg.
          </p>

          <ol className="fuel-plan-list">
            {plan.legs.map((leg, i) => {
              const isLast = i === plan.legs.length - 1;
              const instruction = isLast
                ? 'Fill up to full before heading to the finish.'
                : `Fill up to full before heading toward stop ${i + 2}.`;
              return (
                <FuelStopCard
                  key={leg.stop.id}
                  index={i + 1}
                  stop={leg.stop}
                  travelKm={leg.travelKm}
                  marginKm={leg.marginKm}
                  unit={unit}
                  instruction={instruction}
                  onShowStop={onShowStop}
                />
              );
            })}
          </ol>

          <div className="fuel-plan-finish tabular">
            <Navigation size={16} aria-hidden="true" />
            <span>
              <strong>Finish</strong> at {formatDistance(safeDist, unit, 1)}
              {plan.arrivalMarginKm !== null && Number.isFinite(plan.arrivalMarginKm) && (
                <>
                  {' '}
                  · Arrive with{' '}
                  <strong className={plan.arrivalMarginKm < 0 ? 'fuel-plan-neg' : 'fuel-plan-pos'}>
                    {formatDistance(Math.abs(plan.arrivalMarginKm), unit, 1)}
                  </strong>{' '}
                  {plan.arrivalMarginKm >= 0 ? 'before reserve' : 'into reserve'}
                </>
              )}
            </span>
          </div>
        </div>
      )}

      {plan.status === 'unreachable' && (
        <div className="fuel-plan-body">
          <div className="fuel-plan-callout tone-danger">
            <ShieldAlert size={18} aria-hidden="true" />
            <div>
              <p className="fuel-plan-verdict">Fuel stops do not reach the finish</p>
              <p className="fuel-plan-copy">
                Mapped stops cannot bridge this ride within your 80% usable range. Shorten the ride,
                check a confirmed town pump off-route, or carry extra fuel.
                {usableKm > 0 && (
                  <>
                    {' '}
                    If heading out-and-back with no confirmed fuel ahead, turn around by{' '}
                    <strong className="tabular">{formatDistance(usableKm / 2, unit, 1)}</strong>.
                  </>
                )}
              </p>
            </div>
          </div>

          <dl className="fuel-plan-gap-grid tabular">
            <div>
              <dt>One-way reach</dt>
              <dd>{formatDistance(finiteOrZero(plan.lastReachableKm), unit, 1)}</dd>
            </div>
            <div>
              <dt>Remaining route</dt>
              <dd className="fuel-plan-neg">
                {formatDistance(Math.max(0, safeDist - finiteOrZero(plan.lastReachableKm)), unit, 1)}
              </dd>
            </div>
            {plan.nextGapKm !== null && Number.isFinite(plan.nextGapKm) && (
              <div>
                <dt>Next gap</dt>
                <dd>{formatDistance(finiteOrZero(plan.nextGapKm), unit, 1)}</dd>
              </div>
            )}
            {plan.nextGapKm !== null &&
              Number.isFinite(plan.nextGapKm) &&
              plan.nextGapKm > usableKm && (
                <div>
                  <dt>Shortfall</dt>
                  <dd className="fuel-plan-neg">
                    {formatDistance(plan.nextGapKm - usableKm, unit, 1)}
                  </dd>
                </div>
              )}
          </dl>

          {plan.legs.length > 0 && (
            <div className="fuel-plan-partial">
              <p className="fuel-plan-partial-heading">
                Stops reachable from start (do not reach finish)
              </p>
              <ol className="fuel-plan-list">
                {plan.legs.map((leg, i) => (
                  <FuelStopCard
                    key={leg.stop.id}
                    index={i + 1}
                    stop={leg.stop}
                    travelKm={leg.travelKm}
                    marginKm={leg.marginKm}
                    unit={unit}
                    instruction="Reachable leg only — does not complete the route."
                    partial
                    onShowStop={onShowStop}
                  />
                ))}
              </ol>
            </div>
          )}

          <div className="fuel-plan-cta-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onLoadFuel}
              disabled={loading}
              aria-busy={loading}
            >
              {loading ? (
                <Loader2 size={15} className="fuel-plan-spin" aria-hidden="true" />
              ) : (
                <RefreshCw size={15} aria-hidden="true" />
              )}
              {loading ? 'Refreshing fuel…' : loaded ? 'Refresh fuel stations' : 'Load fuel stations'}
            </button>
          </div>
        </div>
      )}

      <footer className="fuel-plan-notes">
        <Clock size={14} aria-hidden="true" />
        <p>
          Estimates assume a full tank and 20% reserve. Off-track distances are straight-line only;
          road detours can be longer. Confirm access, fuel grade, and hours before riding.
        </p>
      </footer>
    </section>
  );
}
