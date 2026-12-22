import type {
  StabilityReloadIntent,
  StabilityReloadObligation,
  StabilityReloadStatus,
  Transaction,
} from '@/types'
import { bucketAmount } from './bucketAttribution'
import { formatDateForApi } from './cycle'
import { compareIdsOrdinal } from './ordinalCompare'

// Re-exported so the replay's own consumers keep a single import path for the queue's shape.
export type { StabilityReloadObligation }

export interface StabilityReloadMovement {
  id?: string
  date: string
  postedAt?: string
  change: number
  repayment: number
  marked: boolean
  repaymentCycles?: number | null
}

export interface StabilityReloadPlanPoint {
  effectiveAt: string
  target: number
  stabilityAlloc?: number
}

export interface StabilityReloadReplay {
  outstanding: number
  oldestOutstandingDate?: string
  markedThisRun: number
  repaidThisRun: number
  /**
   * Retained after they are fully discharged so per-row status can still say "complete"; only the
   * two totals below drop them.
   */
  obligations: StabilityReloadObligation[]
  /**
   * What is still owed, counted per obligation rather than per movement. `openMarkedTotal` sums the
   * original amount of every obligation with money still owing and `openRepaidTotal` sums what has
   * gone back against those same obligations, so a drawdown put back in full leaves both figures
   * entirely. By construction `openMarkedTotal - openRepaidTotal === outstanding`: summing movements
   * instead let a settled drawdown keep inflating the reported total for as long as anything else
   * was owed.
   */
  openMarkedTotal: number
  openRepaidTotal: number
  /**
   * What reaching the target dropped this run: the money still owed at each attainment, after any
   * put-back in the same movement. A withdrawal that leaves the fund at or above its target never
   * owed anything, so it is not counted. Mirrors the server's `ClearedAtTarget`.
   */
  clearedAtTarget: number
  /**
   * The fund reached its target at least once this run, settling every withdrawal owed before then
   * -- including ones already put back in full. Mirrors the server's `ReachedTargetThisRun`.
   */
  reachedTargetThisRun: boolean
}

export const normalizeReloadIntent = (intent: string | null | undefined): StabilityReloadIntent =>
  intent === 'Required' || intent === 'NotRequired' ? intent : 'Unanswered'

export const isIncomeLedgerCategory = (ledgerCategory: string | null | undefined) => {
  const normalized = (ledgerCategory ?? '').toLowerCase()
  return normalized === 'income' || normalized.startsWith('incomesplit:')
}

/** Whether an actual ledger row reduced Stability and therefore carries the tri-state answer. */
export function isStabilityReloadDrawdown(transaction: Pick<Transaction, 'amount' | 'ledgerCategory' | 'isAccountBalanceAdjustment'>) {
  return transaction.isAccountBalanceAdjustment !== true && bucketAmount(transaction, 'Stability') < 0
}

/** Whether the form's current shape is a Stability drawdown that still needs an answer. */
export function isStabilityReloadFormDrawdown(input: {
  transactionType: string
  ledgerCategory: string
  transferSource: string
  transferTarget?: string
}) {
  const ledgerCategory = input.ledgerCategory.toLowerCase()
  const target = input.transferTarget?.toLowerCase()
  return (input.transactionType === 'outflow' && ledgerCategory === 'stability') ||
    (input.transactionType === 'transfer' && ledgerCategory !== 'accountmove'
      && input.transferSource.toLowerCase() === 'stability' && Boolean(target) && target !== 'stability')
}

function stabilityReloadIntentLabel(intent: string | null | undefined) {
  return normalizeReloadIntent(intent) === 'NotRequired' ? 'Spent for good' : 'Put back'
}

export function stabilityReloadStatusLabel(
  status: StabilityReloadStatus | null | undefined,
  intent: StabilityReloadIntent | null | undefined,
) {
  switch (status) {
    case 'PartlyRepaid':
      return 'Partly put back'
    case 'Complete':
      return 'Put back complete'
    case 'NotRequired':
      return 'Spent for good'
    case 'Outstanding':
      return 'Put back'
    default:
      return stabilityReloadIntentLabel(intent)
  }
}

