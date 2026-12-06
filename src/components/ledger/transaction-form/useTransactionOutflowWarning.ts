import { useMemo } from 'react'
import type { Transaction } from '../../../types'
import { bucketAmount } from '../../../lib/bucketAttribution'
import { formatDateForApi, getCurrentCycleYearAndMonth, getCycleRangeDates } from '../../../lib/cycle'
import { getBucketImpact, getBucketOutflowWarning, type OutflowBucket } from '../../../lib/transactionBucketWarnings'
import type { TransactionFormState } from './transactionFormReducer'
import type { UseTransactionFormOptions } from './useTransactionFormOptions'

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

export function useTransactionOutflowWarning(
  state: TransactionFormState,
  transactions: Transaction[],
  options: Pick<UseTransactionFormOptions, 'cycleDay' | 'ledgerSummaries' | 'savingsGoals' | 'activeRecurringPayments' | 'reservedBills' | 'stabilityTarget' | 'hideSensitive'>,
) {
  const nextBucket = getOutflowBucket(state)
  const { originalTransaction, editingId, mode, date, transactionType, transferSource, transferTarget } = state
  const { cycleDay, ledgerSummaries, savingsGoals, reservedBills, activeRecurringPayments, stabilityTarget, hideSensitive } = options
  const currentCycle = getCurrentCycleYearAndMonth(cycleDay)
  const amount = parseFloat(state.amount)
  return useMemo(() => {
    const noPreview = { bucketOutflowWarning: null, bucketImpact: null }
    if (!ledgerSummaries?.length || !date || !Number.isFinite(amount) || amount <= 0) return noPreview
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
    nextBucket, amount, date, mode, editingId, originalTransaction, transactions, transactionType, transferSource, transferTarget,
    currentCycle.year, currentCycle.monthIndex, cycleDay, ledgerSummaries,
    savingsGoals, reservedBills, activeRecurringPayments, stabilityTarget, hideSensitive,
  ])
}
