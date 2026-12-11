self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()))
self.addEventListener('push', (event) => {
  let data
  try { data = event.data?.json() } catch { data = null }
  const title = typeof data?.title === 'string' ? data.title.slice(0, 120) : 'ACPC Movement Control'
  const body = typeof data?.body === 'string' ? data.body.slice(0, 500) : 'You have an update. Open ACPC to check your notifications.'
  event.waitUntil((async () => {
    // Every push displays a notification, as required by userVisibleOnly subscriptions.
    await self.registration.showNotification(title, { body, icon: '/assets/notification-icon.svg', tag: typeof data?.id === 'string' ? `acpc-${data.id}` : 'acpc-update', data: { url: '/#notifications' } })
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of clients) client.postMessage({ type: 'acpc-notification', id: data?.id })
  })())
})
self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  event.waitUntil((async () => {
    const target = new URL('/#notifications', self.location.origin).href
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of clients) {
      if (new URL(client.url).origin !== self.location.origin) continue
      client.postMessage({ type: 'acpc-open-notifications' }); await client.focus(); return
    }
    await self.clients.openWindow(target)
  })())
})
