import { useMemo } from 'react'
import type { SavingsGoal, WishlistItem } from '../../types'
import { previewRequiredPerCycle, summarizePool } from '../../lib/savingsGoals'
import { financialDate } from '../../lib/financialDate'
import { estimateRewardDate, getActiveWishlistItem, orderRewardsForRail } from '../../lib/wishlist'

interface Options {
  wishlist: WishlistItem[]
  savingsGoals: SavingsGoal[]
  rewardsBalance: number
  rewardsTarget: number
  pendingRewardsDeduction: number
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
  const rewardsPool = useMemo(
    () => summarizePool(options.savingsGoals, options.rewardsBalance, options.rewardsTarget, today, options.cycleDay, options.pendingRewardsDeduction, 'Rewards'),
    [options.savingsGoals, options.rewardsBalance, options.rewardsTarget, today, options.cycleDay, options.pendingRewardsDeduction],
  )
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
