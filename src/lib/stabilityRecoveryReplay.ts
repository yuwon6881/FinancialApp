import type {
  StabilityReloadIntent,
  StabilityReloadObligation,
  StabilityReloadStatus,
  Transaction,
} from '@/types'
import { bucketAmount } from './bucketAttribution'
import { formatDateForApi } from './cycle'
import { compareIdsOrdinal } from './ordinalCompare'
import { stabilityIouShare } from './stabilityIou'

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
  /** The part of a salary's repayment that was chosen on top of its ordinary share. */
  topUp?: number
  /** A balance correction. It counts by its net effect: see `replayStabilityReload`. */
  correction?: boolean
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
  /** The net balance corrections made while money was owed; see `StabilityReloadOpening`. */
  corrections: number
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
  // Interest a commitment earns lands already set aside for that commitment, so it pays nothing
  // back; the server's StabilityReloadLedger reads it the same way.
  const commitmentInterest = transaction.isAccountBalanceAdjustment === true && String(transaction.id).startsWith('goal-interest-')
  const correction = transaction.isAccountBalanceAdjustment === true && !commitmentInterest
  const repayment = change > 0 && !commitmentInterest ? Math.round(change * 100) / 100 : 0
  return {
    id: String(transaction.id),
    date: transaction.date,
    postedAt: transaction.postedAt,
    change,
    // Every inflow puts money back: the salary share, an accepted top-up, a transfer in and a
    // balance correction upwards all count. Whole cents, matching the server.
    repayment,
    topUp: Math.min(repayment, Math.max(0, transaction.stabilityRecoveryTopUpAmount ?? 0)),
    repaymentCycles: transaction.stabilityRepaymentCycles,
    ...(correction && { correction }),
    marked: !correction && change < 0 && normalizeReloadIntent(transaction.stabilityReloadIntent) !== 'NotRequired',
  }
}

/**
 * Describes logical Stability movements in the same order as the server replay. Generated salary
 * children are grouped with their parent so a salary is not replayed twice.
 */
