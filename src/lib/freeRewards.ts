import type { ActiveRecurringPayment, PendingNotification, SavingsGoal } from '../types'

/**
 * A goal that still holds a claim on the pool. A row queued for deletion has already released its
 * claim optimistically, so it is not one. Defined here rather than in `savingsGoals.ts` because
 * this module is the lower of the two — the other imports it, not the reverse.
 */
export const isActiveGoal = (goal: SavingsGoal): boolean =>
  goal.status === 'active' && !goal.isPendingDelete

/** What open commitments funded from `fundingBucket` hold of that bucket. */
export function bucketEarmarked(goals: readonly SavingsGoal[], fundingBucket: string): number {
  return Math.round(goals.reduce(
    (sum, goal) => isActiveGoal(goal) && goal.fundingBucket === fundingBucket
      ? sum + goal.earmarkedAmount
      : sum,
    0,
  ) * 100) / 100
}

/**
 * What a bucket holds back: open commitments funded from it plus its unsettled bills. The same
 * claims the server's `GetCommittedTotalAsync` counts, so a balance correction checked here is the
 * one the server accepts.
 */
export function getCommittedBreakdown(
  goals: readonly SavingsGoal[],
  pendingBills: number,
  fundingBucket: string,
): { goals: number; bills: number; committed: number } {
  const earmarked = bucketEarmarked(goals, fundingBucket)
  const bills = Math.round(Math.max(0, pendingBills) * 100) / 100
  return {
    goals: earmarked,
    bills,
    committed: Math.round((earmarked + bills) * 100) / 100,
  }
}

/**
 * A bucket split into what is held back and what is free to spend. For Rewards this is the shared
 * calculation behind Today, Wishlist and AI actions: the same balance cannot be spent twice by a
 * goal, a pending bill and a wishlist item.
 */
export function getBucketAvailability(
  balance: number,
  goals: readonly SavingsGoal[],
  pendingBills: number,
  fundingBucket: string,
): { committed: number; freeToSpend: number } {
  const { committed } = getCommittedBreakdown(goals, pendingBills, fundingBucket)
  return {
    committed,
    freeToSpend: Math.round(Math.max(0, balance - committed) * 100) / 100,
  }
}

export interface BucketTiedMoney {
  /** What open commitments funded from the bucket hold. */
  goals: number
  /** Its bills still due, earlier cycles included. */
  bills: number
  /** What is left once both are held back, never below zero. */
  free: number
  /** How far the bucket's balance falls short of what it holds back; zero when it covers it all. */
  short: number
  /** The commitments holding money here, the largest first. */
  commitments: string[]
  /** The same commitments with what each holds, so a long list can be opened to read in full. */
  held: Array<{ name: string; amount: number }>
}

/**
 * How a bucket's balance is tied up, for the Accounts page: what its commitments hold, its bills
 * still due, what is free, and how short the balance is when it cannot cover them. "Free to spend:
 * 0" alone hid a bucket that had already spent money set aside for its commitments.
 */
export function getBucketTiedMoney(
  balance: number,
  goals: readonly SavingsGoal[],
  pendingBills: number,
  fundingBucket: string,
): BucketTiedMoney {
  const { goals: held, bills, committed } = getCommittedBreakdown(goals, pendingBills, fundingBucket)
  const holding = goals
    .filter(goal => isActiveGoal(goal) && goal.fundingBucket === fundingBucket && goal.earmarkedAmount > 0)
    .sort((left, right) => right.earmarkedAmount - left.earmarkedAmount)
  const commitments = holding.map(goal => goal.name)
  const roundedBalance = Math.round(balance * 100) / 100
  return {
    goals: held,
    bills,
    free: Math.round(Math.max(0, roundedBalance - committed) * 100) / 100,
    short: Math.round(Math.max(0, committed - roundedBalance) * 100) / 100,
    commitments,
    held: holding.map(goal => ({ name: goal.name, amount: goal.earmarkedAmount })),
  }
}

/**
 * How far free Rewards money goes towards a reward's price, as a 0–100 percentage, and whether it
 * already covers it. A reward with no usable price (missing, zero or not a number) has no progress
 * to show, so it reports 0% rather than the NaN a bare division would produce, and is never
 * "ready to buy".
 */
export function rewardFundingProgress(freeBalance: number, price: number): { pct: number; canAfford: boolean } {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(freeBalance)) return { pct: 0, canAfford: false }
  return {
    pct: Math.max(0, Math.min(100, (freeBalance / price) * 100)),
    canAfford: freeBalance >= price,
  }
}

