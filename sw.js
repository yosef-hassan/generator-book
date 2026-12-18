// دفتر المولد — يخلّي التطبيق يشتغل بدون إنترنت.
const VERSION = 'gb-v5';
const FILES = ['./', 'index.html', 'style.css', 'sync.js', 'app.js', 'ocr.js', 'manifest.webmanifest', 'meter-icon-180.png', 'meter-icon-192.png', 'meter-icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION && k !== 'gb-ocr').map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    // ملفات التطبيق: من الشبكة أولاً (لتحديثات جديدة) وإذا ما في إنترنت من النسخة المحفوظة
    e.respondWith(fetch(req).then(r => { const copy = r.clone(); caches.open(VERSION).then(c => c.put(req, copy)); return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('index.html'))));
  } else if (/jsdelivr|tessdata|projectnaptha/.test(url.host)) {
    // قارئ الأرقام: يُحفظ بعد أول تحميل
    e.respondWith(caches.match(req).then(r => r || fetch(req).then(res => { if (res.ok) { const copy = res.clone(); caches.open('gb-ocr').then(c => c.put(req, copy)); } return res; })));
  }
});
