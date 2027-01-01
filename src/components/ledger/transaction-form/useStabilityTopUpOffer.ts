import { useMemo } from 'react'
import type { Transaction } from '../../../types'
import { bucketAmount } from '../../../lib/bucketAttribution'
import { drawsFor, projectStabilityRecovery, proposeTopUp, stabilityPositionFor } from '../../../lib/stabilityRecovery'
import { largestTopUp } from '../../../lib/stabilityTopUpLimit'
import { getCycleYearAndMonthForDate } from '../../../lib/cycle'
import { historicalIncomePlan } from '../../../lib/incomePlanHistory'
import type { TransactionFormState } from './transactionFormReducer'
import type { StabilityTopUpContext } from './useTransactionFormOptions'
import { typedAmount } from '../../../lib/math'

interface UseStabilityTopUpOfferOptions {
  state: TransactionFormState
  transactions: Transaction[]
  cycleDay: number
  stabilityTopUpContext?: StabilityTopUpContext
}

function cycleForDate(value: string, cycleDay: number) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  if (Number.isNaN(date.getTime())) return null
  return getCycleYearAndMonthForDate(date, cycleDay)
}

export function isDateInStabilityTopUpCycle(value: string, context: StabilityTopUpContext | undefined) {
  if (!context) return false
  const cycle = cycleForDate(value, context.cycleDay)
  return cycle?.year === context.cycleYear && cycle.monthIndex === context.cycleMonthIndex
}

export function hasSavedTopUpCycleMismatch(
  state: TransactionFormState,
  cycleDay: number,
) {
  if (!state.originalDate || !state.stabilityTopUpAccepted || Number(state.stabilityTopUpAmount) <= 0) {
    return false
  }
  const original = cycleForDate(state.originalDate, cycleDay)
  const next = cycleForDate(state.date, cycleDay)
  return Boolean(original && next && (original.year !== next.year || original.monthIndex !== next.monthIndex))
}

