// Keeps the whole app (never your files) on the device, so it opens at once, even offline.
// Each release has its own copy: a new one is fetched in full, then takes over together.
const VERSION = '{{VERSION}}', FILES = [/*FILES*/];
self.addEventListener('install', (e) => e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate' && /\.html$/.test(url.pathname) && !url.pathname.endsWith('/index.html')) return; // prices, terms and privacy are ordinary pages
  e.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const kept = await cache.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    if (kept) return kept;
    const r = await fetch(e.request);
    if (r.ok && /\/(vendor|lang)\//.test(url.pathname)) cache.put(e.request, r.clone()); // the video tools, once they are needed
    return r;
  })());
});
