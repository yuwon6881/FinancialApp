// Plain-language pieces of the Stability fund section, kept out of React so they can be tested.

import { resolveRedirectWeights } from './incomeSplit'
import { getMonthLabel } from './monthCycleLabel'

/** "Growth", "Growth and Rewards": where Stability's share goes once the fund is full. */
export function overflowRedirectLabel(redirect: string | null | undefined) {
  const buckets = resolveRedirectWeights(redirect ?? '').map(entry => entry.bucket)
  if (buckets.length <= 1) return buckets[0] ?? 'Growth'
  return `${buckets.slice(0, -1).join(', ')} and ${buckets[buckets.length - 1]}`
}

/** Whole percent, rounded down so 100 is only ever shown once nothing is left. */
export function percentReached(value: number, goal: number) {
  if (!(goal > 0)) return 0
  return Math.floor(Math.min(1, Math.max(0, value / goal)) * 100 + 1e-9)
}

/** Share of this cycle's payment already put back, 0–100, or null when nothing is asked for. */
export function cyclePaymentPercent(paymentThisCycle: number, putBackThisCycle: number) {
  return paymentThisCycle > 0 ? percentReached(putBackThisCycle, paymentThisCycle) : null
}

/** Share of a withdrawal already put back, 0–100. */
export function withdrawalPercent(originalAmount: number, remainingAmount: number) {
  return percentReached(originalAmount - remainingAmount, originalAmount)
}

/** "Jun 2027" for a `yyyy-MM` cycle key, falling back to the key itself. */
export function cycleMonthLabel(cycleKey: string | null | undefined, offset = 0) {
  if (!cycleKey) return undefined
  return getMonthLabel(cycleKey, offset) ?? cycleKey
}

/** "about 6 cycles" / "1 cycle". */
export function cyclesLabel(count: number) {
  return count === 1 ? '1 cycle' : `about ${count} cycles`
}
