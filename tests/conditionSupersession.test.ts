import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConditionRecord,
  getSupersededConditionIds,
  isConditionFresh,
  partitionConditions,
  summarizeRouteConditions,
  type ConditionSupersessionRecord,
  type RouteCondition,
} from '../src/lib/routeConditions.ts';

const NOW_ISO = '2026-12-25T12:00:00.000Z';
const NOW_MS = Date.parse(NOW_ISO);

function makeCondition(overrides: Partial<RouteCondition> & { id: string }): RouteCondition {
  return {
    routeId: 'route-a',
    lat: 34.5,
    lng: -111.5,
    sourceType: 'community_observation',
    category: 'obstacle',
    severity: 'caution',
    summary: 'Road condition report',
    details: '',
    sourceRef: null,
    sourceUrl: null,
    photoUrls: [],
    reportedAt: '2026-12-20T12:00:00.000Z',
    expiresAt: '2026-12-30T12:00:00.000Z',
    status: 'active',
    supersedesId: null,
    moderationNote: null,
    createdBy: 'rider-1',
    createdAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-20T12:00:00.000Z',
    ...overrides,
  };
}

describe('getSupersededConditionIds & partitionConditions', () => {
  it('allows active, resolved, and expired corrections to permanently supersede older same-route targets', () => {
    const oldActive = makeCondition({
      id: 'c-old',
      reportedAt: '2026-12-10T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      status: 'active',
    });

    for (const correction of [
      makeCondition({
        id: 'c-active',
        reportedAt: '2026-12-21T12:00:00.000Z',
        expiresAt: '2026-12-31T12:00:00.000Z',
        status: 'active',
        supersedesId: 'c-old',
      }),
      makeCondition({
        id: 'c-resolved',
        reportedAt: '2026-12-21T12:00:00.000Z',
        expiresAt: '2026-12-31T12:00:00.000Z',
        status: 'resolved',
        supersedesId: 'c-old',
      }),
      makeCondition({
        id: 'c-expired-status',
        reportedAt: '2026-12-15T12:00:00.000Z',
        expiresAt: '2026-12-20T12:00:00.000Z',
        status: 'expired',
        supersedesId: 'c-old',
      }),
      makeCondition({
        id: 'c-expired-time',
        reportedAt: '2026-12-15T12:00:00.000Z',
        expiresAt: '2026-12-20T12:00:00.000Z',
        status: 'active',
        supersedesId: 'c-old',
      }),
    ]) {
      const list = [oldActive, correction];
      const suppressed = getSupersededConditionIds(list, NOW_MS);
      assert.ok(suppressed.has('c-old'), `expected ${correction.id} to suppress c-old`);

      const partitioned = partitionConditions(list, NOW_MS);
      assert.ok(
        !partitioned.fresh.some((c) => c.id === 'c-old'),
        `old report must never revive under ${correction.id}`,
      );
      assert.ok(partitioned.supersededIds.has('c-old'));
      assert.ok(partitioned.history.some((c) => c.id === 'c-old'));
    }

    // Verify expired correction yields zero fresh reports and unknown summary (no revival)
    const expiredFix = makeCondition({
      id: 'c-expired',
      reportedAt: '2026-12-15T12:00:00.000Z',
      expiresAt: '2026-12-20T12:00:00.000Z',
      status: 'expired',
      supersedesId: 'c-old',
    });
    const summary = summarizeRouteConditions([oldActive, expiredFix], NOW_MS);
    assert.equal(summary.freshCount, 0);
    assert.equal(summary.overallStatus, 'unknown');
  });

  it('handles multi-step chains and never revives earlier links after expiry', () => {
    const a = makeCondition({
      id: 'a',
      reportedAt: '2026-12-01T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
    });
    const b = makeCondition({
      id: 'b',
      reportedAt: '2026-12-10T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'a',
    });
    const c = makeCondition({
      id: 'c',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'b',
    });

    const activeChain = partitionConditions([a, b, c], NOW_MS);
    assert.deepEqual(Array.from(activeChain.supersededIds).sort(), ['a', 'b']);
    assert.deepEqual(activeChain.fresh.map((x) => x.id), ['c']);

    const expiredTail = { ...c, status: 'expired' as const, expiresAt: '2026-12-22T12:00:00.000Z' };
    const afterExpiry = partitionConditions([a, b, expiredTail], NOW_MS);
    assert.deepEqual(Array.from(afterExpiry.supersededIds).sort(), ['a', 'b']);
    assert.deepEqual(afterExpiry.fresh, []);
  });

  it('does not let pending_review or rejected corrections suppress a target (including mid-chain)', () => {
    const a = makeCondition({
      id: 'a',
      reportedAt: '2026-12-01T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
    });
    const pending = makeCondition({
      id: 'b-pending',
      reportedAt: '2026-12-10T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      status: 'pending_review',
      supersedesId: 'a',
    });
    const rejected = makeCondition({
      id: 'b-rejected',
      reportedAt: '2026-12-11T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      status: 'rejected',
      supersedesId: 'a',
    });
    const c = makeCondition({
      id: 'c-after-pending',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      status: 'active',
      supersedesId: 'b-pending',
    });

    const result = partitionConditions([a, pending, rejected, c], NOW_MS);
    assert.ok(!result.supersededIds.has('a'));
    assert.ok(result.supersededIds.has('b-pending'));
    assert.deepEqual(result.fresh.map((x) => x.id).sort(), ['a', 'c-after-pending']);
  });

  it('prevents community observations from overriding official restrictions', () => {
    const official = makeCondition({
      id: 'off-1',
      sourceType: 'official_restriction',
      severity: 'closure',
      category: 'closure',
      reportedAt: '2026-12-10T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
    });
    const communityAttempt = makeCondition({
      id: 'comm-1',
      sourceType: 'community_observation',
      severity: 'clear',
      category: 'clear',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'off-1',
    });

    const blocked = partitionConditions([official, communityAttempt], NOW_MS);
    assert.ok(!blocked.supersededIds.has('off-1'));
    assert.ok(blocked.fresh.some((c) => c.id === 'off-1'));

    const officialFix = makeCondition({
      id: 'off-2',
      sourceType: 'official_restriction',
      severity: 'clear',
      category: 'clear',
      reportedAt: '2026-12-22T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'off-1',
    });
    const allowed = partitionConditions([official, officialFix], NOW_MS);
    assert.ok(allowed.supersededIds.has('off-1'));
    assert.deepEqual(allowed.fresh.map((c) => c.id), ['off-2']);

    const commTarget = makeCondition({
      id: 'comm-old',
      sourceType: 'community_observation',
      reportedAt: '2026-12-10T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
    });
    const offOverride = makeCondition({
      id: 'off-override',
      sourceType: 'official_restriction',
      severity: 'closure',
      category: 'closure',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'comm-old',
    });
    const commReplaced = partitionConditions([commTarget, offOverride], NOW_MS);
    assert.ok(commReplaced.supersededIds.has('comm-old'));
    assert.deepEqual(commReplaced.fresh.map((c) => c.id), ['off-override']);
  });

  it('rejects future-dated, invalid-timestamp, older-target, cross-route, and self-superseding corrections', () => {
    const base = makeCondition({
      id: 'base',
      routeId: 'route-a',
      reportedAt: '2026-12-15T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
    });
    const future = makeCondition({
      id: 'future',
      reportedAt: '2026-12-25T12:00:01.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'base',
    });
    const missingReported = makeCondition({
      id: 'missing-reported',
      reportedAt: '',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'base',
    });
    const invalidReported = makeCondition({
      id: 'invalid-reported',
      reportedAt: 'not-a-timestamp',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'base',
    });
    const invalidExpiry = makeCondition({
      id: 'invalid-expiry',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: 'bad-date',
      supersedesId: 'base',
    });
    const invertedExpiry = makeCondition({
      id: 'inverted-expiry',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-19T12:00:00.000Z',
      supersedesId: 'base',
    });
    const olderThanTarget = makeCondition({
      id: 'older',
      reportedAt: '2026-12-10T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'base',
    });
    const otherRoute = makeCondition({
      id: 'other-route',
      routeId: 'route-b',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'base',
    });
    const selfLink = makeCondition({
      id: 'self',
      reportedAt: '2026-12-20T12:00:00.000Z',
      expiresAt: '2026-12-31T12:00:00.000Z',
      supersedesId: 'self',
    });

    const result = partitionConditions(
      [base, future, missingReported, invalidReported, invalidExpiry, invertedExpiry, olderThanTarget, otherRoute, selfLink],
      NOW_MS,
    );
    assert.equal(result.supersededIds.size, 0);
    assert.ok(result.fresh.some((c) => c.id === 'base'));
    assert.ok(!result.fresh.some((c) => c.id === 'future'));
    assert.ok(!result.fresh.some((c) => c.id === 'missing-reported'));
    assert.ok(!result.fresh.some((c) => c.id === 'invalid-reported'));
  });

  it('supports minimal 7-field projection for digest reuse', () => {
    const records: ConditionSupersessionRecord[] = [
      {
        id: 'r1-old',
        routeId: 'route-1',
        sourceType: 'community_observation',
        status: 'active',
        reportedAt: '2026-12-01T00:00:00.000Z',
        supersedesId: null,
        expiresAt: '2026-12-31T00:00:00.000Z',
      },
      {
        id: 'r1-fix',
        routeId: 'route-1',
        sourceType: 'community_observation',
        status: 'expired',
        reportedAt: '2026-12-10T00:00:00.000Z',
        supersedesId: 'r1-old',
        expiresAt: '2026-12-15T00:00:00.000Z',
      },
      {
        id: 'r2-old',
        routeId: 'route-2',
        sourceType: 'official_restriction',
        status: 'active',
        reportedAt: '2026-12-01T00:00:00.000Z',
        supersedesId: null,
        expiresAt: '2026-12-31T00:00:00.000Z',
      },
      {
        id: 'r2-comm-bad',
        routeId: 'route-2',
        sourceType: 'community_observation',
        status: 'active',
        reportedAt: '2026-12-12T00:00:00.000Z',
        supersedesId: 'r2-old',
        expiresAt: '2026-12-31T00:00:00.000Z',
      },
    ];

    const suppressed = getSupersededConditionIds(records, NOW_MS);
    assert.deepEqual(Array.from(suppressed), ['r1-old']);
  });
});

