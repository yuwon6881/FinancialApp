import { useEffect } from 'react'
import { Capacitor } from '@capacitor/core'
import { trackPageEdits, whenPageIdle } from '../lib/pageIdle'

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
    let reloadRequested = false
    let cancelActivation: () => void = () => undefined
    let activeRegistration: ServiceWorkerRegistration | undefined
    let lastUpdateCheckAt = Date.now()

    // Activation can land long after it was asked for, and another tab can ask for it, so the
    // reload picks its own moment. It outlives this effect: a page the new worker has taken over
    // still has to be replaced after a sign-out.
    const requestReload = () => {
      if (reloadRequested) return
      reloadRequested = true
      whenPageIdle(onReload)
    }

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'PWA_SW_ACTIVATED' && awaitingActivation) requestReload()
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible' || !activeRegistration) return
      const now = Date.now()
      if (now - lastUpdateCheckAt < UPDATE_CHECK_MIN_INTERVAL_MS) return
      lastUpdateCheckAt = now
      void activeRegistration.update().catch(() => undefined)
    }

    trackPageEdits()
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
            // without interrupting active in-progress work or showing an update prompt. This also runs
            // after a sign-in, when the page is already in use, so it waits for an idle moment.
            const { waiting } = registration
            if (waiting && navigator.serviceWorker.controller) {
              cancelActivation = whenPageIdle(() => {
                awaitingActivation = true
                waiting.postMessage({ type: 'SKIP_WAITING' })
              })
            }
          },
          // Without this the plugin reloads every open tab itself the moment the worker takes over.
          onNeedReload: requestReload,
          onRegisterError(error) {
            console.warn('Could not register the app service worker.', error)
          },
        })
      })
      .catch(error => console.warn('Could not load app service-worker support.', error))

    return () => {
      cancelled = true
      cancelActivation()
      navigator.serviceWorker.removeEventListener?.('message', handleSwMessage)
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [isNative, onReload])

  return null
}
