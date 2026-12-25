import { useLayoutEffect, useState } from 'react';
import { Bike, Check, Pencil, Plus, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppStore';
import { formatDistance } from '../lib/geo';
import { distanceInputToKm, KM_PER_MILE, kmToDistanceInput } from '../lib/tripPlanner';
import type { DistanceUnit } from '../types';
import {
  BIKE_SKILL_LEVELS,
  BIKE_TERRAIN_OPTIONS,
  MAX_BIKE_RANGE_KM,
  MIN_BIKE_RANGE_KM,
  sanitizeBikeName,
  sanitizeBikeRangeKm,
  type BikeSkillLevel,
  type GarageBike,
} from '../lib/riderPrefs';
import { useRiderPrefs } from '../lib/useRiderPrefs';
import './RiderExperience.css';

function getBikeRangeLimits(unit: DistanceUnit): { min: number; max: number } {
  if (unit === 'mi') {
    return {
      min: Math.ceil((MIN_BIKE_RANGE_KM / KM_PER_MILE) * 10) / 10,
      max: Math.floor((MAX_BIKE_RANGE_KM / KM_PER_MILE) * 10) / 10,
    };
  }
  return {
    min: MIN_BIKE_RANGE_KM,
    max: MAX_BIKE_RANGE_KM,
  };
}

function formatRangeValue(rangeKm: number, unit: DistanceUnit): string {
  return formatDistance(rangeKm, unit, 0);
}

function formatRangeInput(rangeKm: number, unit: DistanceUnit): string {
  return String(kmToDistanceInput(rangeKm, unit, unit === 'mi' ? 1 : 1));
}

export function GaragePanel() {
  const { activeUser, distanceUnit, notify } = useApp();
  const {
    prefs,
    activeBike,
    loading,
    saving,
    error,
    saveBike,
    removeBike,
    setActiveBike,
  } = useRiderPrefs();

  if (!activeUser) return null;
  return (
    <GaragePanelInner
      key={activeUser.id}
      distanceUnit={distanceUnit}
      bikes={prefs.garage.bikes}
      activeBikeId={activeBike?.id ?? null}
      loading={loading}
      saving={saving}
      error={error}
      saveBike={saveBike}
      removeBike={removeBike}
      setActiveBike={setActiveBike}
      notify={notify}
    />
  );
}

function GaragePanelInner({
  distanceUnit,
  bikes,
  activeBikeId,
  loading,
  saving,
  error,
  saveBike,
  removeBike,
  setActiveBike,
  notify,
}: {
  distanceUnit: 'mi' | 'km';
  bikes: GarageBike[];
  activeBikeId: string | null;
  loading: boolean;
  saving: boolean;
  error: string | null;
  saveBike: (bike: GarageBike, makeActive?: boolean) => Promise<{ ok: boolean; error?: string }>;
  removeBike: (bikeId: string) => Promise<{ ok: boolean; error?: string }>;
  setActiveBike: (bikeId: string | null) => Promise<{ ok: boolean; error?: string }>;
  notify: (message: string) => void;
}) {
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [rangeInput, setRangeInput] = useState(distanceUnit === 'mi' ? '180' : '290');
  const [rangeInputUnit, setRangeInputUnit] = useState<DistanceUnit>(distanceUnit);
  const [originalRangeKm, setOriginalRangeKm] = useState<number | null>(null);
  const [dirtyRangeKm, setDirtyRangeKm] = useState<number | null>(null);
  const [rangeDirty, setRangeDirty] = useState(false);
  const [skill, setSkill] = useState<BikeSkillLevel>('Intermediate');
  const [terrain, setTerrain] = useState<string[]>(['paved', 'curves']);
  const [makeActive, setMakeActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  const rangeLimits = getBikeRangeLimits(distanceUnit);
  const canonicalRangeKm = !rangeDirty && originalRangeKm !== null ? originalRangeKm : dirtyRangeKm;
  const displayedRangeInput =
    rangeInputUnit !== distanceUnit && canonicalRangeKm !== null && Number.isFinite(canonicalRangeKm)
      ? formatRangeInput(canonicalRangeKm, distanceUnit)
      : rangeInput;

  const displayedRangeNum = Number(displayedRangeInput);
  const rangeInputMin =
    canonicalRangeKm !== null &&
    sanitizeBikeRangeKm(canonicalRangeKm) !== null &&
    Number.isFinite(displayedRangeNum) &&
    displayedRangeNum < rangeLimits.min
      ? displayedRangeNum
      : rangeLimits.min;

  useLayoutEffect(() => {
    if (rangeInputUnit === distanceUnit) return;
    if (canonicalRangeKm !== null && Number.isFinite(canonicalRangeKm)) {
      setRangeInput(formatRangeInput(canonicalRangeKm, distanceUnit));
    }
    setRangeInputUnit(distanceUnit);
  }, [canonicalRangeKm, distanceUnit, rangeInputUnit]);

  const openAdd = () => {
    const defaultInput = distanceUnit === 'mi' ? '180' : '290';
    setEditingId(null);
    setName('');
    setRangeInput(defaultInput);
    setRangeInputUnit(distanceUnit);
    setOriginalRangeKm(null);
    setDirtyRangeKm(distanceInputToKm(Number(defaultInput), distanceUnit));
    setRangeDirty(true);
    setSkill('Intermediate');
    setTerrain(['paved', 'curves']);
    setMakeActive(true);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = (bike: GarageBike) => {
    setEditingId(bike.id);
    setName(bike.name);
    setRangeInput(formatRangeInput(bike.rangeKm, distanceUnit));
    setRangeInputUnit(distanceUnit);
    setOriginalRangeKm(bike.rangeKm);
    setDirtyRangeKm(null);
    setRangeDirty(false);
    setSkill(bike.skill);
    setTerrain(bike.terrain.length > 0 ? [...bike.terrain] : []);
    setMakeActive(bike.id === activeBikeId);
    setFormError(null);
    setFormOpen(true);
  };

  const toggleTerrain = (token: string) => {
    setTerrain((prev) =>
      prev.includes(token) ? prev.filter((t) => t !== token) : [...prev, token],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = sanitizeBikeName(name);
    if (!cleanName) {
      setFormError('Enter a motorcycle name (e.g. Yamaha Tenere 700).');
      return;
    }
    let rangeKm: number | null;
    if (!rangeDirty && originalRangeKm !== null) {
      rangeKm = originalRangeKm;
    } else {
      const rangeKmCandidate = dirtyRangeKm;
      rangeKm = rangeKmCandidate !== null ? sanitizeBikeRangeKm(rangeKmCandidate) : null;
    }
    if (rangeKm === null) {
      setFormError(`Enter a range between ${rangeLimits.min} and ${rangeLimits.max} ${distanceUnit}.`);
      return;
    }

    const bike: GarageBike = {
      id: editingId ?? `bike-${Date.now().toString(36)}`,
      name: cleanName,
      rangeKm,
      terrain: [...terrain],
      skill,
    };

    const res = await saveBike(bike, makeActive);
    if (!res.ok) {
      setFormError(res.error ?? 'Could not save motorcycle.');
      return;
    }
    setFormOpen(false);
    setEditingId(null);
    setFormError(null);
    notify(editingId ? `Updated ${cleanName}` : `Added ${cleanName} to garage`);
  };

  const handleActivate = async (bike: GarageBike) => {
    const res = await setActiveBike(bike.id);
    if (res.ok) notify(`Active bike set to ${bike.name}`);
    else if (res.error) notify(res.error);
  };

  const handleRemove = async (bike: GarageBike) => {
    const res = await removeBike(bike.id);
    if (res.ok) {
      if (editingId === bike.id) {
        setFormOpen(false);
        setEditingId(null);
      }
      notify(`Removed ${bike.name}`);
    } else if (res.error) {
      notify(res.error);
    }
  };

  return (
    <section id="garage" className="panel" style={{ display: 'grid', gap: '1rem', minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem' }}>
        <div>
          <h2 className="panel-title" style={{ marginBottom: 0, display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
            <Bike size={18} color="var(--course)" aria-hidden="true" />
            Motorcycle garage ({bikes.length})
          </h2>
          <p style={{ margin: '0.25rem 0 0', fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Your active bike tunes route compatibility on Home and in the ride planner. Discovery stays usable without a garage.
          </p>
        </div>
        {!formOpen && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={openAdd}
            disabled={loading || saving}
          >
            <Plus size={14} aria-hidden="true" />
            Add bike
          </button>
        )}
      </div>

      {error && (
        <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--warn)' }}>
          {error}
        </p>
      )}

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          style={{
            display: 'grid',
            gap: '0.75rem',
            padding: '0.9rem',
            border: '1px solid var(--line-strong)',
            background: 'var(--bg-elevated)',
          }}
        >
          <div className="field">
            <label htmlFor="garage-bike-name">Motorcycle name</label>
            <input
              id="garage-bike-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Yamaha Tenere 700"
              maxLength={80}
              required
            />
          </div>

          <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
            <div className="field">
              <label htmlFor="garage-bike-range">Fuel / battery range ({distanceUnit})</label>
              <input
                id="garage-bike-range"
                type="number"
                className="input tabular"
                value={displayedRangeInput}
                onChange={(e) => {
                  const raw = e.target.value;
                  setRangeInput(raw);
                  setRangeInputUnit(distanceUnit);
                  setRangeDirty(true);
                  const trimmed = raw.trim();
                  const parsed = Number(trimmed);
                  setDirtyRangeKm(
                    trimmed !== '' && Number.isFinite(parsed)
                      ? distanceInputToKm(parsed, distanceUnit)
                      : null,
                  );
                }}
                min={rangeInputMin}
                max={rangeLimits.max}
                step="any"
                required
              />
            </div>

            <div className="field">
              <label htmlFor="garage-bike-skill">Riding skill preference</label>
              <select
                id="garage-bike-skill"
                className="select"
                value={skill}
                onChange={(e) => setSkill(e.target.value as BikeSkillLevel)}
              >
                {BIKE_SKILL_LEVELS.map((level) => (
                  <option key={level} value={level}>{level}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="field">
            <span>Preferred terrain &amp; surfaces</span>
            <div className="terrain-chip-grid" role="group" aria-label="Preferred terrain">
              {BIKE_TERRAIN_OPTIONS.map((token) => {
                const selected = terrain.includes(token);
                return (
                  <button
                    key={token}
                    type="button"
                    className={`terrain-chip-btn${selected ? ' selected' : ''}`}
                    aria-pressed={selected}
                    onClick={() => toggleTerrain(token)}
                  >
                    {token}
                  </button>
                );
              })}
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.84rem', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={makeActive}
              onChange={(e) => setMakeActive(e.target.checked)}
              style={{ width: 16, height: 16, accentColor: 'var(--accent)' }}
            />
            Set as active bike
          </label>

          {formError && (
            <p role="alert" style={{ margin: 0, fontSize: '0.82rem', color: 'var(--danger)' }}>
              {formError}
            </p>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.5rem' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setFormOpen(false);
                setEditingId(null);
                setFormError(null);
              }}
              disabled={saving}
            >
              Cancel
            </button>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
              {editingId ? 'Save bike' : 'Add to garage'}
            </button>
          </div>
        </form>
      )}

      {bikes.length > 0 ? (
        <div className="garage-list">
          {bikes.map((bike) => {
            const isActive = bike.id === activeBikeId;
            return (
              <div key={bike.id} className={`garage-bike-card${isActive ? ' active' : ''}`}>
                <div className="garage-bike-top">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="garage-bike-name">
                      {bike.name}
                      {isActive && (
                        <span
                          className="fit-pill fit-pill-good"
                          style={{ marginLeft: '0.5rem', verticalAlign: 'middle' }}
                        >
                          <Check size={11} aria-hidden="true" />
                          Active
                        </span>
                      )}
                    </h3>
                    <div className="garage-bike-meta tabular">
                      Range: {formatRangeValue(bike.rangeKm, distanceUnit)} · Skill: {bike.skill}
                    </div>
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem' }}>
                    {!isActive && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void handleActivate(bike)}
                        disabled={saving}
                      >
                        Set active
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => openEdit(bike)}
                      aria-label={`Edit ${bike.name}`}
                      disabled={saving}
                    >
                      <Pencil size={14} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => void handleRemove(bike)}
                      aria-label={`Remove ${bike.name}`}
                      disabled={saving}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                {bike.terrain.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.3rem' }}>
                    {bike.terrain.map((t) => (
                      <span key={t} className="tag-chip" style={{ textTransform: 'capitalize' }}>
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        !formOpen && (
          <p style={{ margin: 0, color: 'var(--ink-dim)', fontSize: '0.88rem' }}>
            No bikes saved yet. Add one or more bikes to compare range, terrain, and skill fit across routes.
          </p>
        )
      )}
    </section>
  );
}
