import { MAX_STABILITY_REPAYMENT_CYCLES } from './stabilityRecoveryConstants'
import { getMonthCycleLabel, getMonthLabel } from './monthCycleLabel'

/** One tap for the usual lengths; the stepper beside them reaches every other one. */
export const STABILITY_REPAYMENT_PRESETS = [1, 3, 6, 12, MAX_STABILITY_REPAYMENT_CYCLES] as const

export const repaymentTermLabel = (cycles: number) => cycles === 1 ? '1 cycle' : `${cycles} cycles`

export const clampRepaymentCycles = (cycles: number) => Math.min(MAX_STABILITY_REPAYMENT_CYCLES, Math.max(1, Math.round(cycles)))

export interface RepaymentPlan {
  /** What each cycle asks for, rounded up to the cent, or null without a readable amount. */
  share: number | null
  /** True when the cents do not divide evenly, so the last payment is a little smaller. */
  isApproximate: boolean
  /** "Sep 2026" for the first and last payment; missing when the date cannot be read. */
  first?: string
  last?: string
  /** "Sep 2026 cycle" when it all goes back at once. */
  onlyCycle?: string
}

/** What putting a withdrawal back asks for. Payments open the cycle after the money left. */
export function planStabilityRepayment(amount: number, cycles: number, originCycle: string | undefined): RepaymentPlan {
  const cents = Math.round(Math.abs(amount) * 100)
  return {
    share: cents > 0 ? Math.ceil(cents / cycles) / 100 : null,
    isApproximate: cycles > 1 && cents % cycles !== 0,
    first: originCycle ? getMonthLabel(originCycle, 1) : undefined,
    last: originCycle ? getMonthLabel(originCycle, cycles) : undefined,
    onlyCycle: originCycle && cycles === 1 ? getMonthCycleLabel(originCycle, 1) : undefined,
  }
}
