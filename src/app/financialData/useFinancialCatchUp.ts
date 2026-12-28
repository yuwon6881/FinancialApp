import { useEffect, useEffectEvent } from 'react'
import type { RefreshSlice } from '../../lib/refreshSlices'
import { slicesWithoutFreshness } from '../../lib/financialFreshness'

interface FinancialCatchUpOptions {
  token: string | null
  isLocked: boolean
  getActiveLoad: () => Promise<unknown> | null
  selectedMonth: string
  selectedYear: number
  loadAll: (
    month: string | undefined,
    year: number | undefined,
    isBackground: boolean,
    rethrowOnError: boolean,
    shouldCommit: () => boolean,
    refreshSlices: readonly RefreshSlice[],
  ) => Promise<true | undefined>
}

export function useFinancialCatchUp({
  token, isLocked, getActiveLoad, selectedMonth, selectedYear, loadAll,
}: FinancialCatchUpOptions) {
  const catchUp = useEffectEvent((shouldCommit: () => boolean) => {
    // The targeted endpoint reads the selected cycle without persisting the viewing device's selection.
    // Another device can change any slice, so the ones this device can compare come back when they
    // moved and the rest always do. Investments and documents ride the same refresh so their open
    // views update through their existing sync events.
    return loadAll(selectedMonth || undefined, selectedYear || undefined, true, false, shouldCommit, slicesWithoutFreshness())
  })

  useEffect(() => {
    if (!token || isLocked) return

    let active = true
    let dispose: (() => void) | undefined
    void import('../../lib/financialCatchUpRuntime').then(({ installFinancialCatchUp }) => {
      if (active) dispose = installFinancialCatchUp(getActiveLoad, shouldCommit => catchUp(shouldCommit))
    }).catch(() => undefined)
    return () => {
      active = false
      dispose?.()
    }
  }, [token, isLocked, getActiveLoad])
}
