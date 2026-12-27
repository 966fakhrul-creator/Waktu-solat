const CACHE = 'waktu-solat-v2';
const FILES = ['./', 'index.html', 'style.css', 'data.js', 'app.js', 'selangor2027.json', 'manifest.json',
  'amiri-quran.woff2', 'amiri.woff2', 'figtree.woff2', 'figtree-ext.woff2', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('waktu-solat-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // waktu solat sentiasa dari internet, app simpan sendiri
  // Ada internet: versi terkini. Tiada internet: salinan yang disimpan.
  const page = e.request.mode === 'navigate', key = page ? new URL('./', self.registration.scope).href : e.request;
  e.respondWith(fetch(e.request, page ? { cache: 'no-cache' } : {}).then(r => {
    if (r.ok) { const y = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(key, y))); }
    return r;
  }).catch(async () => (await (await caches.open(CACHE)).match(key, { ignoreSearch: true })) || Response.error()));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => l[0] ? l[0].focus() : self.clients.openWindow('./')));
});
