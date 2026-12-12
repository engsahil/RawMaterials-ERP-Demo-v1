const RELEASE = "1.1.0-e3638a4510df";
const SHELL_FILES = ["assets/backup.worker-qZ6xgtZb.js","assets/index-D0B4vnXc.css","assets/index-DVxZW7-m.js","assets/inter-latin-wght-normal-C2S99t-D.woff2","favicon.svg","icon-192.png","icon-512.png","icon-maskable.png","index.html","manifest.webmanifest"];
/* RELEASE and SHELL_FILES are prepended by the production build. No business data is cached here. */
const SCOPE = self.registration.scope;
const PREFIX = 'servixa-shell-' + new URL(SCOPE).pathname + '-';
const CACHE = PREFIX + RELEASE;
const assets = new Set(SHELL_FILES.map((file) => new URL(file, SCOPE).href));
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...assets])));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
// A waiting update never interrupts a form on its own.
self.addEventListener('message', (event) => {
  if (event.data === 'ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin)
    return;
  const navigation = event.request.mode === 'navigate';
  if (!navigation && !assets.has(event.request.url)) return;
  const key = navigation ? new URL('index.html', SCOPE).href : event.request;
  event.respondWith(
    caches
      .open(CACHE)
      .then((cache) => cache.match(key))
      .then((cached) => cached || fetch(event.request)),
  );
});
