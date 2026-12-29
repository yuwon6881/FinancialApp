// The emergency-fund IOU: one amount owed and one fixed payment per cycle.
//
// Each withdrawal adds a share (its amount over its term, rounded up to the cent) to the payment
// from the cycle after it left. A missed payment is not carried: it only leaves more owed. The
// estimate assumes exactly the payment goes back each cycle. Each withdrawal gets its own share of
// it, so two open at once each finish on their own term, and a share drops off once its withdrawal
// is paid off. Reaching the target clears whatever is still owed, so the plan never asks for more
// than the room left under it: the payment that fills the fund is the last one. Mirrors
// `Services/Stability/StabilityIouPlanner.cs` and is pinned by `parity/stability-iou.cases.json`.
// Amounts are worked in integer cents so the two sides agree to the cent.

import type { StabilityIouStatus } from '@/types'
import { MAX_STABILITY_REPAYMENT_CYCLES, DEFAULT_STABILITY_REPAYMENT_CYCLES } from './stabilityRecoveryConstants'

export type { StabilityIouStatus }

export interface StabilityIouEntry {
  id: string
  originCycleKey: string
  originalAmount: number
  /** What it still owed when the cycle opened; its original amount when it left during the cycle. */
  remainingAtStart: number
  remaining: number
  repaymentCycles?: number | null
}

export interface StabilityIouEntryPlan {
  id: string
  originCycleKey: string
  originalAmount: number
  remaining: number
  repaymentCycles: number
  share: number
  /** The cycle it is paid off in at this pace, or cleared in because the fund is full. */
  clearCycleKey?: string
}

export interface StabilityIouCycle {
  cycleKey: string
  payment: number
  owedAfter: number
}

export interface StabilityIouPlan {
  owed: number
  paymentThisCycle: number
  putBackThisCycle: number
  dueThisCycle: number
  isDeferred: boolean
  status: StabilityIouStatus
  paymentNextCycle: number
  estimatedCyclesLeft: number
  estimatedClearCycleKey: string | null
  entries: StabilityIouEntryPlan[]
  schedule: StabilityIouCycle[]
}

const toCents = (value: number) => Math.round((Number.isFinite(value) ? value : 0) * 100)
const fromCents = (cents: number) => cents / 100

export function stabilityIouTerm(repaymentCycles: number | null | undefined) {
  const term = repaymentCycles ?? DEFAULT_STABILITY_REPAYMENT_CYCLES
  return Math.min(MAX_STABILITY_REPAYMENT_CYCLES, Math.max(1, Math.trunc(term)))
}

/** The withdrawal over its term, rounded up to the cent. */
export function stabilityIouShare(originalAmount: number, repaymentCycles: number | null | undefined) {
  return fromCents(Math.ceil(Math.max(0, toCents(originalAmount)) / stabilityIouTerm(repaymentCycles)))
}

export function nextCycleKey(cycleKey: string) {
  const [year, month] = cycleKey.split('-').map(Number)
  return month === 12
    ? `${String(year + 1).padStart(4, '0')}-01`
    : `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`
}

