// Existing v1 registrations check this URL for updates. V2 never registers it.
self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter(name => /^rocketmoto-(static-)?v\d+$/.test(name))
      .map(name => caches.delete(name)));
    await self.registration.unregister();
  })());
});
