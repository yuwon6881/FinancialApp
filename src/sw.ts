/// <reference lib="webworker" />

import { initializeApp } from 'firebase/app'
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw'
import { cleanupOutdatedCaches, PrecacheController, PrecacheRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { StaleWhileRevalidate } from 'workbox-strategies'
import { ExpirationPlugin } from 'workbox-expiration'
import { buildBackgroundNotification, buildPushNotificationUrl } from './lib/push/backgroundNotification'
import { getFirebaseConfig } from './lib/push/firebaseConfig'
import { openFromNotification, showUnclaimedPush } from './lib/push/foregroundHandoff'
import { isPushNotificationData } from './lib/push/notificationTag'
import { cacheWillUpdate, fetchDidSucceed } from './swCachePolicy'

declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: Array<unknown> }

cleanupOutdatedCaches()

const precache = new PrecacheController()
precache.addToCacheList(self.__WB_MANIFEST as Parameters<PrecacheController['addToCacheList']>[0])
registerRoute(new PrecacheRoute(precache))

/** The files of the release this worker replaced, for pages still open on it. */
const REPLACED_FILES = 'replaced-release-files'

const isAsset = (url: string) => new URL(url).pathname.startsWith('/assets/')

// Taking over removes the previous release from the install, and the server no longer has it either.
// A page still open on it would then fail at the next screen it opens, or when it syncs.
async function keepReplacedFiles() {
  await caches.delete(REPLACED_FILES)
  const kept = await caches.open(REPLACED_FILES)
  const installed = await caches.open(precache.strategy.cacheName)
  const current = new Set(precache.getCachedURLs())
  await Promise.all((await installed.keys()).map(async request => {
    if (!isAsset(request.url) || current.has(request.url)) return
    const file = await installed.match(request)
    if (file) await kept.put(request, file)
  }))
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    await precache.install(event)
    // Workers before this one could strand an app: after a release it asked for a file the server
    // had already dropped, crashed, and never told the next worker to take over. That app cannot ask
    // for this one either, so it takes over by itself, once. Later ones wait for the app's word.
    if (self.registration.active && !await caches.has(REPLACED_FILES)) void self.skipWaiting()
  })())
})

// Navigation preload is disabled: since this is an SPA that always serves index.html
// directly from the Workbox precache, it never consumes the preloaded network response.
// Enabling it causes Chrome to fire a useless network request and then complain when
// the SW responds from cache without waiting for the preload to settle.
// Disable it during activation as well so a worker installed from an older build
// cannot leave an enabled preload request behind after this worker takes over.
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    // A full disk must not keep the new version from starting.
    await keepReplacedFiles().catch(() => undefined)
    await precache.activate(event)
    if (self.registration.navigationPreload) {
      await self.registration.navigationPreload.disable()
    }
    // Evict asset entries whose body is the SPA shell. Workers shipped before the
    // cacheWillUpdate guard below could store a rewritten `text/html` response under a chunk
    // URL, and that entry outlives the fix by up to its 30-day expiry — so the worker that
    // carries the fix has to clear what the broken one wrote, or the console error survives
    // the deploy that repaired it. Purging the whole cache would also work; this keeps the
    // still-valid chunks and costs one pass at activation.
    const assetCache = await caches.open('app-assets')
    for (const request of await assetCache.keys()) {
      const cached = await assetCache.match(request)
      if (cached?.headers.get('content-type')?.includes('text/html')) {
        await assetCache.delete(request)
      }
    }
    // Activation takes over every open tab, not only the one that asked for it. Each tab decides
    // when to reload onto this build, so none is replaced while someone is using it.
    const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    for (const client of clients) {
      client.postMessage({ type: 'PWA_SW_ACTIVATED' })
    }
  })())
})

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(self.skipWaiting())
  }
})

// API content can also be opened as a navigation by a PDF/image iframe. Keep it
// on the network so the SPA fallback cannot turn an authenticated document response
// into index.html rendered inside the preview sheet.
registerRoute(new NavigationRoute(precache.createHandlerBoundToURL('index.html'), {
  denylist: [/^\/api(?:\/|$)/],
}))

// The install precache includes emitted JS/CSS so every route works offline immediately.
// This route is the fallback for assets the install leaves out, or from another deployment.
// Content-hashed filenames make stale-while-revalidate safe.
const fetchedAssets = new StaleWhileRevalidate({
  cacheName: 'app-assets',
  plugins: [
    // A chunk request that the host cannot satisfy must never be stored, and the host answers
    // it with the SPA shell rather than a 404 unless its rewrite excludes the asset directory
    // (vercel.json does). A 200 carrying `text/html` is what Workbox would otherwise cache
    // under the `.js` URL, turning one deploy-race miss into a permanently poisoned entry:
    // every later load re-served HTML for a module and failed strict MIME checking with
    // "Expected a JavaScript-or-Wasm module script", with no network request left to recover.
    // Returning null here declines the write and lets the failure stay transient.
    { cacheWillUpdate, fetchDidSucceed },
    // Bounded so superseded hashed chunks cannot accumulate indefinitely on a device.
    new ExpirationPlugin({ maxEntries: 80, maxAgeSeconds: 30 * 24 * 60 * 60, purgeOnQuotaError: true }),
  ],
})
registerRoute(
  ({ request, url, sameOrigin }) =>
    sameOrigin
    && !url.pathname.startsWith('/api')
    && (request.destination === 'script' || request.destination === 'style' || request.destination === 'font'),
  async options =>
    await caches.match(options.request, { cacheName: REPLACED_FILES, ignoreVary: true }) ?? fetchedAssets.handle(options),
)

// API GETs are deliberately NOT cached here.
//
// The app already has two layers that own network freshness: lib/cache.ts holds the offline
// snapshots the UI renders from, and lib/api/client.ts revalidates with If-None-Match against
// the server's ETags. A third cache in the service worker would compete with both — it could
// serve a body the client believes it has already revalidated, or cache a response whose ETag
// the client is holding, and offline reads would have two disagreeing sources of truth. One
// cache that is correct beats two that race.
//
// It would also be unsafe in specific ways: these are per-user financial payloads in a shared
// Cache Storage bucket that survives logout, and auth responses carry Set-Cookie.

const firebaseConfig = getFirebaseConfig()
if (firebaseConfig) {
  const messaging = getMessaging(initializeApp(firebaseConfig))
  onBackgroundMessage(messaging, async payload => {
    const built = buildBackgroundNotification(payload)
    if (!built) return
    await self.registration.showNotification(built.title, built.options)
  })
  self.addEventListener('push', event => {
    event.waitUntil((async () => {
      let message: Parameters<typeof showUnclaimedPush>[0]
      try { message = event.data?.json() } catch { return }
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      await showUnclaimedPush(message, windows, (title, options) => self.registration.showNotification(title, options))
    })())
  })
}

self.addEventListener('notificationclick', event => {
  event.notification.close()
  const data = event.notification.data
  if (!isPushNotificationData(data)) return

  const targetUrl = new URL(buildPushNotificationUrl(data), self.location.origin).href
  event.waitUntil((async () => {
    // Most recently used first.
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    await openFromNotification(targetUrl, windows, url => self.clients.openWindow(url))
  })())
})
