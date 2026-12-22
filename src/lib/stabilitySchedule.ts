// The payments ahead on the Stability fund IOU, from the same planner the server mirrors, and when
// each withdrawal is paid off along the way.

import type { StabilityRecovery } from '@/types'
import { computeStabilityIouPlan, type StabilityIouCycle } from './stabilityIou'

const cents = (value: number) => Math.round(value * 100)

export interface StabilitySchedule {
  /** One row per payment, this cycle's first while something is still due. */
  cycles: StabilityIouCycle[]
  /** The cycle each withdrawal is cleared in, by transaction id. */
  clearsIn: Map<string, string>
}

export function buildStabilitySchedule(recovery: StabilityRecovery): StabilitySchedule {
  const cycles = computeStabilityIouPlan({
    currentCycleKey: recovery.cycleKey,
    putBackThisCycle: recovery.putBackThisCycle,
    entries: recovery.withdrawals.map(withdrawal => ({
      id: withdrawal.transactionId,
      originCycleKey: withdrawal.originCycleKey,
      originalAmount: withdrawal.originalAmount,
      remainingAtStart: withdrawal.remainingAtStart,
      remaining: withdrawal.remainingAmount,
      repaymentCycles: withdrawal.repaymentCycles,
    })),
  }).schedule

  // Payments clear the oldest withdrawal first, so one is done once the running total covers it
  // and everything before it.
  const clearsIn = new Map<string, string>()
  let owedUpToHere = 0
  let paid = 0
  let index = 0
  for (const withdrawal of recovery.withdrawals) {
    const remaining = cents(withdrawal.remainingAmount)
    if (remaining <= 0) continue
    owedUpToHere += remaining
    while (paid < owedUpToHere && index < cycles.length) {
      paid += cents(cycles[index].payment)
      index += 1
    }
    if (paid >= owedUpToHere && index > 0) clearsIn.set(withdrawal.transactionId, cycles[index - 1].cycleKey)
  }
  return { cycles, clearsIn }
}

/**
 * What going back into the fund would fill it before the IOU is paid off, or null when the IOU ends
 * first. Reaching the target clears whatever is left, so the last payments may never be needed.
 */
export function targetClearsAfter(recovery: Pick<StabilityRecovery, 'target' | 'currentBalance' | 'outstandingShortfall'>): number | null {
  if (!(recovery.target > 0) || recovery.outstandingShortfall <= 0) return null
  const toTarget = (cents(recovery.target) - cents(recovery.currentBalance)) / 100
  return toTarget > 0 && toTarget < recovery.outstandingShortfall ? toTarget : null
}

export interface StabilityFundParts {
  balance: number
  /** Owed money that still fits under the target. */
  owed: number
  /** What is left to reach the target after that. */
  toSave: number
}

/** Splits the target into what is there, what is owed back, and the rest. */
export function stabilityFundParts(recovery: Pick<StabilityRecovery, 'target' | 'currentBalance' | 'outstandingShortfall'>): StabilityFundParts {
  const target = Math.max(0, cents(recovery.target))
  const balance = Math.min(target, Math.max(0, cents(recovery.currentBalance)))
  const owed = Math.min(target - balance, Math.max(0, cents(recovery.outstandingShortfall)))
  return { balance: balance / 100, owed: owed / 100, toSave: (target - balance - owed) / 100 }
}
