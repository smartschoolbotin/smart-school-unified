const CACHE_NAME = 'ssu-student-offline-v1';
const OFFLINE_ASSETS = [
  './index.html',
  '../teacher_studio/math_lab.html',
  '../teacher_studio/science_sim.html',
  '../teacher_studio/social_lab.html',
  '../teacher_studio/language_lab.html',
  '../teacher_studio/games_lab.html',
  '../teacher_studio/future_lab.html',
  '../teacher_studio/knowledge_hub.html',
  '../teacher_studio/nipun_tutor.html'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(OFFLINE_ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  if (u.origin !== location.origin) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
