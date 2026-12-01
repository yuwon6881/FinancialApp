import { useEffect, useEffectEvent, useState } from 'react'
import { FINANCIAL_CATCH_UP_EVENT } from './refreshSlices'

/**
 * Runs `listener` whenever the app catches up with changes made elsewhere (another device's
 * write, a return to the app, a reconnect). The shared financial data refreshes on its own; a
 * view that loads data outside it subscribes here so it does not keep showing what it read first.
 */
export function useFinancialCatchUpListener(listener: () => void, enabled = true) {
  const onCatchUp = useEffectEvent(listener)
  useEffect(() => {
    if (!enabled) return
    const handle = () => onCatchUp()
    window.addEventListener(FINANCIAL_CATCH_UP_EVENT, handle)
    return () => window.removeEventListener(FINANCIAL_CATCH_UP_EVENT, handle)
  }, [enabled])
}

/** A counter that advances on every catch-up, for effects that should simply load again. */
export function useFinancialCatchUpTick(enabled = true): number {
  const [tick, setTick] = useState(0)
  useFinancialCatchUpListener(() => setTick(value => value + 1), enabled)
  return tick
}
