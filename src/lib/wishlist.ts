// Shared wishlist selectors. The "active" (hero) item selection was duplicated
// verbatim between DashboardView and WishlistView.

import type { WishlistItem } from '../types'
import { priorityRank, type GoalPace } from './savingsGoals'

type ForecastGoal = Pick<GoalPace, 'remaining' | 'outstandingThisCycle' | 'cyclesRemaining'>

// Reserve this cycle's unpaid share first. Reprice later shares from the cents still
// needed, then jump directly to the purchase date once all known targets are covered.
export function estimateRewardDate(today: Date, remaining: number, income: number, goals: ForecastGoal[] = []) {
  if (remaining <= 0 || !(income > 0)) return null
  const plans = goals.map(goal => ({
    left: Math.round(goal.remaining * 100),
    due: Math.round(goal.outstandingThisCycle * 100),
    cycles: goal.cyclesRemaining,
  }))
  let needed = Math.round(remaining * 100)
  const inflow = income * 100
  let elapsed = 0
  while (plans.some(plan => plan.left > 0)) {
    if (elapsed > (10000 - today.getFullYear()) * 366) return null
    for (const plan of plans) {
      const due = elapsed === 0 ? plan.due : Math.ceil(plan.left / Math.max(1, plan.cycles))
      needed += due
      plan.left -= due
      plan.cycles--
    }
    if (needed <= inflow) break
    needed -= inflow
    elapsed += 30
  }
  const days = elapsed + Math.max(1, Math.ceil(needed * 30 / inflow - 1e-9))
  const targetDate = new Date(today)
  targetDate.setDate(targetDate.getDate() + days)
  const year = targetDate.getFullYear()
  return year >= 1 && year <= 9999 ? { days, targetDate } : null
}

/**
 * The wishlist item to feature as the current goal: the explicitly-active,
 * not-yet-purchased item if one exists, otherwise the most recently created
 * unpurchased item. Returns `undefined` when there are no unpurchased items.
 */
export function getActiveWishlistItem(wishlist: WishlistItem[]): WishlistItem | undefined {
  return (
    wishlist.find(w => w.isActive && !w.isPurchased) ||
    wishlist
      .filter(w => !w.isPurchased)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())[0]
  )
}

/**
 * Reading order for the rewards row: the focused item first, then by priority, then oldest first.
 *
 * Leftmost is the position the eye lands on, so it belongs to whatever the user is actually saving
 * toward. Everything after it is ranked the same way commitments are, which is why the row needs no
 * separate "up next" list — one ordered strip says it all.
 */
export function orderRewardsForRail(
  wishlist: WishlistItem[],
  focused: WishlistItem | undefined,
): WishlistItem[] {
  return wishlist
    .filter(item => !item.isPurchased)
    .sort((left, right) => {
      if (focused) {
        if (left.id === focused.id) return -1
        if (right.id === focused.id) return 1
      }
      const byPriority = priorityRank(left.priority) - priorityRank(right.priority)
      if (byPriority !== 0) return byPriority
      const byCreated = new Date(left.createdAt).getTime() - new Date(right.createdAt).getTime()
      if (byCreated !== 0) return byCreated
      return left.id - right.id
    })
}
