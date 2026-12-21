// Emergency-fund IOU projection: replays the cycle with queued work against the same opening queue
// the server used, then rebuilds the plan with `stabilityIou.ts`, so optimistic figures match what
// the server will report once the work syncs.

import type { StabilityIouWithdrawal, StabilityRecovery, Transaction } from '@/types'
import { cycleKeyForDate } from './stabilityRecoveryConstants'
import { computeStabilityIouPlan, type StabilityIouEntry } from './stabilityIou'
import {
  type StabilityReloadMovement,
  type StabilityReloadPlanPoint,
  describeStabilityReloadMovements,
  isStabilityReloadDrawdown,
  normalizeReloadIntent,
  replayStabilityReload,
} from './stabilityRecoveryReplay'

export * from './stabilityRecoveryConstants'
export * from './stabilityRecoveryReplay'
export * from './stabilityRecoveryOffers'

/**
 * Rebuilds the opening queue the server replayed from. The carried obligations are authoritative
 * when present; the aggregate is the fallback for a payload from before they were sent, and infers
 * the opening total by backing this cycle's own movements out of the reported shortfall.
 */
function openingStateFor(
  recovery: StabilityRecovery,
  baseMovements: StabilityReloadMovement[],
): Parameters<typeof replayStabilityReload>[0] {
  const open = recovery.openingObligations ?? []
  const detailedOutstanding = open.reduce((sum, obligation) => sum + obligation.remainingAmount, 0)
  const identitiesAreUnique = new Set(open.map(obligation => obligation.transactionId)).size === open.length
  const detailMatchesAggregate = recovery.openingOutstanding === undefined
    || Math.abs(detailedOutstanding - recovery.openingOutstanding) < 0.005
  if (open.length && identitiesAreUnique && detailMatchesAggregate) {
    return {
      outstanding: detailedOutstanding,
      oldestOutstandingDate: recovery.openingOldestDate ?? open.find(obligation => obligation.remainingAmount > 0)?.date,
      obligations: open,
      paidInFull: new Set(open.filter(obligation => obligation.remainingAmount === 0).map(obligation => obligation.transactionId)),
    }
  }
  const outstanding = recovery.openingOutstanding ?? Math.max(
    0,
    recovery.outstandingShortfall +
      baseMovements.reduce((sum, movement) => sum + movement.repayment, 0) -
      baseMovements.reduce((sum, movement) => sum + (movement.marked ? Math.max(0, -movement.change) : 0), 0),
  )
  return { outstanding, oldestOutstandingDate: recovery.openingOldestDate ?? recovery.recoveryFromDate }
}

/** Applies a projected FIFO replay to each visible drawdown row. */
export function projectStabilityReloadStatuses(input: {
  recovery: StabilityRecovery
  baseTransactions: Transaction[]
  projectedTransactions: Transaction[]
  projectedBalance: number
  planPoints?: StabilityReloadPlanPoint[]
}): Transaction[] {
  const baseMovements = describeStabilityReloadMovements(input.baseTransactions)
  const projectedMovements = describeStabilityReloadMovements(input.projectedTransactions)
  const projectedNetChange = projectedMovements.reduce((sum, movement) => sum + movement.change, 0)
  const replay = replayStabilityReload(
    openingStateFor(input.recovery, baseMovements),
    input.projectedBalance - projectedNetChange,
    input.recovery.target,
    projectedMovements,
    input.planPoints,
  )
  const obligations = new Map(replay.obligations.map(obligation => [obligation.transactionId, obligation]))
  return input.projectedTransactions.map(transaction => {
    if (!isStabilityReloadDrawdown(transaction)) {
      return { ...transaction, stabilityReloadStatus: undefined }
    }
    if (normalizeReloadIntent(transaction.stabilityReloadIntent) === 'NotRequired') {
      return { ...transaction, stabilityReloadStatus: 'NotRequired' }
    }
    const obligation = obligations.get(String(transaction.id))
    if (!obligation) return { ...transaction, stabilityReloadStatus: transaction.stabilityReloadStatus ?? 'Outstanding' }
    const original = Math.max(0, obligation.originalAmount)
    const remaining = Math.max(0, Math.min(original, obligation.remainingAmount))
    return {
      ...transaction,
      stabilityReloadStatus: remaining <= 0
        ? 'Complete'
        : remaining < original
          ? 'PartlyRepaid'
          : 'Outstanding',
    }
  })
}

/** The IOU fields of a recovery with nothing owed. */
function clearedPlan(recovery: StabilityRecovery): Partial<StabilityRecovery> {
  return {
    paymentThisCycle: 0,
    dueThisCycle: 0,
    paymentNextCycle: 0,
    isDeferred: false,
    status: 'clear',
    estimatedCyclesLeft: 0,
    estimatedClearCycleKey: undefined,
    withdrawals: recovery.withdrawals.filter(withdrawal => withdrawal.remainingAtStart > 0)
      .map(withdrawal => ({ ...withdrawal, remainingAmount: 0 })),
  }
}

/**
 * Replays the projected cycle against the same opening state as the server, so every reported figure
 * is derived rather than accumulated, then prices the IOU with the shared planner.
 */
