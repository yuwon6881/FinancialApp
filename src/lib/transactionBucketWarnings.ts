import { roundMoney } from './money'
import type { ActiveRecurringPayment, CategorySummary, SavingsGoal } from '../types'
import { isActiveGoal, pendingRecurringAmount } from './freeRewards'

export type OutflowBucket = 'Essentials' | 'Growth' | 'Stability' | 'Rewards'

interface BucketWarningContext {
  /** Everything each bucket still owes in bills, earlier cycles included. */
  reservedBills?: Partial<Record<OutflowBucket, number>>
  categories?: readonly CategorySummary[]
  savingsGoals?: readonly SavingsGoal[]
  activeRecurringPayments?: readonly Pick<ActiveRecurringPayment, 'status' | 'amount' | 'remainingAmount' | 'ledgerCategory'>[]
  targetStabilityFund?: number
}

export interface BucketOutflowWarningOptions {
  bucket: OutflowBucket
  amount: number
  context: BucketWarningContext
  /** Signed contribution of the original transaction to the displayed balance. */
  previousBucketDelta?: number
  /** How much more of a reserved bill this edit pays off; that part no longer needs holding back. */
  settledReserve?: number
}

export interface BucketOutflowWarning {
  bucket: OutflowBucket
  shortfall: number
  message: string
}

export interface BucketImpact {
  bucket: OutflowBucket
  /** What the bucket has left this cycle before saving. */
  before: number
  after: number
}

/**
 * The preview line under the transaction form: what the bucket has left now and after saving.
 * Reads the same `remaining` figure the shortfall warning starts from, so the two never disagree.
 */
export function getBucketImpact({
  bucket,
  amount,
  context,
  previousBucketDelta = 0,
}: BucketOutflowWarningOptions): BucketImpact | null {
  if (!Number.isFinite(amount) || amount < 0 || (amount === 0 && previousBucketDelta === 0)) return null
  const category = context.categories?.find(c => c.name.toLowerCase() === bucket.toLowerCase())
  if (!category) return null
  const before = roundMoney(category.remaining)
  return { bucket, before, after: roundMoney(before - previousBucketDelta - amount) }
}

/**
 * Pure calculation that assesses whether an outgoing expense or transfer leaves a bucket
 * short of its obligations (pending bills, commitment earmarks across all four buckets,
 * or the Stability fund target in Stability).
 */
export function getBucketOutflowWarning({
  bucket,
  amount,
  context,
  previousBucketDelta = 0,
  settledReserve = 0,
}: BucketOutflowWarningOptions): BucketOutflowWarning | null {
  if (!Number.isFinite(amount) || amount <= 0) return null

  const category = context.categories?.find(
    c => c.name.toLowerCase() === bucket.toLowerCase(),
  )
  if (!category) return null

  const baselineRemaining = roundMoney(category.remaining - previousBucketDelta)
  const reservedBills = context.reservedBills?.[bucket] ?? pendingRecurringAmount(context.activeRecurringPayments, bucket)
  const pendingRecurring = roundMoney(Math.max(0, reservedBills - settledReserve))

  const earmarkedGoals = roundMoney(
    (context.savingsGoals ?? []).reduce((sum, goal) => {
      if (!isActiveGoal(goal)) return sum
      const goalBucket = goal.fundingBucket
      return goalBucket.toLowerCase() === bucket.toLowerCase()
        ? sum + Math.max(0, goal.earmarkedAmount)
        : sum
    }, 0),
  )

  if (bucket === 'Essentials') {
    const obligations = roundMoney(pendingRecurring + earmarkedGoals)
    const headroom = roundMoney(baselineRemaining - obligations)
    const shortfall = roundMoney(amount - headroom)
    if (shortfall <= 0) return null

    let message: string
    if (pendingRecurring > 0 && earmarkedGoals > 0) {
      message = 'This amount leaves your Essentials bucket short of covering upcoming bills and commitments this cycle.'
    } else if (pendingRecurring > 0) {
      message = 'This amount leaves your Essentials bucket short of covering upcoming bills this cycle.'
    } else if (earmarkedGoals > 0) {
      message = 'This amount leaves your Essentials bucket short of covering commitment earmarks this cycle.'
    } else {
      message = 'This amount exceeds your remaining Essentials balance.'
    }

    return { bucket, shortfall, message }
  }

  if (bucket === 'Rewards') {
    const obligations = roundMoney(pendingRecurring + earmarkedGoals)
    const headroom = roundMoney(baselineRemaining - obligations)
    const shortfall = roundMoney(amount - headroom)
    if (shortfall <= 0) return null

    let message: string
    if (earmarkedGoals > 0) {
      message = 'This amount dips into your commitment earmarks.'
    } else if (pendingRecurring > 0) {
      message = 'This amount leaves your Rewards bucket short of covering upcoming subscriptions.'
    } else {
      message = 'This amount exceeds your remaining Rewards balance.'
    }

    return { bucket, shortfall, message }
  }

  if (bucket === 'Stability') {
    const target = roundMoney(Math.max(0, context.targetStabilityFund ?? 0))
    const floor = Math.max(target, earmarkedGoals)
    const headroom = roundMoney(baselineRemaining - pendingRecurring - floor)
    const shortfall = roundMoney(amount - headroom)
    if (shortfall <= 0) return null

    const dipsIntoEarmarks = earmarkedGoals > 0 && amount > roundMoney(baselineRemaining - pendingRecurring - earmarkedGoals)
    const belowTarget = target > 0 && amount > roundMoney(baselineRemaining - pendingRecurring - target)

    let message: string
    if (dipsIntoEarmarks && belowTarget) {
      message = 'This amount dips into your Stability commitment earmarks and leaves your Stability fund below its target.'
    } else if (dipsIntoEarmarks) {
      message = 'This amount dips into your Stability commitment earmarks.'
    } else if (belowTarget) {
      message = baselineRemaining < target ? 'Your Stability fund will remain below its target.' : 'This takes your Stability fund below its target.'
    } else {
      message = 'This amount exceeds your remaining Stability balance.'
    }

    return { bucket, shortfall, message }
  }

  if (bucket === 'Growth') {
    const obligations = roundMoney(pendingRecurring + earmarkedGoals)
    const headroom = roundMoney(baselineRemaining - obligations)
    const shortfall = roundMoney(amount - headroom)
    if (shortfall <= 0) return null

    let message: string
    if (pendingRecurring > 0 && earmarkedGoals > 0) {
      message = 'This amount leaves your Growth bucket short of covering upcoming bills and commitments this cycle.'
    } else if (earmarkedGoals > 0) {
      message = 'This amount dips into your Growth commitment earmarks.'
    } else if (pendingRecurring > 0) {
      message = 'This amount leaves your Growth bucket short of covering upcoming bills this cycle.'
    } else {
      message = 'This amount exceeds your remaining Growth balance.'
    }

    return { bucket, shortfall, message }
  }

  return null
}
