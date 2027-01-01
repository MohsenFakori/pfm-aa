const VERSION = '2.0.0';
const CACHE = `pfm-shell-${VERSION}`;
const CORE = [
  '/', '/index.html', '/manifest.json', '/offline.html',
  '/fonts/vazirmatn.css', '/fonts/Vazirmatn-Regular.woff2', '/fonts/Vazirmatn-Bold.woff2',
  '/icons/favicon-32.png', '/icons/apple-touch-icon-180.png',
  '/icons/icon-192.png', '/icons/icon-512.png',
  '/icons/icon-maskable-192.png', '/icons/icon-maskable-512.png',
  '/icons/shortcut-transaction-96.png', '/icons/shortcut-expense-96.png'
];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.all(CORE.map(async url => {
      try {
        const response = await fetch(url, { cache:'reload' });
        if (response.ok && !response.redirected) await cache.put(url, response);
      } catch (_) {}
    }));
    // Cache the exact Vite-generated entry chunks referenced by the deployed HTML.
    try {
      const response = await fetch('/index.html', { cache:'reload' });
      if (response.ok) {
        const html = await response.clone().text();
        await cache.put('/index.html', response);
        const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(match => match[1]);
        await Promise.all(assets.map(async url => {
          try {
            const asset = await fetch(url, { cache:'reload' });
            if (asset.ok) await cache.put(url, asset);
          } catch (_) {}
        }));
      }
    } catch (_) {}
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith('pfm-') && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Authenticated API responses and all server data must never enter Cache Storage.
  if (url.pathname.startsWith('/server/')) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        if (response.ok && !response.redirected) {
          const cache = await caches.open(CACHE);
          cache.put('/index.html', response.clone());
        }
        return response;
      } catch (_) {
        return (await caches.match('/index.html')) ||
          (await caches.match('/')) ||
          (await caches.match('/offline.html')) ||
          new Response('اتصال برقرار نیست', { status:503, headers:{'Content-Type':'text/plain; charset=utf-8'} });
      }
    })());
    return;
  }

  const destination = request.destination;
  if (!['script','style','font','image','manifest'].includes(destination)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(request);
    if (cached) {
      fetch(request).then(response => {
        if (response.ok && !response.redirected) cache.put(request, response.clone());
      }).catch(() => {});
      return cached;
    }
    try {
      const response = await fetch(request);
      if (response.ok && !response.redirected) cache.put(request, response.clone());
      return response;
    } catch (_) {
      return Response.error();
    }
  })());
});