export function projectStabilityRecovery(input: {
  recovery: StabilityRecovery
  baseTransactions: Transaction[]
  projectedTransactions: Transaction[]
  projectedBalance: number
  planPoints?: StabilityReloadPlanPoint[]
  currentCycleKey?: string
  /** Places each withdrawal in its cycle. Without it the server's plan stands. */
  cycleDay?: number
}): StabilityRecovery {
  const baseMovements = describeStabilityReloadMovements(input.baseTransactions)
  const projectedMovements = describeStabilityReloadMovements(input.projectedTransactions)
  const opening = openingStateFor(input.recovery, baseMovements)
  const baseNetChange = baseMovements.reduce((sum, movement) => sum + movement.change, 0)
  const projectedNetChange = projectedMovements.reduce((sum, movement) => sum + movement.change, 0)
  const baseReplay = replayStabilityReload(
    opening,
    input.recovery.currentBalance - baseNetChange,
    input.recovery.target,
    baseMovements,
    input.planPoints,
  )
  const projectedReplay = replayStabilityReload(
    opening,
    input.projectedBalance - projectedNetChange,
    input.recovery.target,
    projectedMovements,
    input.planPoints,
  )
  const outstandingShortfall = projectedReplay.outstanding
  // Reaching the target restarts the count, so once the projected cycle reaches it the server's
  // figure (which may predate that) no longer applies: only what went back since then counts.
  const putBackThisCycle = projectedReplay.reachedTargetThisRun
    ? projectedReplay.repaidThisRun
    : Math.max(
      0,
      Math.round((input.recovery.putBackThisCycle + projectedReplay.repaidThisRun - baseReplay.repaidThisRun) * 100) / 100,
    )
  const anchorDate = outstandingShortfall > 0 ? projectedReplay.oldestOutstandingDate : undefined
  const effectiveTarget = input.planPoints?.length
    ? input.planPoints[input.planPoints.length - 1].target
    : input.recovery.target

  const common: StabilityRecovery = {
    ...input.recovery,
    target: effectiveTarget,
    markedTotal: projectedReplay.openMarkedTotal,
    repaidTotal: projectedReplay.openRepaidTotal,
    currentBalance: input.projectedBalance,
    outstandingShortfall,
    putBackThisCycle,
    isActive: outstandingShortfall > 0,
    // Same delta as the put-back: the server's figure plus whatever queued work adds to it.
    clearedAtTargetThisCycle: Math.max(
      0,
      (input.recovery.clearedAtTargetThisCycle ?? 0) + projectedReplay.clearedAtTarget - baseReplay.clearedAtTarget,
    ),
    // The same obligations the totals were measured over, so "see every movement since then" lands
    // on exactly the rows those figures came from.
    recoveryFromDate: anchorDate ?? (outstandingShortfall > 0 ? input.recovery.recoveryFromDate : undefined),
  }

  const currentCycleKey = input.currentCycleKey ?? input.recovery.cycleKey
  const atStart = new Map((input.recovery.openingObligations ?? [])
    .map(obligation => [obligation.transactionId, obligation.remainingAmount]))
  const known = new Map<string, StabilityIouWithdrawal>(input.recovery.withdrawals.map(item => [item.transactionId, item]))
  const rows = new Map([...input.baseTransactions, ...input.projectedTransactions].map(row => [String(row.id), row]))
  const entries: (StabilityIouEntry & { date: string })[] = []
  for (const obligation of projectedReplay.obligations) {
    if (!obligation.date || input.cycleDay === undefined) continue
    const originCycleKey = cycleKeyForDate(obligation.date, input.cycleDay)
    if (!originCycleKey) continue
    const remainingAtStart = atStart.get(obligation.transactionId) ?? obligation.originalAmount
    // Reaching the target settled everything owed before it and reset what counts as put back, so
    // a settled withdrawal must not keep charging its share this cycle. Same rule as the server.
    if (obligation.remainingAmount <= 0 && (remainingAtStart <= 0 || projectedReplay.reachedTargetThisRun)) continue
    entries.push({
      id: obligation.transactionId,
      date: obligation.date,
      originCycleKey,
      originalAmount: obligation.originalAmount,
      remainingAtStart,
      remaining: obligation.remainingAmount,
      repaymentCycles: obligation.repaymentCycles,
    })
  }
  const owedByEntries = entries.reduce((sum, entry) => sum + Math.max(0, entry.remaining), 0)
  const hasCompleteDetail = Boolean(currentCycleKey)
    && (outstandingShortfall <= 0 || (entries.length > 0 && Math.abs(owedByEntries - outstandingShortfall) < 0.005))

  if (!hasCompleteDetail) {
    // Without dated obligations the server's plan is the only available one.
    return outstandingShortfall > 0 ? common : { ...common, ...clearedPlan(input.recovery) }
  }

  const plan = computeStabilityIouPlan({ currentCycleKey, putBackThisCycle, entries })
  return {
    ...common,
    cycleKey: currentCycleKey,
    paymentThisCycle: plan.paymentThisCycle,
    dueThisCycle: plan.dueThisCycle,
    paymentNextCycle: plan.paymentNextCycle,
    isDeferred: plan.isDeferred,
    status: plan.status,
    estimatedCyclesLeft: plan.estimatedCyclesLeft,
    estimatedClearCycleKey: plan.estimatedClearCycleKey ?? undefined,
    withdrawals: entries.map((entry, index) => ({
      transactionId: entry.id,
      date: entry.date,
      description: known.get(entry.id)?.description ?? rows.get(entry.id)?.description ?? '',
      originCycleKey: entry.originCycleKey,
      originalAmount: plan.entries[index].originalAmount,
      remainingAtStart: entry.remainingAtStart,
      remainingAmount: plan.entries[index].remaining,
      repaymentCycles: plan.entries[index].repaymentCycles,
      share: plan.entries[index].share,
    })),
  }
}
