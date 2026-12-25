// Compare a local build or its deployed public files with this checkout.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import assert from 'node:assert/strict';

const { values: { origin, dir } } = parseArgs({
  options: { origin: { type: 'string' }, dir: { type: 'string', default: 'dist' } },
});
async function artifact(name, mime) {
  if (!origin) return readFileSync(join(dir, name));
  const url = new URL('/' + name, origin);
  assert.ok(url.protocol === 'https:' || url.hostname === '127.0.0.1', 'Use HTTPS outside local preview');
  const response = await fetch(url, {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, 200, name + ' unavailable');
  assert.match(response.headers.get('content-type') || '', mime);
  return Buffer.from(await response.arrayBuffer());
}

const [worker, page] = await Promise.all([
  artifact('sw.js', /^(application|text)\/javascript(;|$)/i),
  artifact('offline.html', /^text\/html(;|$)/i),
]);
const expectedPage = readFileSync('public/offline.html');
const digest = createHash('sha256').update(expectedPage).digest('hex');
const expectedWorker = readFileSync('public/sw.js', 'utf8').replace('__ROCKETMOTO_OFFLINE_SHA256__', digest);
assert.ok(expectedWorker.includes(digest), 'Missing offline revision');
assert.ok(page.equals(expectedPage), 'Offline page differs from this checkout');
assert.ok(worker.equals(Buffer.from(expectedWorker)), 'Worker differs from this checkout or pins the wrong revision');
console.log('Offline page and service worker match this checkout.');
