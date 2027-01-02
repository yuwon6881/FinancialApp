import { useCallback, useEffect, useRef, useState } from 'react'
import { useFinancialCatchUpListener } from '../../../lib/financialCatchUpEvents'
import type { CashFlowForecast, ForecastScenario, ForecastScenarioItem } from '../../../types'
import { fetchCashFlowForecast } from '../../../lib/api/forecast'
import { getErrorMessage } from '../../../lib/errors'
import {
  addScenarioItems,
  clearWhatIfs,
  loadScenarioDraft,
  removeScenarioItem,
  replaceScenarioChange,
  restoreRemoved,
  saveScenarioDraft,
  toggleScenarioChange,
} from '../../../lib/forecastScenario'
import { pruneSkippedBills, toggleSkippedBill } from '../../../lib/forecastSkippedBills'
import { financialDate } from '../../../lib/financialDate'

/** Typing in an amount should not fire a request per keystroke. */
const REFRESH_DELAY_MS = 350

type Draft = { scenario: ForecastScenario; debounce: boolean }

/** Once a forecast lands for the scenario still on screen, drop the skips it shows are stale. */
const pruneAfter = (built: ForecastScenario, result: CashFlowForecast) => (draft: Draft): Draft => {
  if (draft.scenario !== built) return draft
  const scenario = pruneSkippedBills(draft.scenario, result)
  return scenario === draft.scenario ? draft : { scenario, debounce: false }
}

export function useForecastView(account: string, currency: string) {
  const [{ scenario, debounce }, setDraft] = useState<Draft>(() => ({
    scenario: loadScenarioDraft(account, currency),
    debounce: false,
  }))
  const [forecast, setForecast] = useState<CashFlowForecast | null>(null)
  const [settled, setSettled] = useState<{ scenario: ForecastScenario; reloadKey: number; error: string | null } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    saveScenarioDraft(account, currency, scenario)
  }, [account, currency, scenario])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      fetchCashFlowForecast(scenario, controller.signal)
        .then(result => {
          if (controller.signal.aborted) return
          setForecast(result)
          setSettled({ scenario, reloadKey, error: null })
          setDraft(pruneAfter(scenario, result))
        })
        .catch((reason: unknown) => {
          if (controller.signal.aborted) return
          setSettled({ scenario, reloadKey, error: getErrorMessage(reason, 'Could not build the forecast') })
        })
    }, debounce ? REFRESH_DELAY_MS : 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [scenario, debounce, reloadKey])

  // Balances, bills, and settings can change on another device while the forecast is open.
  // Recalculate the same scenario quietly: the visible forecast stays until the new one lands,
  // and a failed refresh leaves it in place rather than replacing it with an error.
  const backgroundRefreshRef = useRef<AbortController | null>(null)
  useEffect(() => () => backgroundRefreshRef.current?.abort(), [scenario])
  useFinancialCatchUpListener(() => {
    backgroundRefreshRef.current?.abort()
    const controller = new AbortController()
    backgroundRefreshRef.current = controller
    fetchCashFlowForecast(scenario, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        setForecast(result)
        // A forecast that failed to load earlier is now current; drop its error.
        setSettled(previous => previous?.error && previous.scenario === scenario ? { ...previous, error: null } : previous)
        setDraft(pruneAfter(scenario, result))
      })
      .catch(() => undefined)
  })

  const changeScenario = useCallback((update: (previous: ForecastScenario) => ForecastScenario, debounce = false) => {
    setDraft(draft => {
      const scenario = update(draft.scenario)
      return scenario === draft.scenario ? draft : { scenario, debounce }
    })
  }, [])
  const update = useCallback(<K extends 'cycles' | 'incomePerCycle' | 'everydaySpendingPerCycle'>(key: K, value: ForecastScenario[K]) => {
    changeScenario(previous => previous[key] === value ? previous : { ...previous, [key]: value }, key !== 'cycles')
  }, [changeScenario])
  /** Makes a change that takes something out, and hands back the way to undo it. */
  const remove = useCallback((update: (previous: ForecastScenario) => ForecastScenario) => {
    const after = update(scenario)
    changeScenario(update)
    return () => changeScenario(previous => restoreRemoved(previous, scenario, after))
  }, [changeScenario, scenario])
  const isLoading = settled?.scenario !== scenario || settled.reloadKey !== reloadKey

  return {
    scenario,
    forecast,
    error: isLoading ? null : settled.error,
    isLoading,
    setCycles: (cycles: number) => update('cycles', cycles),
    setIncome: (incomePerCycle: number | null) => update('incomePerCycle', incomePerCycle),
    setEverydaySpending: (everydaySpendingPerCycle: number | null) => update('everydaySpendingPerCycle', everydaySpendingPerCycle),
    addItems: (items: ForecastScenarioItem[]) => changeScenario(previous => addScenarioItems(previous, items)),
    replaceItem: (id: string, lines: ForecastScenarioItem[]) => changeScenario(previous => replaceScenarioChange(previous, id, lines)),
    toggleItem: (id: string) => changeScenario(previous => toggleScenarioChange(previous, id)),
    removeItem: (id: string) => remove(previous => removeScenarioItem(previous, id)),
    toggleBill: (billKey: string) => changeScenario(previous => toggleSkippedBill(previous, billKey, forecast?.today ?? financialDate())),
    clear: () => remove(clearWhatIfs),
    retry: () => {
      setDraft(draft => draft.debounce ? { ...draft, debounce: false } : draft)
      setReloadKey(key => key + 1)
    },
  }
}
