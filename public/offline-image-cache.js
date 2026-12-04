const CACHE_NAME = 'workpalace-offline-images-v1'

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const cacheNames = await caches.keys()
    await Promise.all(
      cacheNames
        .filter((name) => name.startsWith('workpalace-offline-images-') && name !== CACHE_NAME)
        .map((name) => caches.delete(name)),
    )
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  const hasImageExtension = /\.(avif|gif|jpe?g|png|svg|webp|bmp|ico)$/i.test(url.pathname)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return
  if (request.destination !== 'image' && !hasImageExtension) return

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME)
    try {
      const response = await fetch(request)
      const contentType = response.headers.get('content-type')?.toLowerCase() || ''
      const isImage = response.type === 'opaque'
        || (response.ok && contentType.startsWith('image/'))

      if (isImage) {
        try {
          await cache.put(request, response.clone())
        } catch (error) {
          console.warn('No se pudo guardar una imagen para uso sin conexión:', error)
        }
        return response
      }

      return await cache.match(request) || response
    } catch (error) {
      const cachedResponse = await cache.match(request)
      if (cachedResponse) return cachedResponse
      throw error
    }
  })())
})
