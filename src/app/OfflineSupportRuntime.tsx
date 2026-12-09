import { useEffect } from 'react'
import { Capacitor } from '@capacitor/core'

const UPDATE_CHECK_MIN_INTERVAL_MS = 5 * 60 * 1000

function reloadPage() {
  window.location.reload()
}

/** Register offline support for the web app; native Capacitor builds use bundled assets directly. */
export function OfflineSupportRuntime({ onReload = reloadPage }: { onReload?: () => void } = {}) {
  const isNative = Capacitor.isNativePlatform()

  useEffect(() => {
    if (isNative || !import.meta.env.PROD || !('serviceWorker' in navigator)) return
    let cancelled = false
    let awaitingActivation = false
    let reloaded = false
    let activeRegistration: ServiceWorkerRegistration | undefined
    let lastUpdateCheckAt = Date.now()

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type !== 'PWA_SW_ACTIVATED' || !awaitingActivation || reloaded) return
      reloaded = true
      onReload()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !activeRegistration) return
      const now = Date.now()
      if (now - lastUpdateCheckAt < UPDATE_CHECK_MIN_INTERVAL_MS) return
      lastUpdateCheckAt = now
      void activeRegistration.update().catch(() => undefined)
    }

    navigator.serviceWorker.addEventListener?.('message', handleSwMessage)
    document.addEventListener('visibilitychange', handleVisibilityChange)

    void import('virtual:pwa-register')
      .then(({ registerSW }) => {
        if (cancelled) return
        registerSW({
          immediate: true,
          onRegisteredSW(_swUrl, registration) {
            if (cancelled || !registration) return
            activeRegistration = registration
            // A waiting worker stays parked across normal reloads unless asked to activate.
            // Promoting it on fresh startup/reload avoids stranding long-lived tabs on stale API contracts
            // without interrupting active in-progress work or showing an update prompt.
            if (registration.waiting && navigator.serviceWorker.controller) {
              awaitingActivation = true
              registration.waiting.postMessage({ type: 'SKIP_WAITING' })
            }
          },
          onRegisterError(error) {
            console.warn('Could not register the app service worker.', error)
          },
        })
      })
      .catch(error => console.warn('Could not load app service-worker support.', error))

    return () => {
      cancelled = true
      navigator.serviceWorker.removeEventListener?.('message', handleSwMessage)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [isNative, onReload])

  return null
}
