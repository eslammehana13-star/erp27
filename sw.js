/* Service worker — شبكة أولًا (network-first).
   القاعدة: أي تحديث بننشره بيوصل على طول من غير ما المتصفح يفضل ماسك نسخة قديمة.
   الكاش موجود للاحتياط بس: لو النت قطع، الصفحات اللي اتفتحت قبل كده تفتح من الكاش.
   ملاحظة: مفيش أي بيانات من localStorage بتتخزن هنا — الكاش للصفحات والملفات بس. */

const VERSION = 'erp27-v1';
const CACHE = 'erp27-' + VERSION;

const CORE = [
  './',
  './index.html',
  './theme.css?v=r3',
  './theme.js?v=r3',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map((url) => (
      cache.add(new Request(url, { cache: 'reload' })).catch(() => {})
    )));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((k) => k.indexOf('erp27-') === 0 && k !== CACHE)
      .map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const FONT_HOSTS = ['fonts.gstatic.com', 'fonts.googleapis.com'];

function isFont(url) {
  return FONT_HOSTS.indexOf(url.hostname) !== -1;
}

/* شبكة أولًا: بنجيب من الشبكة دايمًا، وبنحدّث الكاش بالنسخة اللي رجعت.
   لو الشبكة وقعت، بنرجع للكاش. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request, { cache: 'no-cache' });
    if (response && response.ok && response.type === 'basic') {
      cache.put(request, response.clone()).catch(() => {});
    }
    return response;
  } catch (err) {
    const cached = await cache.match(request);
    if (cached) return cached;
    if (request.mode === 'navigate') {
      const shell = (await cache.match('./index.html')) || (await cache.match('./'));
      if (shell) return shell;
    }
    throw err;
  }
}

/* كاش أولًا للأيقونات والخطوط — دي ملفات مش بتتغير. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    cache.put(request, response.clone()).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  if (!sameOrigin && !isFont(url)) return;

  const dest = request.destination;
  // كاش أولًا للأصول الثابتة بس (صور وخطوط). أي حاجة تانية — صفحة، سكريبت، ستايل،
  // مانيفست، أو fetch() من الكود — بتاخد شبكة أولًا، عشان محدش يعلق على نسخة قديمة.
  const staticAsset = (dest === 'image' || dest === 'font');

  event.respondWith(staticAsset ? cacheFirst(request) : networkFirst(request));
});