function describeReloadMovement(
  transaction: Transaction,
  change = bucketAmount(transaction, 'Stability'),
): StabilityReloadMovement | null {
  if (change === 0) return null
  const isAdjustment = transaction.isAccountBalanceAdjustment === true
  return {
    id: String(transaction.id),
    date: transaction.date,
    postedAt: transaction.postedAt,
    change,
    // Every non-adjustment inflow puts money back: the salary share, an accepted top-up and a
    // transfer in all count. Whole cents, matching the server.
    repayment: !isAdjustment && change > 0 ? Math.round(change * 100) / 100 : 0,
    repaymentCycles: transaction.stabilityRepaymentCycles,
    marked: !isAdjustment && change < 0 && normalizeReloadIntent(transaction.stabilityReloadIntent) !== 'NotRequired',
  }
}

/**
 * Describes logical Stability movements in the same order as the server replay. Generated salary
 * children are grouped with their parent so a salary is not replayed twice.
 */
export function describeStabilityReloadMovements(transactions: Transaction[]): StabilityReloadMovement[] {
  // Ordinal on the id tie-break, matching the server's StringComparer.Ordinal. This is FIFO
  // posting order, so a disagreement repays a different obligation first.
  const ordered = [...transactions].sort((left, right) =>
    compareIdsOrdinal(left.date, right.date) ||
    compareIdsOrdinal(left.postedAt ?? '', right.postedAt ?? '') ||
    compareIdsOrdinal(String(left.id), String(right.id)))
  const stabilityChildren = new Map(
    ordered
      .filter(transaction => String(transaction.id).endsWith('-split-Stability'))
      .map(transaction => [String(transaction.id).slice(0, -'-split-Stability'.length), transaction]),
  )
  const movements: StabilityReloadMovement[] = []
  for (const transaction of ordered) {
    if (String(transaction.id).includes('-split-')) continue
    const child = isIncomeLedgerCategory(transaction.ledgerCategory)
      ? stabilityChildren.get(String(transaction.id))
      : undefined
    const movement = child
      ? describeReloadMovement(transaction, bucketAmount(child, 'Stability'))
      : describeReloadMovement(transaction)
    if (movement) movements.push(movement)
  }
  return movements
}

/** The queue a cycle opens with: what is owed, and the withdrawals that make it up. */
export interface StabilityReloadOpening {
  outstanding: number
  oldestOutstandingDate?: string
  obligations?: StabilityReloadObligation[]
}

