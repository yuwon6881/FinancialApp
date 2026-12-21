// The emergency-fund IOU: one amount owed and one fixed payment per cycle.
//
// Each withdrawal adds a share (its amount over its term, rounded up to the cent) to the payment
// from the cycle after it left. A missed payment is not carried: it only leaves more owed. The
// estimate assumes exactly the payment goes back each cycle, oldest withdrawal first, with a share
// dropping off once its withdrawal is paid off. Mirrors `Services/Stability/StabilityIouPlanner.cs`
// and is pinned by `parity/stability-iou.cases.json`. Amounts are worked in integer cents so the
// two sides agree to the cent.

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

function pay(remaining: number[], amount: number) {
  let left = amount
  for (let index = 0; index < remaining.length && left > 0; index += 1) {
    const applied = Math.min(remaining[index], left)
    remaining[index] -= applied
    left -= applied
  }
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0)

export function computeStabilityIouPlan(input: {
  currentCycleKey: string
  putBackThisCycle: number
  entries: StabilityIouEntry[]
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
  const rawPayment = sum(input.entries.map((entry, index) =>
    entry.originCycleKey < input.currentCycleKey
      ? Math.min(Math.max(0, toCents(entry.remainingAtStart)), shares[index])
      : 0))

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

  const payment = Math.min(rawPayment, putBack + owed)
  const due = Math.max(0, payment - putBack)
  const isDeferred = rawPayment <= 0
  const status: StabilityIouStatus = isDeferred ? 'deferred' : due <= 0 ? 'covered' : 'due'

  const schedule: StabilityIouCycle[] = []
  if (due > 0) {
    pay(remaining, due)
    schedule.push({ cycleKey: input.currentCycleKey, payment: fromCents(due), owedAfter: fromCents(sum(remaining)) })
  }
  let cycleKey = nextCycleKey(input.currentCycleKey)
  const maxCycles = MAX_STABILITY_REPAYMENT_CYCLES * Math.max(1, entries.length) + 2
  while (sum(remaining) > 0 && schedule.length < maxCycles) {
    const cyclePayment = sum(remaining.map((left, index) => Math.min(left, shares[index])))
    pay(remaining, cyclePayment)
    schedule.push({ cycleKey, payment: fromCents(cyclePayment), owedAfter: fromCents(sum(remaining)) })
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
