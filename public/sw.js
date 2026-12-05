// SysJurídico - Service Worker PWA (Offline Shell Cache)
// v7: purga la caché previa para entregar el sidebar fijo de escritorio, el FAB
// reposicionado y la memoria persistente de Techapyrã IA (lexpy.js/lexpy.html).
const CACHE_NAME = 'sysjuridico-shell-v7';
const OFFLINE_FALLBACK = '/offline.html';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/offline.html',
  '/css/styles.css',
  '/css/tokens.css',
  '/css/layout.css',
  '/css/components.css',
  '/css/lexpy.css',
  '/css/sysjuridico-ui.css',
  '/js/api.js',
  '/js/layoutShell.js',
  '/manifest.json',
  '/img/icon-192.png',
  '/img/icon-512.png',
  '/img/logo.jpg',
  '/img/fondo.jpg',
  '/img/poder_judicial.jpg',
  '/img/logo.ico'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('[SW] Error pre-cacheando assets:', err);
      });
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys
          .filter((key) => key.startsWith('sysjuridico-shell-') && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      );
    }).then(() => self.skipWaiting()).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. NUNCA interceptar llamadas a la API ni peticiones no GET
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) {
    return;
  }

  // HTML and JavaScript must be revalidated against the deployed version first.
  const isScript = url.origin === self.location.origin && /^\/js\/.*\.js$/.test(url.pathname);
  if (event.request.mode === 'navigate' || isScript) {
    event.respondWith(
      fetch(event.request, { cache: 'no-cache' })
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME);
          const cached = await cache.match(event.request);
          if (cached) return cached;

          if (event.request.mode === 'navigate') {
            const offline = await cache.match(OFFLINE_FALLBACK);
            if (offline) return offline;
            const shell = await cache.match('/index.html');
            if (shell) return shell;
          }

          return Response.error();
        })
    );
    return;
  }

  // 3. Para assets estáticos: Stale While Revalidate
  event.respondWith(
    caches.match(event.request).then((cachedResponse) => {
      const fetchPromise = fetch(event.request).then((networkResponse) => {
        if (networkResponse && networkResponse.status === 200) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      }).catch(() => null);

      return cachedResponse || fetchPromise;
    })
  );
});

// Mensaje desde la interfaz para activar de inmediato una nueva versión del shell.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
