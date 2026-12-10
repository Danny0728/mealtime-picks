// Replaces the old app's offline service worker at the old address: clears
// its caches, removes itself and reloads open windows, so they get the
// redirect page instead of the old app cached forever.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) await caches.delete(key)
    await self.registration.unregister()
    for (const client of await self.clients.matchAll({ type: 'window' })) client.navigate(client.url)
  })())
})
