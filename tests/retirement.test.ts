import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('v2 worker cleans up targeted legacy caches without unregistering or clearing unrelated caches', async () => {
  const handlers = {};
  const actions = [];
  const stored = new Map();
  const offlineResponse = new Response(readFileSync(new URL('../public/offline.html', import.meta.url)), {
    headers: { 'Content-Type': 'text/html' },
  });

  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self: {
      location: { origin: 'https://rocketmoto.us' },
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => actions.push('skipWaiting'),
      clients: { claim: async () => actions.push('claim') },
      registration: { unregister: async () => actions.push('unregister') },
    },
    caches: {
      open: async (name) => ({
        put: async (url, res) => {
          actions.push(`put:${name}:${url}`);
          stored.set(url, res);
        },
        match: async (url) => stored.get(url),
      }),
      keys: async () => [
        'rocketmoto-v2',
        'rocketmoto-static-v3',
        'rocketmoto-offline-v0',
        'rocketmoto-offline-v1',
        'rocketmoto-offline-v2',
        'other',
        'rocketmoto-v2-extra',
      ],
      delete: async (name) => actions.push(`delete:${name}`),
    },
    fetch: async () => offlineResponse,
    URL,
    Response,
  });

  assert.equal(typeof handlers.fetch, 'function');
  for (const name of ['install', 'activate']) {
    let pending;
    handlers[name]({ waitUntil: (promise) => { pending = promise; } });
    await pending;
  }

  assert.deepEqual(actions, [
    'put:rocketmoto-offline-v2:/offline.html',
    'skipWaiting',
    'delete:rocketmoto-v2',
    'delete:rocketmoto-static-v3',
    'delete:rocketmoto-offline-v0',
    'delete:rocketmoto-offline-v1',
    'claim',
  ]);
  assert.equal(actions.includes('unregister'), false);
});