/** The ordered FIFO replay shared by the optimistic projection and the API ledger replay. */
export function replayStabilityReload(
  opening: StabilityReloadOpening,
  openingBalance: number,
  target: number,
  movements: StabilityReloadMovement[],
  planPoints: StabilityReloadPlanPoint[] = [{
    effectiveAt: '1970-01-01T00:00:00.000Z',
    target,
  }],
): StabilityReloadReplay {
  const queue: { id?: string; date?: string; amount: number }[] = []
  const obligations = new Map<string, StabilityReloadObligation>()
  if (opening.obligations?.length) {
    for (const obligation of opening.obligations) {
      // A withdrawal settled in an earlier cycle has nothing left to repay or report.
      if (obligation.remainingAmount <= 0) continue
      queue.push({ id: obligation.transactionId, date: obligation.date, amount: obligation.remainingAmount })
      obligations.set(obligation.transactionId, { ...obligation })
    }
    // The aggregate is authoritative for the amount, matching the server: detail that accounts for
    // less of it keeps the rest as the oldest, anonymous entry instead of erasing it.
    const unattributed = Math.round((opening.outstanding - queue.reduce((sum, entry) => sum + entry.amount, 0)) * 100) / 100
    if (unattributed > 0) queue.unshift({ date: opening.oldestOutstandingDate, amount: unattributed })
  } else if (opening.outstanding > 0) {
    queue.push({ date: opening.oldestOutstandingDate, amount: opening.outstanding })
  }

  // Whole cents at every step, like the server's decimals: a float sum such as 9999.999999999998
  // would miss a target of 10000 that the ledger has in fact reached.
  const roundCents = (value: number) => Math.round(value * 100) / 100
  const outstandingNow = () => roundCents(queue.reduce((sum, entry) => sum + entry.amount, 0))

  let running = roundCents(openingBalance)
  let markedThisRun = 0
  let repaidThisRun = 0
  let clearedAtTarget = 0
  let reachedTargetThisRun = false

  const points = (planPoints?.length ? [...planPoints] : [{
    effectiveAt: '1970-01-01T00:00:00.000Z',
    target,
  }]).sort((left, right) =>
    Date.parse(left.effectiveAt) - Date.parse(right.effectiveAt))
  let pointIndex = 0
  let activeTarget = points[0]?.target ?? target

  const timestampOf = (movement: StabilityReloadMovement) => {
    const parsed = Date.parse(movement.postedAt || `${movement.date}T00:00:00.000Z`)
    return Number.isFinite(parsed) ? parsed : 0
  }

  const sortedMovements = movements
    .map((movement, index) => ({ movement, timestamp: timestampOf(movement), index }))
    .sort((a, b) => a.timestamp !== b.timestamp ? a.timestamp - b.timestamp : a.index - b.index)

  const isAtTarget = () => activeTarget > 0 && running >= activeTarget

  const clearAtTarget = (neverOwed = 0) => {
    reachedTargetThisRun = true
    clearedAtTarget = roundCents(clearedAtTarget + Math.max(0, outstandingNow() - neverOwed))
    for (const entry of queue) {
      if (!entry.id) continue
      const obligation = obligations.get(entry.id)
      if (obligation) obligations.set(entry.id, { ...obligation, remainingAmount: 0 })
    }
    queue.length = 0
    // Attainment settles everything: nothing is owed, so nothing is reported as owed. Only
    // markedThisRun survives, as an audit total of what left the fund during this run.
    repaidThisRun = 0
  }

  const applyPlanPoint = (point: StabilityReloadPlanPoint) => {
    activeTarget = point.target
    if (isAtTarget()) clearAtTarget()
  }

  const applyPlanPointsThrough = (timestamp: number) => {
    while (pointIndex < points.length) {
      const pointTimestamp = Date.parse(points[pointIndex].effectiveAt)
      if (Number.isFinite(pointTimestamp) && pointTimestamp > timestamp) break
      applyPlanPoint(points[pointIndex])
      pointIndex += 1
    }
  }

  if (sortedMovements.length === 0) {
    while (pointIndex < points.length) {
      applyPlanPoint(points[pointIndex])
      pointIndex += 1
    }
  } else {
    for (const { movement, timestamp } of sortedMovements) {
      applyPlanPointsThrough(timestamp)
      const wasAtTarget = isAtTarget()
      running = roundCents(running + movement.change)

      if (movement.marked && movement.change < 0) {
        const marked = roundCents(-movement.change)
        markedThisRun = roundCents(markedThisRun + marked)
        queue.push({ id: movement.id, date: movement.date, amount: marked })
        if (movement.id) {
          obligations.set(movement.id, {
            transactionId: movement.id,
            originalAmount: marked,
            remainingAmount: marked,
            date: movement.date,
            repaymentCycles: movement.repaymentCycles,
          })
        }
      }

      const repayment = roundCents(Math.min(outstandingNow(), Math.max(0, movement.repayment)))
      if (repayment > 0) {
        let remaining = repayment
        while (remaining > 0 && queue.length > 0) {
          const oldest = queue.shift()!
          const discharged = roundCents(Math.min(oldest.amount, remaining))
          remaining = roundCents(Math.max(0, remaining - discharged))
          const left = roundCents(Math.max(0, oldest.amount - discharged))
          const obligation = oldest.id ? obligations.get(oldest.id) : undefined
          if (obligation) obligations.set(obligation.transactionId, {
            ...obligation,
            remainingAmount: roundCents(Math.max(0, obligation.remainingAmount - discharged)),
          })
          if (left > 0) queue.unshift({ ...oldest, amount: left })
        }
        repaidThisRun = roundCents(repaidThisRun + repayment)
      }

      if (isAtTarget()) clearAtTarget(wasAtTarget && movement.marked ? Math.max(0, -movement.change) : 0)
    }

    while (pointIndex < points.length) {
      applyPlanPoint(points[pointIndex])
      pointIndex += 1
    }
  }

  // Only obligations that still owe money are reported. An anonymous carried entry has no original
  // amount to compare against, so its remaining amount is all it can contribute -- that entry
  // shrinks as it is discharged, which keeps the difference equal to what is outstanding.
  let openMarkedTotal = 0
  let openRepaidTotal = 0
  for (const obligation of obligations.values()) {
    if (obligation.remainingAmount <= 0) continue
    // Taking the larger of the two as the original keeps the difference equal to what is still owed
    // even for a malformed carried entry claiming more remaining than original.
    const original = Math.max(obligation.originalAmount, obligation.remainingAmount)
    openMarkedTotal = roundCents(openMarkedTotal + original)
    openRepaidTotal = roundCents(openRepaidTotal + original - obligation.remainingAmount)
  }
  for (const entry of queue) {
    if (!entry.id) openMarkedTotal = roundCents(openMarkedTotal + entry.amount)
  }

  return {
    outstanding: outstandingNow(),
    oldestOutstandingDate: queue[0]?.date,
    markedThisRun,
    repaidThisRun,
    clearedAtTarget,
    reachedTargetThisRun,
    // Map iteration is insertion/FIFO order. The server's cycle cache carries open entries in this
    // exact order; sorting by id swaps same-day withdrawals and completes the wrong Ledger row.
    obligations: [...obligations.values()],
    openMarkedTotal,
    openRepaidTotal,
  }
}

