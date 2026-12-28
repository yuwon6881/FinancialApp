import { useEffect, useEffectEvent, useState } from 'react'
import { FINANCIAL_CATCH_UP_EVENT, type RefreshSlice } from './refreshSlices'

/**
 * Runs `listener` whenever the app catches up with changes made elsewhere (another device's
 * write, a return to the app, a reconnect). The shared financial data refreshes on its own; a
 * view that loads data outside it subscribes here so it does not keep showing what it read first.
 * Name a `slice` when nothing outside it can change what the view shows.
 */
export function useFinancialCatchUpListener(listener: () => void, enabled = true, slice?: RefreshSlice) {
  const onCatchUp = useEffectEvent(listener)
  useEffect(() => {
    if (!enabled) return
    const handle = (event: Event) => {
      const moved = (event as CustomEvent<RefreshSlice[] | null | undefined>).detail
      if (!slice || !moved || moved.includes(slice)) onCatchUp()
    }
    window.addEventListener(FINANCIAL_CATCH_UP_EVENT, handle)
    return () => window.removeEventListener(FINANCIAL_CATCH_UP_EVENT, handle)
  }, [enabled, slice])
}

/** A counter that advances on every catch-up, for effects that should simply load again. */
export function useFinancialCatchUpTick(enabled = true, slice?: RefreshSlice): number {
  const [tick, setTick] = useState(0)
  useFinancialCatchUpListener(() => setTick(value => value + 1), enabled, slice)
  return tick
}
