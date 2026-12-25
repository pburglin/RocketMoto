import test from 'node:test';
import assert from 'node:assert/strict';
import { checkOfflineReadiness } from '../src/lib/offlineReadiness.ts';

function worker(postMessage: (message: unknown, ports: MessagePort[]) => void) {
  return { controller: { postMessage } as unknown as ServiceWorker };
}

test('offline status uses the transferred port and reserves repair for explicit retries', async () => {
  const requests: unknown[] = [];
  const workers = worker((message, [port]) => {
    requests.push(message);
    port.postMessage({ type: 'OFFLINE_STATUS', ready: requests.length === 2 });
    port.close();
  });
  const signal = new AbortController().signal;
  assert.equal(await checkOfflineReadiness(workers, signal), 'missing');
  assert.equal(await checkOfflineReadiness(workers, signal, true), 'ready');
  assert.deepEqual(requests, [{ type: 'GET_OFFLINE_STATUS' }, { type: 'GET_OFFLINE_STATUS', repair: true }]);
});

test('unsupported, uncontrolled and unresponsive browsers cannot report ready', async () => {
  const signal = new AbortController().signal;
  assert.equal(await checkOfflineReadiness(undefined, signal), 'unsupported');
  assert.equal(await checkOfflineReadiness({ controller: null }, signal), 'uncontrolled');
  assert.equal(await checkOfflineReadiness(worker(() => {}), signal, false, 5), 'timeout');
  assert.equal(await checkOfflineReadiness(worker(() => { throw Error('blocked'); }), signal), 'unknown');
});

test('malformed status responses cannot report ready', async () => {
  for (const data of [null, { type: 'OTHER', ready: true }, { type: 'OFFLINE_STATUS', ready: 'false' }]) {
    const workers = worker((_, [port]) => port.postMessage(data));
    assert.equal(await checkOfflineReadiness(workers, new AbortController().signal), 'unknown');
  }
});

test('aborting an outstanding check discards a queued ready response and prevents another request', async () => {
  let calls = 0;
  const workers = worker((_, [port]) => {
    calls++;
    port.postMessage({ type: 'OFFLINE_STATUS', ready: true });
  });
  const request = new AbortController();
  const pending = checkOfflineReadiness(workers, request.signal);
  request.abort();
  assert.equal(await pending, 'unknown');
  assert.equal(await checkOfflineReadiness(workers, request.signal), 'unknown');
  assert.equal(calls, 1);
});
