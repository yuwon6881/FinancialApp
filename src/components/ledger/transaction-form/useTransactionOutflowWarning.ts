import { useMemo } from 'react'
import type { Transaction } from '../../../types'
import { bucketAmount } from '../../../lib/bucketAttribution'
import { formatDateForApi, getCurrentCycleYearAndMonth, getCycleRangeDates } from '../../../lib/cycle'
import { pendingRecurringAmount } from '../../../lib/freeRewards'
import { getBucketImpact, getBucketOutflowWarning, type OutflowBucket } from '../../../lib/transactionBucketWarnings'
import { useFinancialToday } from '../../../lib/useFinancialToday'
import type { TransactionFormState } from './transactionFormReducer'
import type { UseTransactionFormOptions } from './useTransactionFormOptions'
import { typedAmount } from '../../../lib/math'

function getOutflowBucket(state: TransactionFormState): OutflowBucket | null {
  if (state.ledgerCategory === 'AccountMove') return null
  if (state.transactionType === 'transfer') {
    const { transferSource, transferTarget } = state
    return transferSource && transferTarget && transferSource !== transferTarget ? transferSource : null
  }
  return state.transactionType === 'outflow' && state.ledgerCategory && state.ledgerCategory !== 'Income'
    ? state.ledgerCategory
    : null
}

/**
 * Raising the payment on a part-paid bill pays more of that bill. What the bucket still holds back
 * for it shrinks by the same amount, so counting both would warn about money the edit is spending
 * on the very bill it was held for.
 */
function billReserveSettledByEdit(
  original: Transaction | undefined,
  increase: number,
  bucket: OutflowBucket,
  bills: UseTransactionFormOptions['activeRecurringPayments'],
): number {
  if (!original?.recurringPaymentId || !original.recurringOccurrenceDate || increase <= 0) return 0
  const occurrence = original.recurringOccurrenceDate.slice(0, 10)
  const bill = bills?.find(candidate => candidate.recurringPaymentId === original.recurringPaymentId
    && candidate.dueDate.slice(0, 10) === occurrence)
  return bill ? Math.min(increase, pendingRecurringAmount([bill], bucket)) : 0
}

export function useTransactionOutflowWarning(
  state: TransactionFormState,
  transactions: Transaction[],
  options: Pick<UseTransactionFormOptions, 'cycleDay' | 'ledgerSummaries' | 'savingsGoals' | 'activeRecurringPayments' | 'reservedBills' | 'stabilityTarget' | 'hideSensitive'>,
) {
  const nextBucket = getOutflowBucket(state)
  const { showAddForm, originalTransaction, editingId, mode, date, transactionType, transferSource, transferTarget } = state
  const { cycleDay, ledgerSummaries, savingsGoals, reservedBills, activeRecurringPayments, stabilityTarget, hideSensitive } = options
  const currentCycle = getCurrentCycleYearAndMonth(cycleDay, useFinancialToday())
  const amount = typedAmount(state.amount)
  return useMemo(() => {
    const noPreview = { bucketOutflowWarning: null, bucketImpact: null }
    // A closed form keeps the entry it last showed, and every sync brings a new list of transactions.
    if (!showAddForm || !ledgerSummaries?.length || !date || !Number.isFinite(amount) || amount <= 0) return noPreview
    if (transactionType === 'transfer' && (!transferSource || !transferTarget)) return noPreview

    const { end } = getCycleRangeDates(currentCycle.year, currentCycle.monthIndex, cycleDay)
    const cycleEnd = formatDateForApi(end)
    const postedBucket = date <= cycleEnd ? nextBucket : null
    const original = mode === 'edit'
      ? originalTransaction ?? transactions.find(transaction => transaction.id === editingId)
      : undefined
    if (mode === 'edit' && !original) return noPreview

    // The current balance includes carry-forward and both legs of posted transfers.
    const postedOriginal = original && original.date.slice(0, 10) <= cycleEnd ? original : undefined
    const buckets = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const
    const restoredBucket = postedOriginal
      ? buckets.find(bucket => bucketAmount(postedOriginal, bucket) < 0)
      : undefined
    const bucket = postedBucket ?? restoredBucket
    if (!bucket) return noPreview
    const previousBucketDelta = postedOriginal ? bucketAmount(postedOriginal, bucket) : 0
    const preview = {
      bucket,
      amount: postedBucket ? amount : 0,
      previousBucketDelta,
      settledReserve: postedBucket && transactionType === 'outflow'
        ? billReserveSettledByEdit(original, amount + previousBucketDelta, bucket, activeRecurringPayments)
        : 0,
      context: {
        categories: ledgerSummaries,
        savingsGoals,
        reservedBills,
        activeRecurringPayments,
        targetStabilityFund: stabilityTarget,
      },
    }
    return {
      bucketOutflowWarning: hideSensitive ? null : getBucketOutflowWarning(preview),
      bucketImpact: getBucketImpact(preview),
    }
  }, [
    showAddForm, nextBucket, amount, date, mode, editingId, originalTransaction, transactions, transactionType, transferSource, transferTarget,
    currentCycle.year, currentCycle.monthIndex, cycleDay, ledgerSummaries,
    savingsGoals, reservedBills, activeRecurringPayments, stabilityTarget, hideSensitive,
  ])
}
