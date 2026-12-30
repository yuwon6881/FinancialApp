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

/** The same context with this cycle's bills in full, so a payment can tell which of them it settles. */
export interface PaymentBucketContext extends BucketWarningContext {
  activeRecurringPayments?: readonly ActiveRecurringPayment[]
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
  /** The open commitments funded from this bucket, the largest earmark first, so the warning can name them. */
  commitments?: string[]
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
  const held = (context.savingsGoals ?? []).filter(goal =>
    isActiveGoal(goal) && goal.fundingBucket.toLowerCase() === bucket.toLowerCase() && goal.earmarkedAmount > 0)
  const goals = roundMoney(held.reduce((sum, goal) => sum + goal.earmarkedAmount, 0))
  const commitments = [...held].sort((left, right) => right.earmarkedAmount - left.earmarkedAmount).map(goal => goal.name)
  const target = bucket === 'Stability' ? roundMoney(Math.max(0, context.targetStabilityFund ?? 0)) : 0
  const after = roundMoney(category.remaining - previousBucketDelta - amount)
  const shortfall = roundMoney(bills + Math.max(target, goals) - after)
  return shortfall > 0 ? { bucket, shortfall, needs: { bills, goals, target }, commitments } : null
}

const OUTFLOW_BUCKETS: readonly OutflowBucket[] = ['Essentials', 'Growth', 'Stability', 'Rewards']

/**
 * The bucket preview for a bill paid early or a loan repaid from the Recurring page: what the bucket
 * has left before and after, and the same shortfall warning the transaction form gives. Paying a bill
 * the bucket already holds back for spends that reserve rather than free money, so `settledBills`
 * names the bills the payment settles and only the rest of it is weighed against the commitments.
 */
export function getPaymentBucketPreview(
  bucket: string | undefined,
  amount: number,
  context: BucketWarningContext | undefined,
  settledBills: Parameters<typeof pendingRecurringAmount>[0] = [],
): { impact: BucketImpact; warning: BucketOutflowWarning | null } | null {
  const outflowBucket = OUTFLOW_BUCKETS.find(candidate => candidate === bucket)
  if (!context || !outflowBucket || !Number.isFinite(amount) || amount <= 0) return null
  const rounded = roundMoney(amount)
  const impact = getBucketImpact({ bucket: outflowBucket, amount: rounded, context })
  if (!impact) return null
  const settledReserve = Math.min(rounded, pendingRecurringAmount(settledBills, outflowBucket))
  return { impact, warning: getBucketOutflowWarning({ bucket: outflowBucket, amount: rounded, context, settledReserve }) }
}

/** "Holiday", "Holiday and Car service", or "Holiday and 2 other commitments". */
export function nameCommitments(names: readonly string[] | undefined): string {
  const named = (names ?? []).map(name => name.trim()).filter(Boolean)
  if (named.length === 0) return 'commitments'
  if (named.length === 1) return named[0]
  if (named.length === 2) return `${named[0]} and ${named[1]}`
  return `${named[0]} and ${named.length - 1} other commitments`
}

/** True when the outflow reaches money set aside for commitments, not only bills or the Stability target. */
export function outflowUsesCommitments({ shortfall, needs: { goals, target } }: BucketOutflowWarning): boolean {
  if (goals <= 0) return false
  // Bills are held first, then the larger of the target and the earmarks. Whatever the shortfall
  // reaches beyond the bills' share and the target's own excess comes out of the commitments.
  const coveredBeforeCommitments = target > goals ? roundMoney(target - goals) : 0
  return shortfall > coveredBeforeCommitments
}

/** The warning in words. The amount leads, because how short it is decides whether to go ahead. */
export function describeOutflowWarning(
  { bucket, shortfall, needs: { bills, goals, target }, commitments }: BucketOutflowWarning,
  money: (value: number) => string,
  /** Set for a transfer that waits for "Move it anyway", so the last sentence says what to do rather than that it can be saved. */
  options: { mustConfirm?: boolean } = {},
): { title: string; detail: string } {
  const goAhead = options.mustConfirm ? 'Tick Move it anyway to go ahead.' : 'You can still save it.'
  const setAside = `${money(goals)} set aside for ${nameCommitments(commitments)}`
  if (bills <= 0 && goals <= 0 && target <= 0) {
    return { title: `${money(shortfall)} more than ${bucket} has left`, detail: `${goAhead} The bucket will go below zero.` }
  }
  if (target > 0 && target >= goals) {
    // Only what is left once the target gives way reaches the money set aside for goals.
    const reachesGoals = goals > 0 && shortfall > roundMoney(target - goals)
    return {
      title: `${money(shortfall)} below your Stability target`,
      detail: [
        `Your target is ${money(target)}${bills > 0 ? `, and ${money(bills)} in bills still has to come out` : ''}.`,
        reachesGoals ? `This also uses some of the ${setAside}.` : '',
        goAhead,
      ].filter(Boolean).join(' '),
    }
  }
  const covers = [bills > 0 ? `${money(bills)} in bills` : '', goals > 0 ? setAside : ''].filter(Boolean)
  return {
    title: `${money(shortfall)} short for ${bills > 0 && goals > 0 ? 'bills and commitments' : bills > 0 ? 'bills' : 'commitments'}`,
    detail: `${bucket} still has to cover ${covers.join(' and ')}. ${goAhead}`,
  }
}

export interface OutflowWarningRow {
  kind: 'target' | 'bills' | 'commitments'
  amount: number
  /** For the commitments row: every commitment holding money in the bucket, the largest first. */
  names?: string[]
}

/**
 * What the bucket still has to cover, as rows the card lays out label beside amount, so a long
 * commitment name or several of them never stretch a sentence across the warning. The amounts are
 * the ones `describeOutflowWarning` names, in the same order.
 */
export function outflowWarningRows({ shortfall, needs: { bills, goals, target }, commitments }: BucketOutflowWarning): OutflowWarningRow[] {
  const names = (commitments ?? []).map(name => name.trim()).filter(Boolean)
  const held: OutflowWarningRow = { kind: 'commitments', amount: goals, names }
  if (target > 0 && target >= goals) {
    const reachesGoals = goals > 0 && shortfall > roundMoney(target - goals)
    return [
      { kind: 'target', amount: target },
      ...(bills > 0 ? [{ kind: 'bills' as const, amount: bills }] : []),
      ...(reachesGoals ? [held] : []),
    ]
  }
  return [
    ...(bills > 0 ? [{ kind: 'bills' as const, amount: bills }] : []),
    ...(goals > 0 ? [held] : []),
  ]
}
