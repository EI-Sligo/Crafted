/* Crafted TradeNet service worker.
   Strategy:
   - Navigations: network-first, fall back to cached app shell, then offline.html
   - /api/* and cross-origin (Supabase/Stripe/etc.): network-only, never cached
   - Same-origin static assets: cache-first with runtime caching
   Bump CACHE_VERSION when the caching behaviour changes. */
const CACHE_VERSION = 'crafted-v1';
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const RUNTIME_CACHE = `${CACHE_VERSION}-runtime`;
const scope = self.registration.scope;
const PRECACHE = [
  scope,
  `${scope}offline.html`,
  `${scope}manifest.webmanifest`,
  `${scope}icons/icon-192.png`,
  `${scope}icons/icon-512.png`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((cache) => cache.addAll(PRECACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(CACHE_VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);

  // API and third-party traffic (Supabase, Stripe, geocoding): never cache.
  if (url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL_CACHE).then((cache) => cache.put(scope, copy));
          return response;
        })
        .catch(async () => (await caches.match(scope)) || caches.match(`${scope}offline.html`))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
