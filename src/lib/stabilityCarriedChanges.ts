// Queued edits to withdrawals dated before the cycle on screen.
//
// The server's opening queue already contains those withdrawals as they were, so editing or deleting
// one has to change that queue too. Otherwise the balance moves at once while the money owed waits
// for the sync.

import type { StabilityReloadObligation, Transaction } from '@/types'
import { bucketAmount } from './bucketAttribution'
import { isStabilityReloadDrawdown, normalizeReloadIntent, type StabilityReloadOpening } from './stabilityRecoveryReplay'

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

/**
 * The opening queue once queued changes to earlier withdrawals are applied. What already went back
 * against a changed withdrawal stays with it, and one that was already settled stays settled; only
 * the server can work out which other withdrawal a freed repayment would have reached.
 */
export function openingAfterEarlierChanges(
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
  // Oldest first, as the queue repays; the sort is stable, so same-day order is kept.
  obligations = [...obligations].sort((left, right) => (left.date ?? '').localeCompare(right.date ?? ''))
  return {
    ...opening,
    outstanding: cents(Math.max(0, opening.outstanding + owedChange)),
    obligations,
  }
}
