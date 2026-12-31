/* オフラインでも開けるようにする。公開するファイルを変えたら VERSION を上げる。
 * Cache Storage は同じドメインの他アプリと共有なので、'fusen-v' で始まる自分のキャッシュしか触らない。 */
const PREFIX = 'fusen-v', VERSION = '1.5.0', CACHE = PREFIX + VERSION;
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'checklist.js', 'windows.js', 'arrange.js', 'colors.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png'];

self.addEventListener('install', e => e.waitUntil(
  caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })))).then(() => self.skipWaiting())));

self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith(PREFIX) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

/* ネットワーク優先（更新がすぐ反映される）。つながらない時だけキャッシュを使う */
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || !req.url.startsWith(self.registration.scope)) return;
  const url = req.url.split(/[?#]/)[0];
  e.respondWith((async () => {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(url, copy))); }
      return res;
    } catch {
      const c = await caches.open(CACHE);
      return await c.match(url) || (req.mode === 'navigate' && await c.match('index.html')) || Response.error();
    }
  })());
});
