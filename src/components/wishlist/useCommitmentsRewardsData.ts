import { useMemo } from 'react'
import type { SavingsGoal, SavingsGoalFundingBucket, WishlistItem } from '../../types'
import { SAVINGS_GOAL_FUNDING_BUCKETS } from '../../lib/ledgerCategories'
import { summarizeCommitmentsCycle } from '../../lib/commitmentProgress'
import { summarizePool, type GoalPoolSummary } from '../../lib/savingsGoals'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { estimateRewardDate, getActiveWishlistItem, orderRewardsForRail } from '../../lib/wishlist'

interface Options {
  wishlist: WishlistItem[]
  savingsGoals: SavingsGoal[]
  rewardsBalance: number
  rewardsTarget: number
  pendingRewardsDeduction: number
  bucketBalances: Record<SavingsGoalFundingBucket, number>
  pendingBucketDeductions: Record<SavingsGoalFundingBucket, number>
  pastThreeMonthsRewardsAverage: number
  hasRewardsHistory: boolean
  cycleDay: number
}

export function useCommitmentsRewardsData(options: Options) {
  const today = useFinancialToday()
  const todayKey = formatDateForApi(today)
  const poolsByBucket = useMemo(() => {
    const map = new Map<SavingsGoalFundingBucket, GoalPoolSummary>()
    for (const bucket of SAVINGS_GOAL_FUNDING_BUCKETS) {
      map.set(bucket, summarizePool(
        options.savingsGoals,
        options.bucketBalances[bucket],
        today,
        options.cycleDay,
        options.pendingBucketDeductions[bucket],
        bucket,
      ))
    }
    return map
  }, [
    options.savingsGoals,
    options.bucketBalances,
    options.pendingBucketDeductions,
    today,
    options.cycleDay,
  ])
  const rewardsPool = poolsByBucket.get('Rewards')!
  const bucketPools = useMemo(
    () => SAVINGS_GOAL_FUNDING_BUCKETS.map(bucket => poolsByBucket.get(bucket)!).filter(pool => pool.activeGoals.length > 0),
    [poolsByBucket],
  )
  const commitmentsCycle = useMemo(() => summarizeCommitmentsCycle(bucketPools), [bucketPools])
  const completedGoals = useMemo(
    // Most recently finished first.
    () => options.savingsGoals.filter(goal => goal.status === 'completed')
      .sort((left, right) => (right.completedAt ?? '').localeCompare(left.completedAt ?? '') || right.id - left.id),
    [options.savingsGoals],
  )
  const claimableBalance = rewardsPool.unassigned
  const freeAfterGoalPace = Math.round((claimableBalance - rewardsPool.outstandingThisCycleTotal) * 100) / 100
  const inflow = options.hasRewardsHistory ? options.pastThreeMonthsRewardsAverage : options.rewardsTarget
  // Everything claimed past the balance, bills on their own included: the first money in goes there
  // before it can count towards a reward. The server's `CoverageDeficit` is the same figure.
  const deficit = Math.max(0, Math.round(
    (rewardsPool.totalEarmarked + rewardsPool.billsReserved - rewardsPool.ledgerBalance) * 100) / 100)
  const activeItem = useMemo(() => getActiveWishlistItem(options.wishlist), [options.wishlist])
  const rewardItems = useMemo(() => orderRewardsForRail(options.wishlist, activeItem), [options.wishlist, activeItem])
  // Counted against what is safe to spend, not everything free: a reward that would take this
  // cycle's commitment money is claimable, but it is not ready.
  const affordableCount = useMemo(
    () => rewardItems.filter(item => Math.max(0, freeAfterGoalPace) >= item.price).length,
    [rewardItems, freeAfterGoalPace],
  )

  const rewardTimeline = (itemPrice: number) => {
    const remaining = itemPrice - claimableBalance
    if (remaining <= 0) return 'Available now'
    const estimate = estimateRewardDate(today, options.cycleDay, remaining + deficit, inflow, [...rewardsPool.paces.values()])
    if (!estimate) return 'No estimate available'
    const { days, targetDate } = estimate
    const date = targetDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    return days < 30 ? `about ${days} days (${date})` : `about ${(days / 30).toFixed(1)} months (${date})`
  }

  return {
    todayKey,
    rewardsPool,
    poolsByBucket,
    bucketPools,
    commitmentsCycle,
    completedGoals,
    claimableBalance,
    freeAfterGoalPace,
    activeItem,
    rewardItems,
    affordableCount,
    rewardTimeline,
  }
}
