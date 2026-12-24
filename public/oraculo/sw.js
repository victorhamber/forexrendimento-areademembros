self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(clients.claim());
});

self.addEventListener('fetch', event => {
  if(event.request.mode!=='navigate'||!event.request.url.startsWith(self.registration.scope))return
  event.respondWith(fetch(event.request).catch(()=>new Response(
    '<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Oráculo</title><body style="background:#07101d;color:white;font:18px system-ui;padding:32px"><h1>Oráculo</h1><p>Sem conexão. Verifique sua internet.</p><a style="color:#67dcff" href="/oraculo/">Tentar novamente</a></body></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8'}})))
})

self.addEventListener('push', event => {
  if (!event.data) return
  const message = event.data.json()
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    silent: false,
    icon: '/oraculo/icon-192.png',
    tag: 'oraculo-' + message.id,
    data: { oracle: true }
  }))
})
self.addEventListener('notificationclick', event => {
  if (!event.notification.data?.oracle) return
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/oraculo/'))
})