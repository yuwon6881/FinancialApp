// The income plan's history, as the server records it in `StabilityPlanRevision`.
//
// A salary is split by the plan in force when it was posted, so editing an older salary re-splits
// it with that plan, not today's. The client previews and projects the same split from the history
// the dashboard sends; these helpers mirror `StabilityPlanRevisionService.At`, `SharesAt` and
// `RedirectAt` and `IncomeSplitPlanner.SharesForPlan`.

import type { IncomePlanRevision } from '../types'
import type { IncomeAllocations } from './incomeSplitProjection'

export interface DatedIncomePlan extends IncomeAllocations {
  stabilityOverflowRedirect: string
  /** The Stability target of the same plan: it caps the split like the shares shape it. */
  stabilityTarget: number
}

type PlanBase = IncomeAllocations & { stabilityOverflowRedirect?: string | null }

/**
 * Mirrors `IncomeSplitPlanner.SharesForPlan`: keeps the Stability share exactly and scales the
 * other three into what is left, the last non-zero share taking the rounding drift.
 */
export function sharesForPlan(
  essentialsAlloc: number,
  growthAlloc: number,
  rewardsAlloc: number,
  planStabilityAlloc: number,
): IncomeAllocations {
  const stability = Math.min(1, Math.max(0, planStabilityAlloc))
  const essentials = Math.max(0, essentialsAlloc)
  const growth = Math.max(0, growthAlloc)
  const rewards = Math.max(0, rewardsAlloc)
  const others = essentials + growth + rewards
  const room = 1 - stability
  if (others <= 0) return { essentialsAlloc: room, growthAlloc: 0, stabilityAlloc: stability, rewardsAlloc: 0 }
  if (Math.abs(others - room) < 1e-12) return { essentialsAlloc: essentials, growthAlloc: growth, stabilityAlloc: stability, rewardsAlloc: rewards }

  const scale = room / others
  let scaledEssentials = essentials * scale
  let scaledGrowth = growth * scale
  const scaledRewards = rewards > 0 ? room - scaledEssentials - scaledGrowth : 0
  if (rewards <= 0) scaledGrowth = growth > 0 ? room - scaledEssentials : 0
  if (rewards <= 0 && growth <= 0) scaledEssentials = room
  return { essentialsAlloc: scaledEssentials, growthAlloc: scaledGrowth, stabilityAlloc: stability, rewardsAlloc: scaledRewards }
}

const timeOf = (value: string | undefined | null) => {
  const parsed = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : undefined
}

/** When the newest recorded plan took effect, or undefined without a history. */
export function newestPlanTime(history: ReadonlyArray<IncomePlanRevision> | undefined): number | undefined {
  return history && history.length > 0 ? timeOf(history[history.length - 1].effectiveAt) : undefined
}

/**
 * The plan a salary posted at `postedAt` is split by, when that is an earlier plan than the newest
 * recorded one. Returns null when the newest plan applies -- the caller's current plan, which also
 * carries settings changes still waiting in the offline queue -- or when there is no history.
 */
export function historicalIncomePlan(
  base: PlanBase,
  history: ReadonlyArray<IncomePlanRevision> | undefined,
  postedAt: number | string | undefined | null,
): DatedIncomePlan | null {
  const at = typeof postedAt === 'number' ? postedAt : timeOf(postedAt)
  const newest = newestPlanTime(history)
  if (!history || at === undefined || newest === undefined || at >= newest) return null

  let revision = history[0]
  for (const candidate of history) {
    const effective = timeOf(candidate.effectiveAt)
    if (effective === undefined || effective > at) break
    revision = candidate
  }
  return {
    ...sharesForPlan(
      revision.essentialsAlloc ?? base.essentialsAlloc,
      revision.growthAlloc ?? base.growthAlloc,
      revision.rewardsAlloc ?? base.rewardsAlloc,
      revision.stabilityAlloc,
    ),
    stabilityOverflowRedirect: revision.stabilityOverflowRedirect ?? base.stabilityOverflowRedirect ?? '',
    stabilityTarget: revision.target,
  }
}

/**
 * The plan the form saves an existing row with. The server keeps an edited row's posting time and
 * splits it by the plan in force then, so the form previews and proposes that plan, not today's.
 */
export function planAtPostingTime<T extends PlanBase>(
  plan: T,
  history: ReadonlyArray<IncomePlanRevision> | undefined,
  postedAt: string | undefined,
): T {
  const historical = historicalIncomePlan(plan, history, postedAt)
  return historical ? { ...plan, ...historical } : plan
}
