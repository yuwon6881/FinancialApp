import { Capacitor } from '@capacitor/core'
import { clearCachedReads } from './api/client'
import { FINANCIAL_CATCH_UP_EVENT } from './refreshSlices'

// A revision is only "seen" once its data is on screen. Retries stop after the last delay; from
// then on the next return, reconnect, or revision tries again.
const FAILED_CATCH_UP_RETRY_MS = [2_000, 5_000, 15_000, 30_000, 60_000] as const

export function installFinancialCatchUp(
  getActiveLoad: () => Promise<unknown> | null,
  /** Resolves true once the refreshed data is committed; anything else counts as a failure. */
  catchUp: (shouldCommit: () => boolean) => Promise<unknown>,
) {
  let active = true
  let running = false
  let pending = false
  let lastRevision: string | undefined
  let liveConnection: AbortController | undefined
  // True only while the current connection has delivered an authoritative revision. A live
  // revision stream already reports every committed change, so focus needs no extra fetch.
  let receivingRevisions = false
  let failedAttempts = 0
  let retryTimer: number | undefined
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
    window.clearTimeout(retryTimer)
    retryTimer = undefined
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
        if (!canRefresh()) break
        // Views that load outside the shared refresh reload on this event, so their reused GET
        // answers must be gone before it fires.
        clearCachedReads()
        window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT))
        const committed = await catchUp(() => active).then(result => result === true, () => false)
        if (committed) {
          failedAttempts = 0
        } else if (canRefresh() && !pending) {
          scheduleRetry()
        }
      } while (pending && canRefresh())
    } finally {
      running = false
    }
  }

  const scheduleRetry = () => {
    // A failed refresh leaves this device behind the revision it was told about. Focus should
    // try again even while the stream stays live, and a timer covers a device left untouched.
    receivingRevisions = false
    const delay = FAILED_CATCH_UP_RETRY_MS[failedAttempts]
    if (delay === undefined) return
    failedAttempts += 1
    retryTimer = window.setTimeout(() => {
      retryTimer = undefined
      void requestRefresh(true)
    }, delay)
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
        failedAttempts = 0
        void requestRefresh(true)
      }, unavailable, () => {
        if (liveConnection === connection) receivingRevisions = false
      })
    }).catch(unavailable)
  }

  const resume = () => {
    failedAttempts = 0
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
    window.clearTimeout(retryTimer)
    stopLive()
    window.removeEventListener('focus', resume)
    window.removeEventListener('online', resume)
    window.removeEventListener('offline', stopLive)
    window.removeEventListener('pageshow', restore)
    document.removeEventListener('visibilitychange', visibilityChanged)
    void nativeListener?.then(listener => listener?.remove()).catch(() => undefined)
  }
}
