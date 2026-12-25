import type { InvestmentPlan } from '../types'

export type DriftKey = 'watchDrift' | 'alertDrift'

/** Boundaries past thirty points are theoretical, so the scale stops there unless a saved plan
    already sits above it. */
export const driftScaleMax = (saved?: Pick<InvestmentPlan, DriftKey> | null) =>
  Math.max(30, Math.ceil(saved?.watchDrift ?? 0), Math.ceil(saved?.alertDrift ?? 0))

/**
 * Moves one boundary to a whole point. Drifting starts at a point or more and always before Off
 * target, so a handle stops one point short of the other instead of pushing it: the figure nobody
 * touched never changes.
 */
export function changeDrift(plan: InvestmentPlan, key: DriftKey, value: number, max: number): InvestmentPlan {
  if (!Number.isFinite(value)) return plan
  const next = key === 'watchDrift'
    ? Math.max(1, Math.min(Math.ceil(plan.alertDrift) - 1, Math.round(value)))
    : Math.min(max, Math.max(Math.floor(plan.watchDrift) + 1, Math.round(value)))
  // A saved pair less than a point apart leaves this handle nowhere valid to go.
  const isValid = key === 'watchDrift' ? next < plan.alertDrift : next > plan.watchDrift
  return isValid && next !== plan[key] ? { ...plan, [key]: next } : plan
}

/** The handle a press on the scale means: the nearer one, and outside the pair the one on that side. */
export const nearestDriftKey = (value: number, watch: number, alert: number): DriftKey =>
  value <= watch || (value < alert && value - watch < alert - value) ? 'watchDrift' : 'alertDrift'
