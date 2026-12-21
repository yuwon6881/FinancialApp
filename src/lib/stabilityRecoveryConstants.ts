// Shared emergency-fund repayment constants and the cycle a withdrawal belongs to. Mirrors
// `FinancialConstants.DefaultStabilityRepaymentCycles` / `MaxStabilityRepaymentCycles` on the server.

import { getCycleYearAndMonthForDate } from './cycle'

/** The put-back term of a withdrawal with none of its own: the form default and older withdrawals. */
export const DEFAULT_STABILITY_REPAYMENT_CYCLES = 3
export const MAX_STABILITY_REPAYMENT_CYCLES = 24

/** The cycle a `yyyy-MM-dd` date belongs to, as a `yyyy-MM` key. */
export function cycleKeyForDate(date: string, cycleDay: number) {
  const [year, month, day] = date.split('-').map(Number)
  if (![year, month, day].every(Number.isFinite)) return undefined
  const { year: cycleYear, monthIndex } = getCycleYearAndMonthForDate(
    new Date(year, month - 1, day),
    cycleDay,
  )
  return `${cycleYear}-${String(monthIndex).padStart(2, '0')}`
}
