import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const track = [{ lat: 34, lng: -112 }, { lat: 34, lng: -111.99 }];
const geometry = { paths: [[[-112, 34], [-111.99, 34]]] };
const agency = {
  spatialReference: { wkid: 4326, latestWkid: 4326 },
  exceededTransferLimit: false,
  features: [
    { attributes: { OBJECTID: 3, ignored: 'not-for-output' }, geometry },
    { attributes: { objectid: 4 }, geometry },
  ],
};

function run(exportData: unknown, points: unknown = track) {
  const dir = mkdtempSync(join(tmpdir(), 'agency-audit-'));
  try {
    const input = join(dir, 'track.json'), features = join(dir, 'agency.json');
    writeFileSync(input, JSON.stringify(points));
    writeFileSync(features, JSON.stringify(exportData));
    return spawnSync(process.execPath, [
      'scripts/audit-agency-export.mjs', '--track', input, '--agency', features,
    ], { encoding: 'utf8' });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('agency CLI prints only a JSON summary with both object ID spellings', () => {
  const { status, stderr, stdout } = run(agency);
  assert.equal(status, 0, stderr);
  assert.equal(stderr, '');
  assert.doesNotMatch(stdout, /geometry|paths|not-for-output|lat|lng|-111\.99/);
  const summary = JSON.parse(stdout);
  assert.equal(summary.spacingMeters, 100);
  assert.deepEqual(summary.perFeature.map((f: { objectid: number }) => f.objectid), [3, 4]);
  assert.equal(summary.trackToAgency.samples, summary.trackToAgency.within100m);
  assert.equal(summary.agencyToTrack.samples, 2 * summary.trackToAgency.samples);
});

test('agency CLI rejects Esri errors, truncation and unknown or conflicting coordinate systems', () => {
  for (const [input, message] of [
    [{ error: { code: 400 } }, /Esri error/],
    [{ ...agency, exceededTransferLimit: true }, /exceededTransferLimit/],
    [{ ...agency, spatialReference: undefined }, /WGS84/],
    [{ ...agency, spatialReference: { wkid: 3857 } }, /WGS84/],
    [{ ...agency, spatialReference: { wkid: 4326, latestWkid: 3857 } }, /WGS84/],
    [{ ...agency, features: [{ attributes: { objectid: 1 }, geometry: { ...geometry, spatialReference: { wkid: 3857 } } }] }, /WGS84/],
  ] as const) {
    const result = run(input);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, message);
  }
});

test('agency CLI rejects missing, conflicting or duplicate IDs and malformed track geometry', () => {
  for (const attributes of [{}, { objectid: '' }, { OBJECTID: 4, objectid: 5 }, { objectid: 3 }, { OBJECTID: '3' }, { FID: '003' }, { FID: 'bad' }]) {
    const result = run({ ...agency, features: [agency.features[0], { attributes, geometry }] });
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /object ID/);
  }
  const invalid = run(agency, [track[0], { lat: 91, lng: 0 }, track[1]]);
  assert.equal(invalid.status, 1);
  assert.equal(invalid.stdout, '');
  assert.match(invalid.stderr, /Invalid track/);
});

test('agency CLI accepts synthetic NPS features with zero-based FIDs', () => {
  const { status, stderr, stdout } = run({
    ...agency,
    features: [{ attributes: { FID: 0 }, geometry }, { attributes: { FID: 1 }, geometry }],
  });
  assert.equal(status, 0, stderr);
  const summary = JSON.parse(stdout);
  assert.deepEqual(summary.perFeature.map((f: { objectid: number }) => f.objectid), [0, 1]);
  assert.equal(summary.trackToAgency.samples, summary.trackToAgency.within100m);
});
