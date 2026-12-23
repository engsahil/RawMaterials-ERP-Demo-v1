/*
 * Retired offline shell. Earlier releases registered a service worker at ./sw.js that served the whole
 * application from Cache Storage with no network. This replacement keeps that URL alive so every
 * existing installation upgrades to it: it activates immediately, deletes the old application-shell
 * caches, unregisters itself and reloads open windows so they load the current, online-gated build.
 * It has no fetch handler, so it can never answer a request from a cache. Do not delete this file.
 * Business data lives in IndexedDB and is never touched here.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith('servixa-shell-')) await caches.delete(key);
      await self.registration.unregister();
      for (const client of await self.clients.matchAll({ type: 'window' })) {
        try {
          await client.navigate(client.url);
        } catch {
          /* window closed or not controllable */
        }
      }
    })(),
  );
});
