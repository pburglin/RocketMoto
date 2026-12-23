import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

test('Profile contains the exact OSRM privacy notice text', () => {
  const profilePath = path.resolve(process.cwd(), 'src/pages/Profile.tsx');
  const source = fs.readFileSync(profilePath, 'utf8');
  assert.ok(
    source.includes('Privacy notice: sends ordered route waypoints to the public OSRM server (router.project-osrm.org).'),
    'Profile.tsx must include the exact OSRM privacy notice text',
  );
});
