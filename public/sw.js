// Lightweight network-first Service Worker for Soleful Soaks! PWA
// Ensures installability without serving stale Google Sheets API data.

self.addEventListener('install', (event) => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // Always let external requests (e.g. Google Apps Script) go directly to network
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req).catch(() => caches.match(req).then((cached) => cached || Response.error())),
  );
});
