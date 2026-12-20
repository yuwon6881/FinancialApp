import { useMemo } from 'react'
import type { SavingsGoal, SavingsGoalFundingBucket, WishlistItem } from '../../types'
import { SAVINGS_GOAL_FUNDING_BUCKETS } from '../../lib/ledgerCategories'
import { orderForFunding, previewRequiredPerCycle, summarizePool, type GoalPoolSummary } from '../../lib/savingsGoals'
import { financialDate } from '../../lib/financialDate'
import { estimateRewardDate, getActiveWishlistItem, orderRewardsForRail } from '../../lib/wishlist'

interface Options {
  wishlist: WishlistItem[]
  savingsGoals: SavingsGoal[]
  rewardsBalance: number
  rewardsTarget: number
  pendingRewardsDeduction: number
  bucketBalances?: Partial<Record<SavingsGoalFundingBucket, number>>
  bucketTargets?: Partial<Record<SavingsGoalFundingBucket, number>>
  pendingBucketDeductions?: Partial<Record<SavingsGoalFundingBucket, number>>
  pastThreeMonthsRewardsAverage: number
  hasRewardsHistory: boolean
  cycleDay: number
  goalTargetInput: string
  editingGoal: SavingsGoal | null
  goalDateInput: string
}

export function useCommitmentsRewardsData(options: Options) {
  const todayKey = financialDate()
  const today = useMemo(() => new Date(`${todayKey}T00:00:00`), [todayKey])
  const poolsByBucket = useMemo(() => {
    const map = new Map<SavingsGoalFundingBucket, GoalPoolSummary>()
    for (const bucket of SAVINGS_GOAL_FUNDING_BUCKETS) {
      const balance = options.bucketBalances?.[bucket] ?? (bucket === 'Rewards' ? options.rewardsBalance : 0)
      const target = options.bucketTargets?.[bucket] ?? (bucket === 'Rewards' ? options.rewardsTarget : 0)
      const pending = options.pendingBucketDeductions?.[bucket] ?? (bucket === 'Rewards' ? options.pendingRewardsDeduction : 0)
      map.set(bucket, summarizePool(options.savingsGoals, balance, target, today, options.cycleDay, pending, bucket))
    }
    return map
  }, [
    options.savingsGoals,
    options.bucketBalances,
    options.bucketTargets,
    options.pendingBucketDeductions,
    options.rewardsBalance,
    options.rewardsTarget,
    options.pendingRewardsDeduction,
    today,
    options.cycleDay,
  ])
  const rewardsPool = poolsByBucket.get('Rewards')!
  const bucketPools = useMemo(() => {
    const activePools = SAVINGS_GOAL_FUNDING_BUCKETS
      .map(bucket => poolsByBucket.get(bucket)!)
      .filter(pool => pool.activeGoals.length > 0)
    return activePools.length > 0 ? activePools : [rewardsPool]
  }, [poolsByBucket, rewardsPool])
  const allCommitmentsPool = useMemo<GoalPoolSummary>(() => {
    const activeGoals = orderForFunding(bucketPools.flatMap(pool => pool.activeGoals))
    const paces = new Map(bucketPools.flatMap(pool => [...pool.paces.entries()]))
    return {
      ...rewardsPool,
      activeGoals,
      paces,
      hasUnfinishedGoals: bucketPools.some(pool => pool.hasUnfinishedGoals),
    }
  }, [bucketPools, rewardsPool])
  const completedGoals = useMemo(
    () => options.savingsGoals.filter(goal => goal.status === 'completed'),
    [options.savingsGoals],
  )
  const goalPacePreview = useMemo(() => previewRequiredPerCycle(
    Number.parseFloat(options.goalTargetInput),
    options.editingGoal?.earmarkedAmount ?? 0,
    options.goalDateInput,
    today,
    options.cycleDay,
    options.editingGoal,
  ), [options.goalTargetInput, options.editingGoal, options.goalDateInput, today, options.cycleDay])
  const claimableBalance = rewardsPool.unassigned
  const freeAfterGoalPace = Math.round((claimableBalance - rewardsPool.outstandingThisCycleTotal) * 100) / 100
  const inflow = options.hasRewardsHistory ? options.pastThreeMonthsRewardsAverage : options.rewardsTarget
  const deficit = Math.max(0, rewardsPool.totalEarmarked + options.pendingRewardsDeduction - options.rewardsBalance)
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
    allCommitmentsPool,
    completedGoals,
    goalPacePreview,
    claimableBalance,
    freeAfterGoalPace,
    activeItem,
    rewardItems,
    affordableCount,
    rewardTimeline,
  }
}
