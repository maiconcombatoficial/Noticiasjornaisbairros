/* Service worker só do mapa. Rede primeiro; cópia local quando estiver sem internet. A API e os mapas externos não passam por aqui. */
const VERSAO = 'mapa-v1';
const CASCA = ['./', 'mapa.css', 'mapa.js', 'logica.js', 'manifest.webmanifest', 'lib/leaflet.js', 'lib/leaflet.css', 'lib/leaflet.markercluster.js',
  'lib/MarkerCluster.css', 'lib/exifr.js', '../icons/icone.svg', '../api/bairros.json'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSAO).then((c) => c.addAll(CASCA.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys()
  .then((ks) => Promise.all(ks.filter((k) => k.startsWith('mapa-') && k !== VERSAO).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.includes('/api/mapa/')) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copia = r.clone(); e.waitUntil(caches.open(VERSAO).then((c) => c.put(e.request, copia))); }
    return r;
  }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || Response.error())));
});
