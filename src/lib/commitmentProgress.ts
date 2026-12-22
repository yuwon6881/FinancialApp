// What one commitment's bar and captions say, kept out of React so the arithmetic is testable.

import type { SavingsGoal } from '../types'
import { goalProgressPercent, parseGoalDate, type GoalPace, type GoalPoolSummary } from './savingsGoals'

const cents = (value: number) => Math.round(value * 100) / 100

export interface CommitmentParts {
  /** Set aside before this cycle began. */
  before: number
  /** Set aside during this cycle. */
  thisCycle: number
  /** Still asked for this cycle. */
  dueNow: number
  /** Left for later cycles. */
  later: number
}

/** Splits a commitment's target into the four parts its bar draws. They always add up to the target. */
export function commitmentParts(goal: Pick<SavingsGoal, 'targetAmount' | 'earmarkedAmount'>, pace: GoalPace): CommitmentParts {
  const target = Math.max(0, goal.targetAmount)
  const saved = Math.min(target, Math.max(0, goal.earmarkedAmount))
  // A release can leave more recorded for the cycle than the commitment still holds.
  const thisCycle = Math.min(saved, Math.max(0, pace.fundedThisCycle))
  const dueNow = Math.min(cents(target - saved), Math.max(0, pace.outstandingThisCycle))
  return {
    before: cents(saved - thisCycle),
    thisCycle: cents(thisCycle),
    dueNow: cents(dueNow),
    later: cents(target - saved - dueNow),
  }
}

/** "Sep 15, 2026", read as a local calendar date. */
export function formatCommitmentDate(value: string): string {
  return parseGoalDate(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

/** The deadline and how much of it is left, e.g. "by Sep 15, 2026 · 3 cycles left". */
export function describeDeadline(goal: Pick<SavingsGoal, 'targetDate'>, pace: GoalPace): string {
  const date = formatCommitmentDate(goal.targetDate)
  if (pace.isFunded) return `for ${date}`
  if (pace.isOverdue) return `was due ${date}`
  return `by ${date} · ${pace.cyclesRemaining <= 1 ? 'last cycle' : `${pace.cyclesRemaining} cycles left`}`
}

export interface CommitmentsCycleSummary {
  /** What every active commitment asks for this cycle. */
  required: number
  /** How much of that is in. Extra money on one commitment does not cover another's share. */
  covered: number
  outstanding: number
  percent: number
  /** Everything set aside, across buckets. */
  held: number
  activeCount: number
  /** Soonest deadline first, across buckets. */
  upcoming: { goal: SavingsGoal; pace: GoalPace }[]
}

/** One cycle read across every bucket; each bucket's own figures stay in its pool. */
export function summarizeCommitmentsCycle(pools: readonly GoalPoolSummary[]): CommitmentsCycleSummary {
  const total = (pick: (pool: GoalPoolSummary) => number) => cents(pools.reduce((sum, pool) => sum + pick(pool), 0))
  const required = total(pool => pool.requiredPerCycleTotal)
  const outstanding = total(pool => pool.outstandingThisCycleTotal)
  const upcoming = pools
    .flatMap(pool => pool.activeGoals.map(goal => ({ goal, pace: pool.paces.get(goal.id) })))
    .filter((entry): entry is { goal: SavingsGoal; pace: GoalPace } => entry.pace !== undefined)
    .sort((left, right) => left.goal.targetDate.localeCompare(right.goal.targetDate) || left.goal.id - right.goal.id)
  return {
    required,
    covered: cents(Math.max(0, required - outstanding)),
    outstanding,
    percent: outstanding <= 0 ? 100 : goalProgressPercent(required, outstanding),
    held: total(pool => pool.totalEarmarked),
    activeCount: upcoming.length,
    upcoming,
  }
}