export function useStabilityTopUpOffer(options: UseStabilityTopUpOfferOptions) {
  const { state, cycleDay, stabilityTopUpContext } = options
  const transactions = stabilityTopUpContext?.transactions ?? options.transactions
  const isRecoveryCycleDate = isDateInStabilityTopUpCycle(state.date, stabilityTopUpContext)

  const original = state.mode === 'edit'
    ? state.originalTransaction ?? transactions.find(transaction => String(transaction.id) === String(state.editingId))
    : undefined
  // The server caps a re-saved salary's reimbursement with the plan it was posted under.
  const currentShares = {
    essentialsAlloc: stabilityTopUpContext?.essentialsAlloc ?? 0,
    growthAlloc: stabilityTopUpContext?.growthAlloc ?? 0,
    stabilityAlloc: stabilityTopUpContext?.stabilityAlloc ?? 0,
    rewardsAlloc: stabilityTopUpContext?.rewardsAlloc ?? 0,
  }
  const postedPlan = historicalIncomePlan(currentShares, stabilityTopUpContext?.planHistory, original?.postedAt)
  const shares = postedPlan ?? currentShares
  const postedTarget = postedPlan?.stabilityTarget

  const topUpBuckets = useMemo(() => [
    { bucket: 'Essentials', alloc: shares.essentialsAlloc, balance: stabilityTopUpContext?.essentialsBalance ?? 0, committed: stabilityTopUpContext?.recovery.essentialsCommitted ?? 0 },
    { bucket: 'Growth', alloc: shares.growthAlloc, balance: stabilityTopUpContext?.growthBalance ?? 0, committed: stabilityTopUpContext?.recovery.growthCommitted ?? 0 },
    { bucket: 'Rewards', alloc: shares.rewardsAlloc, balance: stabilityTopUpContext?.rewardsBalance ?? 0, committed: stabilityTopUpContext?.recovery.rewardsCommitted ?? 0 },
  ], [shares.essentialsAlloc, shares.growthAlloc, shares.rewardsAlloc, stabilityTopUpContext])

  const { recoveryForOffer, bucketsForOffer, withoutSalary, heldTopUp } = useMemo(() => {
    let withoutSalary: ReturnType<typeof stabilityPositionFor> | undefined
    let recoveryForOffer = isRecoveryCycleDate ? stabilityTopUpContext?.recovery : undefined
    let bucketsForOffer = topUpBuckets
    const originalIsIncome = Boolean(original && original.amount > 0 && (
      original.ledgerCategory.toLowerCase() === 'income' ||
      original.ledgerCategory.toLowerCase().startsWith('incomesplit:')
    ))
    const originalIsRecoveryCycleDate = original
      ? isDateInStabilityTopUpCycle(original.date.slice(0, 10), stabilityTopUpContext)
      : false
    // A salary being moved in from an earlier cycle is still inside every running balance at its
    // old date, so its own shares come out of them too -- matching the server, which measures a
    // re-saved salary against the fund without itself.
    const originalCycle = original && stabilityTopUpContext
      ? cycleForDate(original.date.slice(0, 10), stabilityTopUpContext.cycleDay)
      : null
    const originalIsEarlierCycle = Boolean(originalCycle && stabilityTopUpContext &&
      originalCycle.year * 12 + originalCycle.monthIndex <
        stabilityTopUpContext.cycleYear * 12 + stabilityTopUpContext.cycleMonthIndex)
    if (recoveryForOffer && original && originalIsIncome && (originalIsRecoveryCycleDate || originalIsEarlierCycle)) {
      const findRow = (id: string) => transactions.find(transaction => transaction.id === id)
        ?? options.transactions.find(transaction => transaction.id === id)
      bucketsForOffer = topUpBuckets.map(bucket => {
        const child = findRow(`${original.id}-split-${bucket.bucket}`)
        return child ? { ...bucket, balance: bucket.balance - child.amount } : bucket
      })
      const stabilityChild = findRow(`${original.id}-split-Stability`)
      const originalStabilityContribution = bucketAmount(stabilityChild ?? original, 'Stability')
      const withoutOriginal = transactions.filter(transaction =>
        String(transaction.id) !== String(original.id) &&
        !String(transaction.id).startsWith(`${original.id}-split-`))
      recoveryForOffer = projectStabilityRecovery({
        recovery: recoveryForOffer,
        baseTransactions: transactions,
        projectedTransactions: withoutOriginal,
        projectedBalance: recoveryForOffer.currentBalance - originalStabilityContribution,
        planPoints: stabilityTopUpContext?.planPoints,
        currentCycleKey: stabilityTopUpContext?.currentCycleKey,
        // Places each withdrawal in its cycle; without it the offer falls back to the server plan.
        cycleDay: stabilityTopUpContext?.cycleDay,
        // What it repaid where it was is owed again until it repays it here.
        withoutEarlierPutBack: originalIsEarlierCycle ? [original, stabilityChild].filter(row => row !== undefined) : undefined,
      })
      withoutSalary = stabilityPositionFor(recoveryForOffer, withoutOriginal)
    }

    return {
      recoveryForOffer,
      bucketsForOffer,
      withoutSalary,
      heldTopUp: originalIsRecoveryCycleDate ? Math.max(0, original?.stabilityRecoveryTopUpAmount ?? 0) : 0,
    }
  }, [isRecoveryCycleDate, original, stabilityTopUpContext, topUpBuckets, transactions, options.transactions])

  const topUpOffer = useMemo(() => {
    if (state.transactionType !== 'inflow' || state.ledgerCategory !== 'Income') return null
    const amount = typedAmount(state.amount)
    if (!Number.isFinite(amount) || amount <= 0) return null
    const liveOffer = proposeTopUp(
      recoveryForOffer && { ...recoveryForOffer, target: postedTarget ?? recoveryForOffer.target },
      Math.abs(amount),
      bucketsForOffer,
      shares.stabilityAlloc,
      original && withoutSalary && ((share, ceiling) => largestTopUp({
        withoutSalary,
        salary: { id: original.id, date: state.date, postedAt: original.postedAt, share },
        ceiling,
        held: heldTopUp,
      })),
    )
    if (liveOffer) return liveOffer

    const saved = (state.mode === 'edit' || state.mode === 'draft') && state.stabilityTopUpAccepted
      ? Number(state.stabilityTopUpAmount)
      : 0
    if (!Number.isFinite(saved) || saved <= 0) return null
    return {
      requestedTopUp: saved,
      coveredBySalaryShare: 0,
      proposedTopUp: saved,
      maxTopUp: saved,
      safeCap: saved,
      isReduced: false,
      isDeferred: false,
      draws: drawsFor(saved, bucketsForOffer),
    }
  }, [
    state.transactionType, state.ledgerCategory, state.amount, state.date, state.mode,
    state.stabilityTopUpAccepted, state.stabilityTopUpAmount, shares.stabilityAlloc,
    postedTarget, recoveryForOffer, bucketsForOffer, original, withoutSalary, heldTopUp,
  ])

  const resolveAcceptedTopUp = () => {
    if (!state.stabilityTopUpAccepted || !topUpOffer) return 0
    const typed = typedAmount(state.stabilityTopUpAmount)
    return state.stabilityTopUpAmount.trim() === '' ? topUpOffer.proposedTopUp : typed
  }

  return {
    resolveAcceptedTopUp,
    topUpOffer,
    isRecoveryCycleDate,
    incomeStabilityBalance: recoveryForOffer?.currentBalance,
    savedTopUpMovedAcrossCycles: hasSavedTopUpCycleMismatch(state, cycleDay),
  }
}
