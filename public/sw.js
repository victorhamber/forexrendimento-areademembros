self.addEventListener('install', (e) => {
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(clients.claim());
});

self.addEventListener('fetch', (e) => {
  // A minimal fetch handler is required by Chrome to trigger the "Add to Home Screen" prompt.
});

self.addEventListener('push', event => {
  if (!event.data) return
  const message = event.data.json()
  event.waitUntil(self.registration.showNotification(message.title, {
    body: message.body,
    icon: '/icons/app-icon-192.png',
    tag: 'oraculo-' + message.id,
    data: { oracle: true }
  }))
})
self.addEventListener('notificationclick', event => {
  if (!event.notification.data?.oracle) return
  event.notification.close()
  event.waitUntil(self.clients.openWindow('/#member-tab:validation'))
})