// Queued changes to Stability money dated before the cycle on screen.
//
// The server's opening queue already contains those rows as they were, so editing or deleting a
// withdrawal, or adding a put-back to an earlier cycle, has to change that queue too. Otherwise the
// balance moves at once while the money owed waits for the sync.

import type { StabilityReloadObligation, Transaction } from '@/types'
import { bucketAmount } from './bucketAttribution'
import {
  describeStabilityReloadMovements, isStabilityReloadDrawdown, normalizeReloadIntent, type StabilityReloadOpening,
} from './stabilityRecoveryReplay'

const cents = (value: number) => Math.round(value * 100) / 100

function owedWithdrawals(transactions: readonly Transaction[]): Map<string, StabilityReloadObligation> {
  return new Map(transactions
    .filter(row => isStabilityReloadDrawdown(row) && normalizeReloadIntent(row.stabilityReloadIntent) !== 'NotRequired')
    .map(row => {
      const amount = cents(-bucketAmount(row, 'Stability'))
      return [String(row.id), {
        transactionId: String(row.id),
        originalAmount: amount,
        remainingAmount: amount,
        date: row.date.slice(0, 10),
        repaymentCycles: row.stabilityRepaymentCycles,
      }]
    }))
}

/** How much more (or less) went back on each date, oldest first. */
function repaymentChanges(baseEarlier: readonly Transaction[], projectedEarlier: readonly Transaction[]) {
  const repayments = (rows: readonly Transaction[]) => new Map(
    describeStabilityReloadMovements([...rows])
      .filter(movement => movement.repayment > 0)
      .map(movement => [movement.id ?? '', { date: movement.date.slice(0, 10), amount: movement.repayment }]))
  const before = repayments(baseEarlier)
  const after = repayments(projectedEarlier)
  return [...new Set([...before.keys(), ...after.keys()])].flatMap(id => {
    const was = before.get(id)
    const now = after.get(id)
    if (was && now && was.date === now.date) return [{ date: now.date, change: cents(now.amount - was.amount) }]
    return [
      ...(was ? [{ date: was.date, change: -was.amount }] : []),
      ...(now ? [{ date: now.date, change: now.amount }] : []),
    ]
  }).filter(item => item.change !== 0).sort((left, right) => left.date.localeCompare(right.date))
}

/**
 * Moves the opening queue by a put-back that changed in an earlier cycle. Only money still owed for
 * withdrawals up to that cycle can move: nothing a later withdrawal owes was open yet, and what an
 * already settled one would owe again is the server's to work out.
 */
function applyRepaymentChange(
  opening: StabilityReloadOpening,
  { date, change }: { date: string; change: number },
  cycleOf: (date: string) => string,
): StabilityReloadOpening {
  const reaches = (owedSince: string | undefined) => !owedSince || cycleOf(owedSince) <= cycleOf(date)
  const obligations = [...(opening.obligations ?? [])]
  let left = Math.abs(change)

  if (change > 0) {
    // What the detail does not account for is the oldest part of the queue.
    const anonymous = cents(opening.outstanding - obligations.reduce((sum, item) => sum + item.remainingAmount, 0))
    if (anonymous > 0 && reaches(opening.oldestOutstandingDate)) left = cents(left - Math.min(anonymous, left))
  }
  // Close enough until the sync: the server knows which withdrawal each put-back really reached.
  const order = obligations.map((_, index) => index)
  for (const index of change > 0 ? order : order.reverse()) {
    const item = obligations[index]
    if (left <= 0 || !reaches(item.date)) continue
    const room = change > 0 ? item.remainingAmount : cents(item.originalAmount - item.remainingAmount)
    const moved = Math.min(left, Math.max(0, room))
    left = cents(left - moved)
    obligations[index] = { ...item, remainingAmount: cents(item.remainingAmount - Math.sign(change) * moved) }
  }

  const applied = cents(Math.abs(change) - left)
  if (applied === 0) return opening
  return {
    ...opening,
    outstanding: cents(Math.max(0, opening.outstanding - Math.sign(change) * applied)),
    obligations: obligations.filter(item => item.remainingAmount > 0),
  }
}

/**
 * The opening queue once queued changes to earlier withdrawals and put-backs are applied. What
 * already went back against a changed withdrawal stays with it, and one that was already settled
 * stays settled; only the server can work out which other withdrawal a freed repayment would have
 * reached.
 */
export function openingAfterEarlierChanges(
  opening: StabilityReloadOpening,
  baseEarlier: readonly Transaction[],
  projectedEarlier: readonly Transaction[],
  /** Groups dates into cycles; without it a put-back only reaches withdrawals dated up to its day. */
  cycleOf: (date: string) => string = date => date,
): StabilityReloadOpening {
  return repaymentChanges(baseEarlier, projectedEarlier).reduce(
    (queue, change) => applyRepaymentChange(queue, change, cycleOf),
    openingAfterWithdrawalChanges(opening, baseEarlier, projectedEarlier),
  )
}

/**
 * The opening queue as if one put-back from an earlier cycle had never been recorded.
 *
 * What it settled for good is no longer in the queue, but it can still be counted. While something
 * is owed every put-back is used in full, so a withdrawal from before it that is still open proves
 * that all of it went against money owed. The part the open withdrawals cannot account for went to
 * ones settled since, and is owed again without a name.
 */
export function openingWithoutPutBack(
  opening: StabilityReloadOpening,
  rows: readonly Transaction[],
  cycleOf: (date: string) => string,
): StabilityReloadOpening {
  const reopened = openingAfterEarlierChanges(opening, rows, [], cycleOf)
  const [taken] = repaymentChanges(rows, [])
  if (!taken || !opening.obligations?.some(item => item.date && item.date < taken.date)) return reopened
  return { ...reopened, outstanding: Math.max(reopened.outstanding, cents(opening.outstanding - taken.change)) }
}

function openingAfterWithdrawalChanges(
  opening: StabilityReloadOpening,
  baseEarlier: readonly Transaction[],
  projectedEarlier: readonly Transaction[],
): StabilityReloadOpening {
  const before = owedWithdrawals(baseEarlier)
  const after = owedWithdrawals(projectedEarlier)
  let obligations = opening.obligations ?? []
  let owedChange = 0
  let changed = false
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(id)
    const now = after.get(id)
    if (was && now && was.originalAmount === now.originalAmount && was.date === now.date
      && (was.repaymentCycles ?? null) === (now.repaymentCycles ?? null)) continue
    const held = obligations.find(obligation => obligation.transactionId === id)
    if (was && !held) continue
    const alreadyBack = held ? held.originalAmount - held.remainingAmount : 0
    const remainingAmount = now ? cents(Math.max(0, now.originalAmount - alreadyBack)) : 0
    obligations = obligations.filter(obligation => obligation !== held)
    if (now && remainingAmount > 0) obligations = [...obligations, { ...now, remainingAmount }]
    owedChange += remainingAmount - (held?.remainingAmount ?? 0)
    changed = true
  }
  if (!changed) return opening
  // Oldest first, as the server lists them; the sort is stable, so same-day order is kept.
  obligations = [...obligations].sort((left, right) => (left.date ?? '').localeCompare(right.date ?? ''))
  return {
    ...opening,
    outstanding: cents(Math.max(0, opening.outstanding + owedChange)),
    obligations,
  }
}
