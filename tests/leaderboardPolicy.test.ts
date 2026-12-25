import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SYNTHETIC_RETIRE_ACTIVE_CONTRIBUTORS,
  SYNTHETIC_RETIRE_TOTAL_COMPLETIONS,
  evaluateSyntheticRetirementPolicy,
} from '../src/lib/leaderboardPolicy.ts';
import type { LeaderboardDemoRider, RankedContributor } from '../src/lib/leaderboards.ts';
import type { RiderProfile } from '../src/types.ts';

function makeContributor(id: string, routesCreated: number, completions: number, notes: number): RankedContributor {
  const user: RiderProfile = {
    id,
    username: id,
    displayName: `Rider ${id}`,
    homeBase: 'Phoenix, AZ',
    homeCoords: null,
    bike: '',
    bio: '',
    avatarInitials: id.slice(0, 2).toUpperCase(),
    accentColor: '#996127',
    distanceUnit: 'mi',
    theme: 'dark',
    useCurrentLocation: true,
    autoRoadRouting: false,
    createdAt: '2026-01-01T00:00:00Z',
  };
  return { user, routesCreated, completions, notes };
}

const DEMO_RIDERS: LeaderboardDemoRider[] = [
  { position: 1, username: 'ApexJuniper' },
  { position: 2, username: 'MesaThrottle' },
  { position: 3, username: 'CinderSwitch' },
  { position: 4, username: 'SaguaroLine' },
  { position: 5, username: 'CopperSwitchback' },
];

test('evaluateSyntheticRetirementPolicy seeds when real participation is low', () => {
  const real = [makeContributor('u1', 1, 1, 0), makeContributor('u2', 0, 1, 0)];
  const result = evaluateSyntheticRetirementPolicy(real, DEMO_RIDERS);

  assert.equal(result.status, 'seeding');
  assert.equal(result.activeContributorCount, 2);
  assert.equal(result.syntheticShownCount, 5);
  assert.equal(result.syntheticRetiredCount, 0);
  // Real riders always appear before demo placeholders
  assert.equal(result.rows[0].kind, 'real');
  assert.equal(result.rows[1].kind, 'real');
  assert.equal(result.rows[2].kind, 'demo');
});

test('evaluateSyntheticRetirementPolicy phases out placeholders as real contributors grow', () => {
  const real = Array.from({ length: 7 }, (_, i) => makeContributor(`u${i}`, 1, 1, 0));
  const result = evaluateSyntheticRetirementPolicy(real, DEMO_RIDERS);

  assert.equal(result.status, 'phasing_out');
  assert.equal(result.activeContributorCount, 7);
  // Target board size 10 -> 7 real + 3 demo kept, 2 retired
  assert.equal(result.syntheticShownCount, 3);
  assert.equal(result.syntheticRetiredCount, 2);
  assert.equal(result.rows.length, 10);
});

test('evaluateSyntheticRetirementPolicy fully retires placeholders at contributor or completion threshold', () => {
  const enoughContributors = Array.from(
    { length: SYNTHETIC_RETIRE_ACTIVE_CONTRIBUTORS },
    (_, i) => makeContributor(`u${i}`, 1, 0, 0),
  );
  const byContributors = evaluateSyntheticRetirementPolicy(enoughContributors, DEMO_RIDERS);
  assert.equal(byContributors.status, 'retired');
  assert.equal(byContributors.syntheticShownCount, 0);
  assert.equal(byContributors.syntheticRetiredCount, 5);
  assert.ok(byContributors.rows.every((r) => r.kind === 'real'));

  const enoughCompletions = [makeContributor('u1', 0, SYNTHETIC_RETIRE_TOTAL_COMPLETIONS, 0)];
  const byCompletions = evaluateSyntheticRetirementPolicy(enoughCompletions, DEMO_RIDERS);
  assert.equal(byCompletions.status, 'retired');
  assert.equal(byCompletions.syntheticShownCount, 0);
  assert.equal(byCompletions.syntheticRetiredCount, 5);
});

test('evaluateSyntheticRetirementPolicy preserves case-insensitive collision protection', () => {
  const real = [makeContributor('apexjuniper', 1, 0, 0)];
  const result = evaluateSyntheticRetirementPolicy(real, DEMO_RIDERS);
  const demoNames = result.rows
    .filter((r) => r.kind === 'demo')
    .map((r) => r.kind === 'demo' ? r.username.toLowerCase() : '');
  assert.ok(!demoNames.includes('apexjuniper'));
});
