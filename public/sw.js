// Caché de la app: la carcasa y los recursos estáticos quedan disponibles sin conexión.
const CACHE = 'entrecanchas-v1';
const ROUTES = ['/', '/inicio/', '/reservar/', '/canjes/', '/club/', '/historial/', '/perfil/', '/totem/', '/entrecanchas/'];
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ROUTES)).catch(() => {})); });
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  // Red primero para páginas (siempre la última versión), caché como respaldo offline.
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return r; }).catch(() => caches.match(req).then((m) => m || caches.match('/inicio/'))));
    return;
  }
  // Recursos con hash: caché primero.
  e.respondWith(caches.match(req).then((m) => m || fetch(req).then((r) => { const c = r.clone(); caches.open(CACHE).then((x) => x.put(req, c)); return r; })));
});
