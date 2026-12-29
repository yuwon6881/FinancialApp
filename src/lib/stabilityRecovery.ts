// Emergency-fund IOU projection: replays the cycle with queued work against the same opening state
// the server used, then rebuilds the plan with `stabilityIou.ts`, so optimistic figures match what
// the server will report once the work syncs.

import type { StabilityIouWithdrawal, StabilityRecovery, StabilityReloadStatus, Transaction } from '@/types'
import { openingAfterEarlierChanges, openingWithoutPutBack } from './stabilityCarriedChanges'
import { cycleKeyForDate } from './stabilityRecoveryConstants'
import { computeStabilityIouPlan, roomToStabilityTarget, type StabilityIouEntry } from './stabilityIou'
import {
  type StabilityReloadMovement,
  type StabilityReloadOpening,
  type StabilityReloadPlanPoint,
  type StabilityReloadReplay,
  describeStabilityReloadMovements,
  isStabilityReloadDrawdown,
  normalizeReloadIntent,
  replayStabilityReload,
} from './stabilityRecoveryReplay'
import type { StabilityReloadPosition } from './stabilityTopUpLimit'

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
): StabilityReloadOpening {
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
      corrections: recovery.openingCorrections,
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

/** What the given figures were replayed from, for asking what other rows in the cycle would change. */
export function stabilityPositionFor(recovery: StabilityRecovery, transactions: Transaction[]): StabilityReloadPosition {
  const movements = describeStabilityReloadMovements(transactions)
  return {
    opening: openingStateFor(recovery, movements),
    openingBalance: recovery.currentBalance - movements.reduce((sum, movement) => sum + movement.change, 0),
    target: recovery.target,
    movements,
    planPoints: recovery.planPoints,
  }
}

function statusInReplay(replay: StabilityReloadReplay, transaction: Transaction): StabilityReloadStatus | undefined {
  if (!isStabilityReloadDrawdown(transaction)) return undefined
  if (normalizeReloadIntent(transaction.stabilityReloadIntent) === 'NotRequired') return 'NotRequired'
  const obligation = replay.obligations.find(item => item.transactionId === String(transaction.id))
  if (!obligation) return undefined
  const original = Math.max(0, obligation.originalAmount)
  const remaining = Math.max(0, Math.min(original, obligation.remainingAmount))
  return remaining <= 0 ? 'Complete' : remaining < original ? 'PartlyRepaid' : 'Outstanding'
}

/**
 * Projects queued work onto each visible withdrawal's status.
 *
 * The server states a status as of today, and this replay knows only the cycle on screen: money
 * that went back in a later cycle is invisible to it. So the server's answer stands unless queued
 * work changes what this cycle's own replay says about the row.
 */
export function projectStabilityReloadStatuses(input: {
  /** The projected recovery, whose opening queue already carries queued changes. */
  recovery: StabilityRecovery
  /** The server's own recovery; defaults to `recovery` when nothing is queued. */
  baseRecovery?: StabilityRecovery
  baseTransactions: Transaction[]
  projectedTransactions: Transaction[]
  projectedBalance: number
  planPoints?: StabilityReloadPlanPoint[]
}): Transaction[] {
  const replayOf = (
    recovery: StabilityRecovery, transactions: Transaction[], balance: number, planPoints?: StabilityReloadPlanPoint[],
  ) => {
    const movements = describeStabilityReloadMovements(transactions)
    return replayStabilityReload(
      openingStateFor(recovery, movements),
      balance - movements.reduce((sum, movement) => sum + movement.change, 0),
      recovery.target,
      movements,
      planPoints,
    )
  }
  const baseRecovery = input.baseRecovery ?? input.recovery
  const base = replayOf(baseRecovery, input.baseTransactions, baseRecovery.currentBalance, baseRecovery.planPoints)
  const projected = replayOf(
    input.recovery,
    // A row waiting to be deleted no longer takes money out or puts any back.
    input.projectedTransactions.filter(transaction => !transaction.isPendingDelete),
    input.projectedBalance,
    input.planPoints,
  )
  const baseRows = new Map(input.baseTransactions.map(transaction => [String(transaction.id), transaction]))
  return input.projectedTransactions.map(transaction => {
    if (!isStabilityReloadDrawdown(transaction)) return { ...transaction, stabilityReloadStatus: undefined }
    const reported = transaction.stabilityReloadStatus ?? undefined
    const next = statusInReplay(projected, transaction)
    const baseRow = baseRows.get(String(transaction.id))
    const unchanged = reported !== undefined && baseRow !== undefined && statusInReplay(base, baseRow) === next
    return { ...transaction, stabilityReloadStatus: unchanged ? reported : next ?? reported ?? 'Outstanding' }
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
  /** Rows dated before the cycle, as the server has them and with queued work applied. */
  earlier?: { base: Transaction[]; projected: Transaction[] }
  /** One put-back dated before the cycle, taken out as if it had never been recorded. */
  withoutEarlierPutBack?: Transaction[]
}): StabilityRecovery {
  const baseMovements = describeStabilityReloadMovements(input.baseTransactions)
  const projectedMovements = describeStabilityReloadMovements(input.projectedTransactions)
  const opening = openingStateFor(input.recovery, baseMovements)
  const cycleOf = (date: string) =>
    (input.cycleDay === undefined ? undefined : cycleKeyForDate(date, input.cycleDay)) ?? date
  const projectedOpening = input.earlier
    ? openingAfterEarlierChanges(opening, input.earlier.base, input.earlier.projected, cycleOf)
    : input.withoutEarlierPutBack
      ? openingWithoutPutBack(opening, input.withoutEarlierPutBack, cycleOf)
      : opening
  const baseNetChange = baseMovements.reduce((sum, movement) => sum + movement.change, 0)
  const projectedNetChange = projectedMovements.reduce((sum, movement) => sum + movement.change, 0)
  const baseReplay = replayStabilityReload(
    opening,
    input.recovery.currentBalance - baseNetChange,
    input.recovery.target,
    baseMovements,
    // The targets the given figures were computed under. Queued target changes belong only to the
    // projected side, or what they settle would cancel out of the difference between the two.
    input.recovery.planPoints,
  )
  const projectedReplay = replayStabilityReload(
    projectedOpening,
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
    // What these figures were replayed from, so projecting them again starts from the same place.
    planPoints: input.planPoints?.map(({ effectiveAt, target }) => ({ effectiveAt, target })) ?? input.recovery.planPoints,
    ...(projectedOpening !== opening && {
      openingObligations: projectedOpening.obligations,
      openingOutstanding: projectedOpening.outstanding,
      openingOldestDate: projectedOpening.obligations?.[0]?.date,
      openingCorrections: projectedOpening.corrections,
    }),
  }

  const currentCycleKey = input.currentCycleKey ?? input.recovery.cycleKey
  const atStart = new Map((projectedOpening.obligations ?? input.recovery.openingObligations ?? [])
    .map(obligation => [obligation.transactionId, obligation.remainingAmount]))
  const known = new Map<string, StabilityIouWithdrawal>(input.recovery.withdrawals.map(item => [item.transactionId, item]))
  const rows = new Map([...input.baseTransactions, ...(input.earlier?.projected ?? []), ...input.projectedTransactions]
    .map(row => [String(row.id), row]))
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

  const plan = computeStabilityIouPlan({
    currentCycleKey,
    putBackThisCycle,
    entries,
    roomToTarget: roomToStabilityTarget(effectiveTarget, input.projectedBalance),
  })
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
