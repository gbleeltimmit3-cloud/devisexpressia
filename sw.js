// Service worker DevisExpress IA : l'application s'ouvre et fonctionne sans réseau après une première visite en ligne.
// - pages et fichiers du site : réseau d'abord, copie en cache si hors ligne
// - bibliothèques externes (Tailwind, Chart.js, pdfmake, polices) : copiées au premier chargement, puis servies depuis le cache
// - /api/ : jamais mis en cache (l'application garde ses données en local et les synchronise au retour du réseau)
const VERSION = 'dx-v21';
const SHELL = ['./', 'vente.html', 'SaaS18h37.html', 'paiement.html', 'cgv.html', 'confidentialite.html', 'mentions-legales.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'assistant.js', 'sounds.js', 'einvoice.js', 'compte.html', 'supabase-config.js', 'supabase-auth.js', 'einvoice-ui.js', 'cookies.js', 'logo.png', 'apple-touch-icon.png', 'icon-maskable-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => Promise.allSettled(SHELL.map(u => c.add(new Request(u, { cache: 'reload' }))))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
const cacheable = r => r && (r.ok || r.type === 'opaque');
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) {
    if (url.pathname.startsWith('/api/') || url.pathname.endsWith('/sw.js')) return;
    e.respondWith(fetch(req).then(res => {
      if (cacheable(res)) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
      return res;
    }).catch(() => caches.match(req).then(hit => hit || (req.mode === 'navigate' ? caches.match('SaaS18h37.html') : Response.error()))));
    return;
  }
  // Seules les bibliothèques connues sont mises en cache ; tout le reste (Supabase, API...) passe directement par le réseau, jamais de données de compte en cache
  if (!/^(cdn\.tailwindcss\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)$/.test(url.hostname)) return;
  // bibliothèques externes : cache d'abord
  e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
    if (cacheable(res)) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(req, copy)); }
    return res;
  })));
});

// Clic sur une notification de rappel : ramène l'application au premier plan (ou l'ouvre).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) { if ('focus' in c) return c.focus(); }
    return self.clients.openWindow('SaaS18h37.html');
  }));
});

// Notification push (rappel de chantier envoyé par le serveur) : s'affiche même application fermée.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'Rappel de chantier';
  e.waitUntil(self.registration.showNotification(title, { body: d.body || '', tag: d.tag || undefined, icon: 'icon-192.png', badge: 'icon-192.png', data: { url: 'SaaS18h37.html' } }));
});