/** Each withdrawal gets what it asked for, and anything beyond that goes to the oldest. */
function pay(remaining: number[], asked: number[], amount: number) {
  let left = amount
  for (const most of [asked, [...remaining]]) {
    for (let index = 0; index < remaining.length; index += 1) {
      const applied = Math.min(left, remaining[index], most[index])
      remaining[index] -= applied
      left -= applied
    }
  }
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

/** What still fits under the target, or null when the fund has no target. */
export function roomToStabilityTarget(target: number, balance: number): number | null {
  return target > 0 ? Math.max(0, toCents(target) - toCents(balance)) / 100 : null
}

export function computeStabilityIouPlan(input: {
  currentCycleKey: string
  putBackThisCycle: number
  entries: StabilityIouEntry[]
  /** What still fits under the target; null or left out when the fund has no target. */
  roomToTarget?: number | null
}): StabilityIouPlan {
  const shares = input.entries.map(entry => toCents(stabilityIouShare(entry.originalAmount, entry.repaymentCycles)))
  const entries: StabilityIouEntryPlan[] = input.entries.map((entry, index) => ({
    id: entry.id,
    originCycleKey: entry.originCycleKey,
    originalAmount: fromCents(toCents(entry.originalAmount)),
    remaining: fromCents(Math.max(0, toCents(entry.remaining))),
    repaymentCycles: stabilityIouTerm(entry.repaymentCycles),
    share: fromCents(shares[index]),
  }))

  const remaining = input.entries.map(entry => Math.max(0, toCents(entry.remaining)))
  const owed = sum(remaining)
  const putBack = Math.max(0, toCents(input.putBackThisCycle))
  const atStart = input.entries.map(entry => Math.max(0, toCents(entry.remainingAtStart)))
  const askedThisCycle = input.entries.map((entry, index) =>
    entry.originCycleKey < input.currentCycleKey ? Math.min(atStart[index], shares[index]) : 0)
  const rawPayment = sum(askedThisCycle)

  if (owed <= 0) {
    return {
      owed: 0,
      paymentThisCycle: 0,
      putBackThisCycle: fromCents(putBack),
      dueThisCycle: 0,
      isDeferred: false,
      status: 'clear',
      paymentNextCycle: 0,
      estimatedCyclesLeft: 0,
      estimatedClearCycleKey: null,
      entries,
      schedule: [],
    }
  }

  // A fund at its target owes nothing, so room only ever limits the plan while there is some.
  const room = toCents(input.roomToTarget ?? 0)
  let payable = room > 0 ? Math.min(owed, room) : owed
  const payment = Math.min(rawPayment, putBack + payable)
  const due = Math.max(0, payment - putBack)
  const isDeferred = rawPayment <= 0
  const status: StabilityIouStatus = isDeferred ? 'deferred' : due <= 0 ? 'covered' : 'due'

  const schedule: StabilityIouCycle[] = []
  const schedulePayment = (cycleKey: string, amount: number, asked: number[]) => {
    pay(remaining, asked, amount)
    payable -= amount
    // The payment that fills the fund clears whatever is left.
    if (payable <= 0) remaining.fill(0)
    entries.forEach((entry, index) => {
      if (entry.remaining > 0 && remaining[index] <= 0) entry.clearCycleKey ??= cycleKey
    })
    schedule.push({ cycleKey, payment: fromCents(amount), owedAfter: fromCents(sum(remaining)) })
  }
  if (due > 0) {
    // What is left of each share once this cycle's put-backs have gone against it.
    schedulePayment(input.currentCycleKey, due, askedThisCycle.map((asked, index) =>
      Math.max(0, asked - Math.max(0, atStart[index] - remaining[index]))))
  }
  let cycleKey = nextCycleKey(input.currentCycleKey)
  const maxCycles = MAX_STABILITY_REPAYMENT_CYCLES * Math.max(1, entries.length) + 2
  while (sum(remaining) > 0 && schedule.length < maxCycles) {
    const asked = remaining.map((left, index) => Math.min(left, shares[index]))
    schedulePayment(cycleKey, Math.min(sum(asked), payable), asked)
    cycleKey = nextCycleKey(cycleKey)
  }

  return {
    owed: fromCents(owed),
    paymentThisCycle: fromCents(payment),
    putBackThisCycle: fromCents(putBack),
    dueThisCycle: fromCents(due),
    isDeferred,
    status,
    paymentNextCycle: schedule.find(cycle => cycle.cycleKey !== input.currentCycleKey)?.payment ?? 0,
    estimatedCyclesLeft: schedule.length,
    estimatedClearCycleKey: schedule.length > 0 ? schedule[schedule.length - 1].cycleKey : null,
    entries,
    schedule,
  }
}