describe('isConditionFresh', () => {
  it('requires valid reportedAt <= now and valid future expiresAt', () => {
    assert.equal(
      isConditionFresh(
        makeCondition({ id: 'at-now', reportedAt: NOW_ISO, expiresAt: '2026-12-26T12:00:00.000Z' }),
        NOW_MS,
      ),
      true,
    );
    assert.equal(
      isConditionFresh(
        makeCondition({ id: 'future', reportedAt: '2026-12-25T12:00:01.000Z', expiresAt: '2026-12-26T12:00:00.000Z' }),
        NOW_MS,
      ),
      false,
    );
    assert.equal(
      isConditionFresh(
        makeCondition({ id: 'missing', reportedAt: '', expiresAt: '2026-12-26T12:00:00.000Z' }),
        NOW_MS,
      ),
      false,
    );
    assert.equal(
      isConditionFresh(
        makeCondition({ id: 'invalid', reportedAt: 'garbage', expiresAt: '2026-12-26T12:00:00.000Z' }),
        NOW_MS,
      ),
      false,
    );
  });
});

describe('buildConditionRecord', () => {
  it('normalizes blank supersedesId to null and trims valid IDs', () => {
    const actor = { userId: 'u1', moderation: { supported: true, isTrusted: true, isAdmin: false } };
    const blank = buildConditionRecord(
      {
        routeId: 'route-a',
        location: { lat: 34.5, lng: -111.5 },
        sourceType: 'community_observation',
        category: 'obstacle',
        severity: 'caution',
        summary: 'Fallen branch',
        details: '',
        supersedesId: '   ',
      },
      actor,
      { id: 'c1', nowIso: NOW_ISO },
    );
    assert.equal(blank.ok, true);
    if (blank.ok) assert.equal(blank.record.supersedesId, null);

    const linked = buildConditionRecord(
      {
        routeId: 'route-a',
        location: { lat: 34.5, lng: -111.5 },
        sourceType: 'community_observation',
        category: 'clear',
        severity: 'clear',
        summary: 'Branch cleared',
        details: '',
        supersedesId: '  c1  ',
      },
      actor,
      { id: 'c2', nowIso: NOW_ISO },
    );
    assert.equal(linked.ok, true);
    if (linked.ok) assert.equal(linked.record.supersedesId, 'c1');
  });
});