export function calculateFreeRewardsBalance(
  rewardsBalance: number,
  goals: readonly SavingsGoal[],
  pendingRewards: number,
): number {
  return getBucketAvailability(rewardsBalance, goals, pendingRewards, 'Rewards').freeToSpend
}

export function pendingRecurringAmount(
  payments: readonly Pick<ActiveRecurringPayment, 'status' | 'amount' | 'remainingAmount' | 'ledgerCategory' | 'isActiveSchedule'>[] | undefined,
  fundingBucket: string,
): number {
  const total = (payments ?? []).reduce((sum, payment) => {
    if (payment.isActiveSchedule === false || (payment.status !== 'Pending' && payment.status !== 'PartiallyPaid')) return sum
    // remainingAmount when the server sent one, else amount — which the API already narrows to the
    // still-owed figure for a part-paid row, so the two agree.
    const outstanding = payment.remainingAmount ?? payment.amount
    if (outstanding == null) return sum
    return payment.ledgerCategory?.toLowerCase() === fundingBucket.toLowerCase()
      ? sum + Math.abs(outstanding)
      : sum
  }, 0)
  return Math.round(total * 100) / 100
}

/**
 * Bills left unpaid in an earlier cycle, which are still owed from the bucket. The current cycle's
 * list stops at its first day, so without these the pool handed arrears back as free money — the
 * server's `GetPendingBucketRecurringAsync` holds them aside, and this keeps the page in step.
 * The due list carries every unresolved occurrence up to today; one already in the current cycle's
 * list is counted there, so it is skipped here by its schedule and date.
 */
export function priorCycleUnpaidAmount(
  dueBills: readonly Pick<PendingNotification, 'recurringPaymentId' | 'billingDate' | 'amount' | 'ledgerCategory' | 'status'>[] | undefined,
  currentCycleBills: readonly Pick<ActiveRecurringPayment, 'recurringPaymentId' | 'dueDate'>[] | undefined,
  fundingBucket: string,
): number {
  const inCurrentCycle = new Set((currentCycleBills ?? []).map(bill => `${bill.recurringPaymentId}|${bill.dueDate.slice(0, 10)}`))
  const total = (dueBills ?? []).reduce((sum, bill) => {
    if (bill.status !== undefined && bill.status !== 'Pending' && bill.status !== 'PartiallyPaid') return sum
    if (bill.ledgerCategory?.toLowerCase() !== fundingBucket.toLowerCase()) return sum
    if (inCurrentCycle.has(`${bill.recurringPaymentId}|${bill.billingDate.slice(0, 10)}`)) return sum
    // The server already narrows a part-paid bill's amount to what is still owed.
    return Number.isFinite(bill.amount) ? sum + Math.abs(bill.amount) : sum
  }, 0)
  return Math.round(total * 100) / 100
}

/**
 * Everything a bucket still owes in bills: this cycle's unsettled occurrences plus arrears from
 * earlier cycles, the same total the server's `GetPendingBucketRecurringAsync` holds aside.
 */
export function pendingBucketBills(
  dashboard: { activeRecurringPayments?: readonly ActiveRecurringPayment[]; pendingNotifications?: readonly PendingNotification[] } | null | undefined,
  fundingBucket: string,
): number {
  return Math.round((
    pendingRecurringAmount(dashboard?.activeRecurringPayments, fundingBucket)
    + priorCycleUnpaidAmount(dashboard?.pendingNotifications, dashboard?.activeRecurringPayments, fundingBucket)
  ) * 100) / 100
}

/**
 * Pending Rewards bills are another claim on the pool until the occurrence is settled — the
 * `pendingRewards` argument above.
 *
 * Matched on `ledgerCategory` alone, case-insensitively, exactly as the server's
 * `SavingsGoalService.GetPendingRewardsRecurringAsync` does. `category` is the ledger category
 * (Food, Social, …) rather than a bucket, so the old fallback to it could only ever match a
 * user-named category that happened to read "Rewards" — money the server would not have held
 * aside, leaving the page reporting less free to spend than the pool actually allows.
 *
 * Lives here beside the balance it feeds rather than in `savingsGoals.ts`, so the eager path can
 * reach it without pulling the whole pacing module onto the critical bundle.
 */
export function pendingRewardsAmount(
  payments: readonly Pick<ActiveRecurringPayment, 'status' | 'amount' | 'remainingAmount' | 'ledgerCategory' | 'isActiveSchedule'>[] | undefined,
): number {
  return pendingRecurringAmount(payments, 'Rewards')
}
