import type { CategorySummary } from '../types'
import { roundMoney } from './money'

/** A bucket's share of income. A plan changed between two salaries gives one that is not whole. */
export const sharePercent = (allocation: number) => `${Number((allocation * 100).toFixed(1))}%`

const clampPercent = (value: number) => Math.max(0, Math.min(1, value))

/**
 * How much of its planned share of income Growth kept. A balance correction is not money saved: an
 * account added with what it already held would otherwise read as the whole plan achieved.
 */
export function calculateGrowthMetric(category: CategorySummary | undefined, pending: number, corrections = 0) {
  const target = category?.target ?? 0
  const kept = (category?.netChange ?? 0) - corrections
  const currentRaw = target > 0 ? kept / target : 0
  const projectedRaw = target > 0 ? (kept - pending) / target : 0
  const currentPct = clampPercent(currentRaw)
  const safePct = clampPercent(projectedRaw)
  return {
    target,
    currentPct,
    pending,
    projectedRemaining: (category?.remaining ?? 0) - pending,
    atRiskPct: pending > 0 ? Math.max(0, currentPct - safePct) : 0,
    safePct,
  }
}

/**
 * How much of what Essentials had to work with is left. That is what it carried over and its share
 * of income, plus whatever else came in on balance: a transfer, a refund, a correction upwards.
 * Money moved out is not counted back in, so a bucket emptied by a transfer still reads as empty.
 */
export function calculateEssentialsMetric(category: CategorySummary | undefined, pending: number) {
  const income = category?.incomeAllocated ?? category?.target ?? 0
  const otherMoves = (category?.netChange ?? 0) - income + (category?.spent ?? 0)
  const totalAvailable = roundMoney((category?.budget ?? 0) + income + Math.max(0, otherMoves))
  const currentPct = totalAvailable > 0 ? clampPercent((category?.remaining ?? 0) / totalAvailable) : 0
  const projectedRemaining = (category?.remaining ?? 0) - pending
  const projectedPct = totalAvailable > 0 ? clampPercent(projectedRemaining / totalAvailable) : currentPct
  return {
    totalAvailable,
    currentPct,
    pending,
    projectedRemaining,
    projectedPct,
    atRiskPct: pending > 0 ? Math.max(0, currentPct - projectedPct) : 0,
  }
}

export function calculateStabilityMetric(
  category: CategorySummary | undefined,
  target: number,
  pending: number,
) {
  const hasTarget = target > 0
  const currentBalance = category?.remaining ?? 0
  const currentPct = hasTarget ? clampPercent(currentBalance / target) : 0
  const projectedBalance = currentBalance - pending
  const projectedPct = hasTarget ? clampPercent(projectedBalance / target) : currentPct
  return {
    hasTarget,
    currentPct,
    pending,
    currentBalance,
    projectedBalance,
    projectedPct,
    atRiskPct: pending > 0 ? Math.max(0, currentPct - projectedPct) : 0,
  }
}

/** Less than this is rounding: each salary is split into whole cents, its planned share is not. */
const SHARE_TOLERANCE = 0.05

/**
 * What each bucket received of its income beside the share the plan gives it. A full Stability fund
 * passes its share on, and a salary can send some of the other shares to Stability to put money
 * back; either way one bucket reads ahead of its plan and another behind it, with nothing on the
 * page to say why. Empty when income was split as planned, or by something other than Stability.
 */
export function incomeShareShifts(categories: readonly CategorySummary[]): Record<string, number> {
  const shifts = categories.map(category => [category.name, roundMoney(category.incomeAllocated - category.target)] as const)
  const stability = shifts.find(([name]) => name === 'Stability')?.[1] ?? 0
  const total = shifts.reduce((sum, [, shift]) => sum + shift, 0)
  if (Math.abs(stability) < SHARE_TOLERANCE || Math.abs(total) >= SHARE_TOLERANCE) return {}
  return Object.fromEntries(shifts.filter(([name, shift]) =>
    Math.abs(shift) >= SHARE_TOLERANCE && (name === 'Stability' || Math.sign(shift) !== Math.sign(stability))))
}
