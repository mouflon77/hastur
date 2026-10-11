self.addEventListener('push', (event) => {
  let payload = { title: 'hastur', body: '', href: '/pulse' }
  try {
    if (event.data) payload = { ...payload, ...event.data.json() }
  } catch {
    /* keep the fallback copy */
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || 'hastur', {
      body: payload.body || '',
      icon: '/favicon.svg',
      data: { url: payload.href || '/pulse' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(event.notification.data?.url || '/pulse', self.location.origin).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((windows) => {
      for (const windowClient of windows) {
        if (windowClient.url === url && 'focus' in windowClient) return windowClient.focus()
      }
      return self.clients.openWindow(url)
    }),
  )
})
