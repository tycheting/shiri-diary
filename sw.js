// 離線快取。改了任何檔案後要把版本號加一，手機才會更新。
const VERSION = 'shiri-31';
const FILES = ['./', 'index.html', 'style.css', 'font.css', 'hand.css', 'prefs.js', 'app.js', 'store.js', 'cutout/worker.js', 'manifest.webmanifest', 'icons/180.png', 'icons/192.png', 'icons/512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('shiri-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // 字型檔不會變，另外存一份，更新 app 時不必重新下載
  const keep = e.request.url.includes('/fonts/') ? 'diary-fonts-1' : /\/cutout\/.*\.(wasm|onnx|mjs)$/.test(e.request.url) ? 'diary-cutout-1' : null; // 去背工具用到才下載
  if (keep) {
    e.respondWith(caches.open(keep).then(async c => {
      const hit = await c.match(e.request);
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) await c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  e.respondWith(caches.open(VERSION).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
