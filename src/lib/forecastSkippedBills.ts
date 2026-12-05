// Bills the Forecast scenario leaves out. A skip is keyed by bill and due date and kept in the
// on-device draft, so without pruning it would outlive the bill it named: hiding that bill again
// once it fell overdue, and piling up until the server refused the scenario.

import type { CashFlowForecast, ForecastScenario } from '../types'

/** The most skipped bills the forecast endpoint accepts. */
export const FORECAST_MAX_SKIPPED_BILLS = 200

/** The due date inside a bill key (`id:yyyy-MM-dd`, or `id:yyyy-MM-dd~final` for a loan's final balance). */
function dueDateOf(billKey: string): string | null {
  return /:(\d{4}-\d{2}-\d{2})(?:~[a-z]+)?$/.exec(billKey)?.[1] ?? null
}

const isDate = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)

/** Skips the user toggled, with the day each was made so a later overdue bill can come back. */
export function toggleSkippedBill(scenario: ForecastScenario, billKey: string, today: string): ForecastScenario {
  if (scenario.skippedBills.includes(billKey)) {
    const skippedOn = Object.fromEntries(Object.entries(scenario.skippedOn).filter(([key]) => key !== billKey))
    return { ...scenario, skippedBills: scenario.skippedBills.filter(key => key !== billKey), skippedOn }
  }
  if (scenario.skippedBills.length >= FORECAST_MAX_SKIPPED_BILLS) return scenario
  return {
    ...scenario,
    skippedBills: [...scenario.skippedBills, billKey],
    skippedOn: { ...scenario.skippedOn, [billKey]: today },
  }
}

/**
 * Drops skips the forecast can no longer honour, given the forecast just built for this scenario.
 * A skip inside the horizon that the server did not report names a bill that is gone (paid,
 * deleted or rescheduled). A bill skipped while it was still upcoming comes back once it is
 * overdue, because it is now owed rather than planned; one skipped when already overdue stays.
 * Skips past the horizon are kept, so shortening the forecast loses nothing. Returns the same
 * scenario when nothing changes, so it never triggers a recalculation by itself.
 */
export function pruneSkippedBills(scenario: ForecastScenario, forecast: CashFlowForecast): ForecastScenario {
  if (scenario.skippedBills.length === 0) return scenario
  const reported = new Set(forecast.skippedBills.map(bill => bill.sourceId))
  const horizonEnd = forecast.forecast.cycles.at(-1)?.end
  const kept = scenario.skippedBills.filter(key => {
    const due = dueDateOf(key)
    if (due !== null && horizonEnd !== undefined && due > horizonEnd) return true
    if (!reported.has(key)) return false
    const skippedOn = scenario.skippedOn[key]
    const becameOverdue = due !== null && due < forecast.today && !(skippedOn !== undefined && due < skippedOn)
    return !becameOverdue
  })
  if (kept.length === scenario.skippedBills.length) return scenario
  const skippedOn = Object.fromEntries(kept.flatMap(key => key in scenario.skippedOn ? [[key, scenario.skippedOn[key]]] : []))
  return { ...scenario, skippedBills: kept, skippedOn }
}

/** Reads stored skips defensively, within the server's limit. */
export function parseSkippedBills(keys: unknown, dates: unknown): Pick<ForecastScenario, 'skippedBills' | 'skippedOn'> {
  const skippedBills = Array.isArray(keys)
    ? [...new Set(keys.filter((key): key is string => typeof key === 'string'))].slice(0, FORECAST_MAX_SKIPPED_BILLS)
    : []
  const stored = dates && typeof dates === 'object' ? dates as Record<string, unknown> : {}
  const skippedOn = Object.fromEntries(skippedBills.flatMap(key => isDate(stored[key]) ? [[key, stored[key]]] : []))
  return { skippedBills, skippedOn }
}
