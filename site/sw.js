// Lets the app open from your home screen and work offline with the last data it saw.
const CACHE = 'bf-v52';
const SHELL = ['./', 'index.html', 'style.css', 'lean.js', 'app.js', 'manifest.json', 'icon.svg'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
// Always try the network first (fresh odds), fall back to the saved copy.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request.url.split('?')[0], copy)); return r; })
    .catch(() => caches.match(e.request.url.split('?')[0])));
});
