/* Atelier — service worker : l'app s'ouvre même hors ligne */
const CACHE = 'atelier-v2.48.0';
const SHELL = ['./', 'index.html', 'css/app.css?v=2.48.0', 'js/core.js?v=2.48.0', 'js/render.js?v=2.48.0', 'js/ui.js?v=2.48.0', 'js/pixabay.js?v=2.48.0', 'js/editor.js?v=2.48.0', 'js/app.js?v=2.48.0', 'js/video.js?v=2.48.0', 'js/video-export.js?v=2.48.0', 'vendor/supabase.js?v=2.48.0', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())) });
self.addEventListener('activate', e => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())) });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (u.origin === location.origin) {
    // réseau d'abord (pour recevoir les mises à jour), cache si hors ligne
    e.respondWith(fetch(e.request).then(r => { const c = r.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); return r }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
  } else if (/fonts\.(googleapis|gstatic)\.com/.test(u.host)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(res => { const c = res.clone(); caches.open(CACHE).then(cc => cc.put(e.request, c)); return res })));
  }
});