export function buildStabilityPlanPoints(
  baseTarget: number,
  baseStabilityAlloc: number,
  operations: Array<{
    createdAt: number
    payload?: {
      targetStabilityFund?: unknown
      stabilityAlloc?: unknown
    }
  }>,
  /**
   * The server's own target timeline for the cycle. Without it the replay ran the whole cycle
   * against the cycle-end target, so a target raised mid-cycle reopened an obligation the server
   * had already cleared under the old one.
   */
  serverPoints?: Array<{ effectiveAt: string; target: number }>,
  /** Last day of the cycle on screen: a target queued after it belongs to a later cycle. */
  cycleEnd?: string,
): StabilityReloadPlanPoint[] {
  const points: StabilityReloadPlanPoint[] = serverPoints?.length
    ? serverPoints.map(point => ({ effectiveAt: point.effectiveAt, target: point.target, stabilityAlloc: baseStabilityAlloc }))
    : [{
      effectiveAt: '1970-01-01T00:00:00.000Z',
      target: baseTarget,
      stabilityAlloc: baseStabilityAlloc,
    }]
  let target = points[points.length - 1].target
  let stabilityAlloc = baseStabilityAlloc
  for (const operation of [...operations].sort((left, right) => left.createdAt - right.createdAt)) {
    if (cycleEnd && formatDateForApi(new Date(operation.createdAt)) > cycleEnd) break
    const nextTarget = typeof operation.payload?.targetStabilityFund === 'number'
      ? operation.payload.targetStabilityFund
      : target
    const nextAlloc = typeof operation.payload?.stabilityAlloc === 'number'
      ? operation.payload.stabilityAlloc
      : stabilityAlloc
    if (nextTarget === target && nextAlloc === stabilityAlloc) continue
    target = nextTarget
    stabilityAlloc = nextAlloc
    points.push({
      effectiveAt: new Date(operation.createdAt).toISOString(),
      target,
      stabilityAlloc,
    })
  }
  return points
}
