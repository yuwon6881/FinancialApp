import { roundMoney } from './money'
import type { ActiveRecurringPayment, CategorySummary, SavingsGoal } from '../types'
import { isActiveGoal, pendingRecurringAmount } from './freeRewards'

export type OutflowBucket = 'Essentials' | 'Growth' | 'Stability' | 'Rewards'

export interface BucketWarningContext {
  /** Everything each bucket still owes in bills, earlier cycles included. */
  reservedBills?: Partial<Record<OutflowBucket, number>>
  categories?: readonly Pick<CategorySummary, 'name' | 'remaining'>[]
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
  /** How far what is left falls below everything the bucket still has to cover. */
  shortfall: number
  /** What the bucket has to cover. `target` is the Stability target, and zero for every other bucket. */
  needs: { bills: number; goals: number; target: number }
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
 * Whether an expense or transfer leaves its bucket short of what it still has to cover: unpaid
 * bills and commitment earmarks in any bucket, and the target in Stability. The target and the
 * earmarks are the same money seen two ways, so only the larger of them is held.
 */
export function getBucketOutflowWarning({
  bucket,
  amount,
  context,
  previousBucketDelta = 0,
  settledReserve = 0,
}: BucketOutflowWarningOptions): BucketOutflowWarning | null {
  if (!Number.isFinite(amount) || amount <= 0) return null
  const category = context.categories?.find(c => c.name.toLowerCase() === bucket.toLowerCase())
  if (!category) return null

  const reservedBills = context.reservedBills?.[bucket] ?? pendingRecurringAmount(context.activeRecurringPayments, bucket)
  const bills = roundMoney(Math.max(0, reservedBills - settledReserve))
  const goals = roundMoney((context.savingsGoals ?? []).reduce((sum, goal) =>
    isActiveGoal(goal) && goal.fundingBucket.toLowerCase() === bucket.toLowerCase()
      ? sum + Math.max(0, goal.earmarkedAmount)
      : sum, 0))
  const target = bucket === 'Stability' ? roundMoney(Math.max(0, context.targetStabilityFund ?? 0)) : 0
  const after = roundMoney(category.remaining - previousBucketDelta - amount)
  const shortfall = roundMoney(bills + Math.max(target, goals) - after)
  return shortfall > 0 ? { bucket, shortfall, needs: { bills, goals, target } } : null
}

/** The warning in words. The amount leads, because how short it is decides whether to go ahead. */
export function describeOutflowWarning(
  { bucket, shortfall, needs: { bills, goals, target } }: BucketOutflowWarning,
  money: (value: number) => string,
): { title: string; detail: string } {
  if (bills <= 0 && goals <= 0 && target <= 0) {
    return { title: `${money(shortfall)} more than ${bucket} has left`, detail: 'You can still save it. The bucket will go below zero.' }
  }
  if (target > 0 && target >= goals) {
    // Only what is left once the target gives way reaches the money set aside for goals.
    const reachesGoals = goals > 0 && shortfall > roundMoney(target - goals)
    return {
      title: `${money(shortfall)} below your Stability target`,
      detail: [
        `Your target is ${money(target)}${bills > 0 ? `, and ${money(bills)} in bills still has to come out` : ''}.`,
        reachesGoals ? `This also uses some of the ${money(goals)} set aside for goals.` : '',
        'You can still save it.',
      ].filter(Boolean).join(' '),
    }
  }
  const covers = [bills > 0 ? `${money(bills)} in bills` : '', goals > 0 ? `${money(goals)} set aside for goals` : ''].filter(Boolean)
  return {
    title: `${money(shortfall)} short for ${bills > 0 && goals > 0 ? 'bills and goals' : bills > 0 ? 'bills' : 'goals'}`,
    detail: `${bucket} still has to cover ${covers.join(' and ')}. You can still save it.`,
  }
}
