import { useCallback, useEffect, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import type { InvestmentAllocationOverview } from '../types'
import * as api from '../lib/api'
import { reconcileInvestmentViews } from '../lib/investmentSync'
import type { QueuedOp } from '../lib/outbox'

let sharedRefresh: Promise<void> | null = null
let lastCompletedRefreshAt = 0
const RESUME_REFRESH_COOLDOWN_MS = 60_000

const NO_FAILED_OPS: QueuedOp[] = []

const needsPrices = ({ freshness }: InvestmentAllocationOverview) => freshness.isStale || freshness.hasMissingData

// Background refresh is deliberately quiet. The investment page keeps its explicit refresh error UI
// for user-initiated work.
const warnUnavailable = (error: unknown) => console.warn('Background investment refresh was unavailable', error)

export function useInvestmentRefreshCoordinator(enabled: boolean, isOffline: boolean, failedOps = NO_FAILED_OPS) {
  const [allocation, setAllocation] = useState<InvestmentAllocationOverview | null>(() => api.readCachedInvestmentAllocation())
  const mounted = useRef(true)
  const activeRef = useRef(enabled && !isOffline)
  const retryTimerRef = useRef<number | null>(null)
  const cancelRetryRef = useRef<(() => void) | null>(null)
  const planRevisionRef = useRef(0)
  const refreshQueuedRef = useRef(false)

  const stopRetry = () => {
    if (retryTimerRef.current !== null) window.clearTimeout(retryTimerRef.current)
    retryTimerRef.current = null
    cancelRetryRef.current?.()
    cancelRetryRef.current = null
  }

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      stopRetry()
    }
  }, [])

  useEffect(() => {
    activeRef.current = enabled && !isOffline
    if (!activeRef.current) stopRetry()
  }, [enabled, isOffline])

  const isActive = () => mounted.current && activeRef.current

  /** The newest read wins, so an answer that was already on its way cannot put an older plan back. */
  const readPlan = useCallback(async () => {
    const revision = ++planRevisionRef.current
    const overview = await api.fetchInvestmentAllocation()
    if (!isActive()) return null
    if (revision === planRevisionRef.current) setAllocation(overview)
    return overview
  }, [])

  const refreshPrices = useCallback((overview: InvestmentAllocationOverview, force: boolean) => {
    const running = sharedRefresh
    if (running && (!force || refreshQueuedRef.current)) return
    const work = (async () => {
      if (running) {
        // The one under way started before this change, so it may not know a fund just added.
        refreshQueuedRef.current = true
        await running
        refreshQueuedRef.current = false
        const latest = isActive() ? await readPlan() : null
        if (!latest || !needsPrices(latest)) return
      } else if (!needsPrices(overview)) {
        return
      }

      let complete = false
      let marketDataChanged = false
      while (!complete && isActive()) {
        const result = await api.refreshInvestmentMarketDataAutomatically()
        marketDataChanged ||= result.updated > 0 || result.total > 0
        complete = result.complete
        if (!complete && result.retryAfterSeconds) {
          await new Promise<void>(resolve => {
            cancelRetryRef.current = resolve
            retryTimerRef.current = window.setTimeout(stopRetry, result.retryAfterSeconds! * 1000)
          })
        } else if (!complete) {
          break
        }
      }
      if (!marketDataChanged || !isActive()) return
      const updated = await readPlan()
      if (updated) window.dispatchEvent(new CustomEvent('investment-market-data-refreshed', { detail: updated }))
    })().then(() => {
      if (isActive()) lastCompletedRefreshAt = Date.now()
    }).catch(warnUnavailable).finally(() => {
      if (sharedRefresh === work) sharedRefresh = null
    })
    sharedRefresh = work
  }, [readPlan])

  /**
   * Resolves once the plan has been read. New prices follow on their own: they can wait minutes for
   * the provider's limit, and a saved change must not stay queued behind them.
   */
  const loadAndRefresh = useCallback(async (force = false) => {
    if (!isActive()) return
    if (!force && (sharedRefresh || Date.now() - lastCompletedRefreshAt < RESUME_REFRESH_COOLDOWN_MS)) return
    try {
      const overview = await readPlan()
      if (overview) refreshPrices(overview, force)
    } catch (error) {
      warnUnavailable(error)
    }
  }, [readPlan, refreshPrices])

  useEffect(() => {
    if (enabled && !isOffline) void loadAndRefresh(true)
  }, [enabled, isOffline, loadAndRefresh])

  useEffect(() => {
    if (!enabled) return
    const resume = () => void loadAndRefresh()
    const investmentSync = (event: Event) => {
      const detail = (event as CustomEvent<{
        allocation?: InvestmentAllocationOverview
        acknowledge?: (work: Promise<void>) => void
      }>).detail
      if (detail?.allocation) {
        planRevisionRef.current += 1
        if (mounted.current) setAllocation(detail.allocation)
        detail.acknowledge?.(Promise.resolve())
        return
      }
      const work = loadAndRefresh(true)
      detail?.acknowledge?.(work)
    }
    const visible = () => {
      if (document.visibilityState === 'visible') resume()
    }
    window.addEventListener('online', resume)
    window.addEventListener('pageshow', resume)
    window.addEventListener('investment-sync', investmentSync)
    document.addEventListener('visibilitychange', visible)
    let disposed = false
    let removeNative: (() => void) | undefined
    void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) resume()
    }).then(handle => {
      if (disposed) void handle.remove()
      else removeNative = () => { void handle.remove() }
    })
    return () => {
      disposed = true
      window.removeEventListener('online', resume)
      window.removeEventListener('pageshow', resume)
      window.removeEventListener('investment-sync', investmentSync)
      document.removeEventListener('visibilitychange', visible)
      removeNative?.()
    }
  }, [enabled, loadAndRefresh])

  // The server turned an investment change down for good, most often because the plan was changed on
  // another device. Nothing else would read the newer plan, so every further save would compare
  // against the same old copy and fail the same way.
  const seenFailures = useRef<ReadonlySet<string> | null>(null)
  useEffect(() => {
    const failures = failedOps.filter(op => op.entity.startsWith('investment')).map(op => op.id)
    const seen = seenFailures.current
    seenFailures.current = new Set(failures)
    if (!seen || failures.every(id => seen.has(id))) return
    api.forgetInvestmentReads()
    void reconcileInvestmentViews().catch(() => undefined)
  }, [failedOps])

  return allocation
}
