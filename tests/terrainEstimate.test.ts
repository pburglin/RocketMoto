import test from 'node:test';
import assert from 'node:assert/strict';
import { isTerrainEstimate } from '../src/lib/terrainEstimate.ts';

const ignCredit = '© IGN BD TOPO · road elevation estimate · December 2026';

test('RM-107: the approved IGN road elevation credit identifies an estimate', () => {
  assert.equal(isTerrainEstimate(ignCredit), true);
});

test('RM-107: IGN lookalikes do not identify estimates', () => {
  for (const source of [`${ignCredit} extra`, ignCredit.replace('December', 'November'), '© IGN BD TOPO · arbitrary']) {
    assert.equal(isTerrainEstimate(source), false, source);
  }
});
