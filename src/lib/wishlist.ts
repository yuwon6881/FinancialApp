// Shared wishlist selectors. The "active" (hero) item selection was duplicated
// verbatim between DashboardView and WishlistView.

import type { WishlistItem } from '../types'
import { priorityRank, type GoalPace } from './savingsGoals'
import { getCycleRangeDates, getCycleYearAndMonthForDate } from './cycle'

type ForecastGoal = Pick<GoalPace, 'remaining' | 'outstandingThisCycle' | 'cyclesRemaining'>

// Mirrors WishlistForecaster.ProjectRewardDate (parity/reward-forecast.cases.json). Money arrives at
// each cycle start, and today's cycle is already paid, so a reward becomes affordable on a cycle
// start rather than partway through one. Each cycle's income first covers what the unfinished
// commitments still need that cycle (this cycle's unpaid share up front, later shares repriced
// from the cents still owed), and any deficit rides in `remaining`. Once every commitment is
// funded the date jumps straight to the covering cycle, so far-off estimates stay cheap.
export function estimateRewardDate(
  today: Date,
  cycleDay: number,
  remaining: number,
  income: number,
  goals: ForecastGoal[] = [],
): { days: number; cycles: number; targetDate: Date } | null {
  const inflow = Math.round(income * 100)
  if (remaining <= 0 || !(inflow > 0)) return null
  const plans = goals.map(goal => {
    const left = Math.max(0, Math.round(goal.remaining * 100))
    const due = Math.min(left, Math.max(0, Math.round(goal.outstandingThisCycle * 100)))
    return { left: left - due, due, cycles: goal.cyclesRemaining }
  })
  let needed = Math.round(remaining * 100) + plans.reduce((sum, plan) => sum + plan.due, 0)
  let cycles = 0
  while (needed > 0) {
    cycles++
    if (cycles > MAX_FORECAST_CYCLES) return null
    if (plans.every(plan => plan.left <= 0)) {
      cycles += Math.ceil(needed / inflow) - 1
      break
    }
    for (const plan of plans) {
      if (plan.left <= 0) continue
      const due = Math.min(plan.left, Math.ceil(plan.left / Math.max(1, plan.cycles - cycles)))
      needed += due
      plan.left -= due
    }
    needed -= inflow
  }

  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const current = getCycleYearAndMonthForDate(start, cycleDay)
  const monthOffset = current.monthIndex - 1 + cycles
  const year = current.year + Math.floor(monthOffset / 12)
  if (year > 9999) return null
  const targetDate = getCycleRangeDates(year, (monthOffset % 12) + 1, cycleDay).start
  const days = Math.round((targetDate.getTime() - start.getTime()) / 86_400_000)
  return { days, cycles, targetDate }
}

// Past the supported calendar (year 9999) from any start date.
const MAX_FORECAST_CYCLES = 12 * 10_000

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
