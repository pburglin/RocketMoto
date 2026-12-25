import {
  appendDemoContributors,
  type ContributorRow,
  type LeaderboardDemoRider,
  type RankedContributor,
} from './leaderboards.ts';

export type SyntheticRankingStatus = 'seeding' | 'phasing_out' | 'retired';

export const SYNTHETIC_SOFT_START_ACTIVE_CONTRIBUTORS = 5;
export const SYNTHETIC_RETIRE_ACTIVE_CONTRIBUTORS = 10;
export const SYNTHETIC_RETIRE_TOTAL_COMPLETIONS = 25;
export const SYNTHETIC_TARGET_BOARD_SIZE = 10;

export interface SyntheticRetirementResult {
  status: SyntheticRankingStatus;
  activeContributorCount: number;
  realRiderCount: number;
  realCompletionCount: number;
  syntheticAvailableCount: number;
  syntheticShownCount: number;
  syntheticRetiredCount: number;
  rows: ContributorRow[];
  explanation: string;
}

export interface SyntheticPolicyOptions {
  softStartActiveContributors?: number;
  retireActiveContributors?: number;
  retireTotalCompletions?: number;
  targetBoardSize?: number;
}

/**
 * RM-303: Progressively retires synthetic/demo leaderboard placeholder riders as
 * genuine rider participation grows. Real riders are always ranked first and never
 * displaced by synthetic placeholders.
 */
export function evaluateSyntheticRetirementPolicy(
  rankedReal: RankedContributor[],
  demoRiders: LeaderboardDemoRider[],
  options?: SyntheticPolicyOptions,
): SyntheticRetirementResult {
  const softStart = options?.softStartActiveContributors ?? SYNTHETIC_SOFT_START_ACTIVE_CONTRIBUTORS;
  const retireContributors = options?.retireActiveContributors ?? SYNTHETIC_RETIRE_ACTIVE_CONTRIBUTORS;
  const retireCompletions = options?.retireTotalCompletions ?? SYNTHETIC_RETIRE_TOTAL_COMPLETIONS;
  const targetBoardSize = options?.targetBoardSize ?? SYNTHETIC_TARGET_BOARD_SIZE;

  const activeContributorCount = rankedReal.filter(
    (entry) => entry.routesCreated + entry.completions + entry.notes > 0,
  ).length;
  const realRiderCount = rankedReal.length;
  const realCompletionCount = rankedReal.reduce((sum, entry) => sum + entry.completions, 0);

  // Use existing helper to preserve case-insensitive username collision protection.
  const allCombined = appendDemoContributors(rankedReal, demoRiders);
  const realRows = allCombined.filter((row) => row.kind === 'real');
  const candidateDemoRows = allCombined.filter((row) => row.kind === 'demo');
  const syntheticAvailableCount = candidateDemoRows.length;

  const shouldRetireCompletely =
    activeContributorCount >= retireContributors ||
    realCompletionCount >= retireCompletions;

  if (syntheticAvailableCount === 0) {
    return {
      status: 'retired',
      activeContributorCount,
      realRiderCount,
      realCompletionCount,
      syntheticAvailableCount: 0,
      syntheticShownCount: 0,
      syntheticRetiredCount: 0,
      rows: realRows,
      explanation: 'Showing genuine community riders only.',
    };
  }

  if (shouldRetireCompletely) {
    return {
      status: 'retired',
      activeContributorCount,
      realRiderCount,
      realCompletionCount,
      syntheticAvailableCount,
      syntheticShownCount: 0,
      syntheticRetiredCount: syntheticAvailableCount,
      rows: realRows,
      explanation:
        `Synthetic placeholder riders have been retired (${activeContributorCount} active riders, ${realCompletionCount} completed rides).`,
    };
  }

  if (activeContributorCount >= softStart || realRiderCount >= targetBoardSize) {
    const remainingSlots = Math.max(0, targetBoardSize - realRows.length);
    const keptDemoRows = candidateDemoRows.slice(0, remainingSlots);
    const retiredCount = syntheticAvailableCount - keptDemoRows.length;
    const status: SyntheticRankingStatus = keptDemoRows.length === 0 ? 'retired' : 'phasing_out';
    return {
      status,
      activeContributorCount,
      realRiderCount,
      realCompletionCount,
      syntheticAvailableCount,
      syntheticShownCount: keptDemoRows.length,
      syntheticRetiredCount: retiredCount,
      rows: [...realRows, ...keptDemoRows],
      explanation:
        status === 'retired'
          ? 'Synthetic placeholder riders have been retired as real riders filled the leaderboard.'
          : `Demo placeholder riders are phasing out as genuine participation grows (${activeContributorCount}/${retireContributors} active riders).`,
    };
  }

  return {
    status: 'seeding',
    activeContributorCount,
    realRiderCount,
    realCompletionCount,
    syntheticAvailableCount,
    syntheticShownCount: syntheticAvailableCount,
    syntheticRetiredCount: 0,
    rows: allCombined,
    explanation:
      `Placeholder demo rows are clearly labeled and automatically retire at ${retireContributors} active riders or ${retireCompletions} real completions.`,
  };
}
