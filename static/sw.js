// Minimal Service Worker to allow installation
self.addEventListener('install', (e) => {
    console.log('[Service Worker] Install');
    self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
    // Just pass requests through to the server
    e.respondWith(fetch(e.request));
});