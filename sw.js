/* =============================================================
   service worker — مكتبة الأنمي
   يخزّن هيكل الموقع (HTML/CSS/JS والأيقونات) ليفتح بسرعة وبدون نت،
   أما catalogue.json فيُجلب من الشبكة أولًا حتى لا تبقى النسخة قديمة.
   ============================================================= */

const CACHE = 'anime-shell-v2';
const SHELL = [
  './',
  './index.html',
  './app.js',
  './join.js',
  './styles.css',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(cache => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;   // درايف وجوجل فونتس برّه الكاش

  // ملفات مشغّل الضم (ffmpeg): الكاش أولًا، فهي كبيرة وثابتة ما بتتغيرش
  if (/\/ffmpeg\//.test(url.pathname)) {
    event.respondWith(
      caches.match(req).then(hit => hit || fetch(req).then(res => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put(req, copy));
        }
        return res;
      }))
    );
    return;
  }

  // الكتالوج: الشبكة أولًا، والكاش احتياطي عند انقطاع النت
  if (/\/catalogue\.json$/.test(url.pathname)) {
    event.respondWith(
      fetch(req)
        .then(res => {
          const copy = res.clone();
          caches.open(CACHE).then(cache => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // بقية الملفات: الشبكة أولًا حتى تصل التحديثات فورًا، والكاش احتياطي بدون نت
  event.respondWith(
    fetch(req).then(res => {
      if (res && res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then(cache => cache.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then(hit => {
      if (hit) return hit;
      if (req.mode === 'navigate') return caches.match('./index.html');
    }))
  );
});
