import { Capacitor } from '@capacitor/core'
import { FINANCIAL_CATCH_UP_EVENT } from './refreshSlices'

export function installFinancialCatchUp(
  getActiveLoad: () => Promise<void> | null,
  catchUp: (shouldCommit: () => boolean) => Promise<void>,
) {
  let active = true
  let running = false
  let pending = false
  let lastRevision: string | undefined
  let liveConnection: AbortController | undefined
  // True only while the current connection has delivered an authoritative revision. A live
  // revision stream already reports every committed change, so focus needs no extra fetch.
  let receivingRevisions = false
  const native = Capacitor.isNativePlatform()
  const realtimeUrl = native ? undefined : import.meta.env.VITE_NEON_REALTIME_URL
  const canRefresh = () => active && navigator.onLine && document.visibilityState === 'visible'

  const requestRefresh = async (revisionChanged = false) => {
    if (!canRefresh()) return
    if (running) {
      pending ||= revisionChanged
      return
    }

    running = true
    try {
      do {
        pending = false
        // A signal may be newer than an active request. Let that request finish instead of
        // aborting it, then fetch the current period.
        let load = getActiveLoad()
        while (load && canRefresh()) {
          await load.catch(() => undefined)
          load = getActiveLoad()
        }
        if (canRefresh()) {
          window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT))
          await catchUp(() => active)
        }
      } while (pending && canRefresh())
    } finally {
      running = false
    }
  }

  const stopLive = () => {
    receivingRevisions = false
    liveConnection?.abort()
    liveConnection = undefined
  }

  const connect = () => {
    if (!realtimeUrl || liveConnection || !canRefresh()) return
    const connection = new AbortController()
    liveConnection = connection
    const unavailable = () => {
      if (liveConnection === connection) stopLive()
    }
    void import('./subscribeToFinancialRevision').then(({ subscribeToFinancialRevision }) => {
      if (connection.signal.aborted) return
      return subscribeToFinancialRevision(realtimeUrl, connection.signal, revision => {
        if (connection.signal.aborted) return
        receivingRevisions = true
        if (revision === lastRevision) return
        lastRevision = revision
        void requestRefresh(true)
      }, unavailable, () => {
        if (liveConnection === connection) receivingRevisions = false
      })
    }).catch(unavailable)
  }

  const resume = () => {
    if (!receivingRevisions) void requestRefresh()
    connect()
  }
  const visibilityChanged = () => {
    if (canRefresh()) resume()
    else stopLive()
  }
  const restore = (event: PageTransitionEvent) => {
    if (event.persisted) resume()
  }

  window.addEventListener('focus', resume)
  window.addEventListener('online', resume)
  window.addEventListener('offline', stopLive)
  window.addEventListener('pageshow', restore)
  document.addEventListener('visibilitychange', visibilityChanged)
  connect()

  const nativeListener = native
    ? import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => {
      if (isActive) resume()
    })).catch(() => undefined)
    : undefined

  return () => {
    active = false
    stopLive()
    window.removeEventListener('focus', resume)
    window.removeEventListener('online', resume)
    window.removeEventListener('offline', stopLive)
    window.removeEventListener('pageshow', restore)
    document.removeEventListener('visibilitychange', visibilityChanged)
    void nativeListener?.then(listener => listener?.remove()).catch(() => undefined)
  }
}
