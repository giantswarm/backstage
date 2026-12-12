/*
 * The portal's service worker: what makes it installable as an app, and what
 * an installed portal shows without a network.
 *
 * Deliberately small. Page loads go to the network as before; only a load
 * that fails (offline, the server unreachable) is answered from the cache,
 * with offline.html. Nothing else is intercepted: no API response, no
 * bundle, no sign-in hop is cached, because those carry one person's data
 * and their own cache headers. Served from the app's root with
 * `max-age=0`, and a browser checks a worker script past its HTTP cache
 * anyway, so a new version is picked up on the next load.
 *
 * Registered by packages/app/src/pwa/registerServiceWorker.ts.
 */

const CACHE = 'portal-shell-v1';
const OFFLINE_URL = 'offline.html';
const PRECACHE = [OFFLINE_URL];

self.addEventListener('install', event => {
  event.waitUntil(
    caches
      .open(CACHE)
      // `reload`: past the HTTP cache, so an old offline page is not kept.
      .then(cache =>
        cache.addAll(
          PRECACHE.map(url => new Request(url, { cache: 'reload' })),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter(name => name !== CACHE).map(name => caches.delete(name)),
      );
      // The page load and the worker's start-up in parallel, so the worker
      // costs a page load nothing.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') {
    return;
  }
  event.respondWith(
    (async () => {
      try {
        const preloaded = await event.preloadResponse;
        return preloaded || (await fetch(event.request));
      } catch (error) {
        const offline = await caches.match(OFFLINE_URL, { cacheName: CACHE });
        if (offline) {
          return offline;
        }
        throw error;
      }
    })(),
  );
});
