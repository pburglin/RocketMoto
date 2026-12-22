import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

test('legacy worker retires without intercepting requests or clearing unrelated caches', async () => {
  const handlers = {};
  const actions = [];
  runInNewContext(readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8'), {
    self: {
      addEventListener: (name, handler) => { handlers[name] = handler; },
      skipWaiting: async () => actions.push('install'),
      registration: { unregister: async () => actions.push('unregister') },
    },
    caches: {
      keys: async () => ['rocketmoto-v2', 'rocketmoto-static-v3', 'other', 'rocketmoto-v2-extra'],
      delete: async name => actions.push(name),
    },
  });
  assert.equal(handlers.fetch, undefined);
  for (const name of ['install', 'activate']) {
    let pending;
    handlers[name]({ waitUntil: promise => { pending = promise; } });
    await pending;
  }
  assert.deepEqual(actions, ['install', 'rocketmoto-v2', 'rocketmoto-static-v3', 'unregister']);
});