export function describeStabilityReloadMovements(transactions: Transaction[]): StabilityReloadMovement[] {
  // Ordinal on the id tie-break, matching the server's StringComparer.Ordinal. This is posting
  // order, so a disagreement repays a different obligation first.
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

/** What a cycle opens with: the money owed, and the withdrawals that make it up. */
export interface StabilityReloadOpening {
  outstanding: number
  oldestOutstandingDate?: string
  obligations?: StabilityReloadObligation[]
  /**
   * The net of the balance corrections made while money was owed. Above zero is what corrections
   * put back, which a later one downwards takes away again; below zero is what they took off the
   * fund, which one upwards makes up for before it puts anything back.
   */
  corrections?: number
}

/** A withdrawal while its cycle is replayed. An anonymous one only has what is left. */
interface OpenWithdrawal {
  id?: string
  date?: string
  original: number
  remaining: number
  /** What its own plan still asks for this cycle: nothing in the cycle it was taken out. */
  asked: number
  repaymentCycles?: number | null
}

// Whole cents at every step, like the server's decimals: a float sum such as 9999.999999999998
// would miss a target of 10000 that the ledger has in fact reached.
const roundCents = (value: number) => Math.round(value * 100) / 100

/**
 * Takes away the part of each correction that an opposite one in the same cycle undoes, the latest
 * first, so a mistyped balance leaves nothing behind once it is put right: not the money it seemed
 * to put back, nor the target it seemed to reach.
 */
function cancelOppositeCorrections(movements: StabilityReloadMovement[]) {
  const result = [...movements]
  const open: number[] = []
  const shrink = (index: number, by: number) => {
    const change = roundCents(result[index].change - Math.sign(result[index].change) * by)
    result[index] = { ...result[index], change, repayment: Math.max(0, change) }
  }
  for (let index = 0; index < result.length; index += 1) {
    if (!result[index].correction) continue
    while (open.length > 0 && result[index].change !== 0
      && Math.sign(result[open[open.length - 1]].change) !== Math.sign(result[index].change)) {
      const earlier = open[open.length - 1]
      const cancelled = Math.min(Math.abs(result[earlier].change), Math.abs(result[index].change))
      shrink(earlier, cancelled)
      shrink(index, cancelled)
      if (result[earlier].change === 0) open.pop()
    }
    if (result[index].change !== 0) open.push(index)
  }
  return result
}

/**
 * Replays one cycle of the IOU; shared by the optimistic projection and the API ledger replay.
 *
 * Every inflow (salary share and balance correction included) puts money back. It first pays what
 * each withdrawal asks for this cycle, so two open at once each keep to their own plan, and
 * anything beyond that goes to the oldest.
 *
 * A top-up chosen on a salary is the exception to posting order. It can be added by editing a
 * salary recorded before the withdrawal it is for, and the edit keeps the salary's posting time.
 * Whatever part of it found nothing owed at that point goes to the withdrawals recorded after it in
 * the same cycle; otherwise the money would reach the fund and leave the IOU as it was.
 *
 * Balance corrections count by their net effect, because a second one often undoes the first, or
 * moves money between two accounts of the fund. Within a cycle, opposite corrections cancel as if
 * neither had been made. Across cycles, one downwards owes again what earlier ones put back, and
 * one upwards first makes up for earlier drops. A drop nobody took out is never owed by itself.
 */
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
  // A withdrawal settled in an earlier cycle has nothing left to repay or report.
  const withdrawals: OpenWithdrawal[] = (opening.obligations ?? [])
    .filter(obligation => obligation.remainingAmount > 0)
    .map(obligation => ({
      id: obligation.transactionId,
      date: obligation.date,
      original: obligation.originalAmount,
      remaining: obligation.remainingAmount,
      asked: Math.min(obligation.remainingAmount, stabilityIouShare(obligation.originalAmount, obligation.repaymentCycles)),
      repaymentCycles: obligation.repaymentCycles,
    }))
  const outstandingNow = () => roundCents(withdrawals.reduce((sum, entry) => sum + entry.remaining, 0))
  // The aggregate is authoritative for the amount, matching the server: detail that accounts for
  // less of it keeps the rest as the oldest, anonymous entry instead of erasing it. It has no plan
  // of its own to spread it over, so it is asked for first.
  const unattributed = roundCents(opening.outstanding - outstandingNow())
  if (unattributed > 0) {
    withdrawals.unshift({ date: opening.oldestOutstandingDate, original: unattributed, remaining: unattributed, asked: unattributed })
  }

  let corrections = opening.corrections ?? 0
  let running = roundCents(openingBalance)
  let markedThisRun = 0
  let repaidThisRun = 0
  let clearedAtTarget = 0
  let reachedTargetThisRun = false
  let unusedTopUp = 0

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

  const sortedMovements = cancelOppositeCorrections([...movements].sort((a, b) => timestampOf(a) - timestampOf(b)))

  const isAtTarget = () => activeTarget > 0 && running >= activeTarget

  const clearAtTarget = (neverOwed = 0) => {
    reachedTargetThisRun = true
    clearedAtTarget = roundCents(clearedAtTarget + Math.max(0, outstandingNow() - neverOwed))
    for (const entry of withdrawals) entry.remaining = 0
    // Attainment settles everything: nothing is owed, so nothing is reported as owed. Only
    // markedThisRun survives, as an audit total of what left the fund during this run.
    repaidThisRun = 0
  }

  /** Repays what was asked for this cycle, then the oldest, and returns how much found something owed. */
  const applyRepayment = (requested: number) => {
    const repayment = roundCents(Math.min(outstandingNow(), Math.max(0, requested)))
    let left = repayment
    const pay = (entry: OpenWithdrawal, most: number) => {
      const paid = roundCents(Math.min(left, entry.remaining, most))
      entry.remaining = roundCents(entry.remaining - paid)
      left = roundCents(left - paid)
      return paid
    }
    for (const entry of withdrawals) entry.asked = roundCents(entry.asked - pay(entry, entry.asked))
    for (const entry of withdrawals) pay(entry, entry.remaining)
    repaidThisRun = roundCents(repaidThisRun + repayment)
    return repayment
  }

  /** Newest first: paying it back again then follows the order the money first went back in. */
  const oweAgain = (amount: number) => {
    let left = amount
    for (const entry of [...withdrawals].reverse()) {
      const owed = roundCents(Math.min(left, Math.max(0, entry.original - entry.remaining)))
      entry.remaining = roundCents(entry.remaining + owed)
      left = roundCents(left - owed)
    }
  }

  const applyCorrection = ({ change, repayment }: StabilityReloadMovement) => {
    if (change > 0) {
      const madeUp = Math.min(repayment, Math.max(0, -corrections))
      corrections = roundCents(corrections + madeUp + applyRepayment(repayment - madeUp))
    } else {
      oweAgain(Math.min(-change, Math.max(0, corrections)))
      corrections = roundCents(corrections + change)
    }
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

  for (const movement of sortedMovements) {
    applyPlanPointsThrough(timestampOf(movement))
    const wasAtTarget = isAtTarget()
    running = roundCents(running + movement.change)

    if (movement.marked && movement.change < 0) {
      const marked = roundCents(-movement.change)
      markedThisRun = roundCents(markedThisRun + marked)
      withdrawals.push({
        id: movement.id, date: movement.date, original: marked, remaining: marked, asked: 0,
        repaymentCycles: movement.repaymentCycles,
      })
    }

    // The ordinary share goes first, so only a top-up larger than what it left owed has anything
    // over.
    unusedTopUp = roundCents(unusedTopUp + Math.min(
      Math.max(0, movement.topUp ?? 0),
      Math.max(0, movement.repayment - outstandingNow()),
    ))
    if (movement.correction) applyCorrection(movement)
    else applyRepayment(movement.repayment)

    if (isAtTarget()) {
      clearAtTarget(wasAtTarget && movement.marked ? Math.max(0, -movement.change) : 0)
    } else if (unusedTopUp > 0) {
      unusedTopUp = roundCents(unusedTopUp - applyRepayment(unusedTopUp))
    }
    if (outstandingNow() <= 0) corrections = 0
  }

  while (pointIndex < points.length) {
    applyPlanPoint(points[pointIndex])
    pointIndex += 1
  }

  // Only obligations that still owe money are reported. An anonymous carried entry has no original
  // amount to compare against, so its remaining amount is all it can contribute -- that entry
  // shrinks as it is discharged, which keeps the difference equal to what is outstanding.
  const open = withdrawals.filter(entry => entry.remaining > 0)
  let openMarkedTotal = 0
  let openRepaidTotal = 0
  for (const entry of open) {
    // Taking the larger of the two as the original keeps the difference equal to what is still owed
    // even for a malformed carried entry claiming more remaining than original.
    const original = entry.id ? Math.max(entry.original, entry.remaining) : entry.remaining
    openMarkedTotal = roundCents(openMarkedTotal + original)
    openRepaidTotal = roundCents(openRepaidTotal + original - entry.remaining)
  }

  return {
    outstanding: outstandingNow(),
    oldestOutstandingDate: open[0]?.date,
    markedThisRun,
    repaidThisRun,
    clearedAtTarget,
    reachedTargetThisRun,
    // In replay order. The server's cycle cache carries open entries in this exact order; sorting
    // by id swaps same-day withdrawals and completes the wrong Ledger row.
    obligations: withdrawals.flatMap(entry => entry.id ? [{
      transactionId: entry.id,
      originalAmount: entry.original,
      remainingAmount: entry.remaining,
      date: entry.date,
      repaymentCycles: entry.repaymentCycles,
    }] : []),
    openMarkedTotal,
    openRepaidTotal,
    corrections: outstandingNow() > 0 ? corrections : 0,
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
