import type { TaxReliefCategorySummary, TaxReliefSharedCap } from '../types'

export interface SharedCapGroup {
  cap: TaxReliefSharedCap
  reliefs: TaxReliefCategorySummary[]
  /** What the reliefs inside it can claim together: each stops at its own limit, then all of them at the cap. */
  claimed: number
}

export interface TaxReliefTotals {
  groups: SharedCapGroup[]
  /** The reliefs that count on their own. */
  ungrouped: TaxReliefCategorySummary[]
  claimed: number
  limit: number
}

/** The cap a relief counts towards. A relief put back a moment ago names its own until it has synced. */
export function sharedCapOf(
  relief: { id: string; sharedCapId?: string },
  caps: readonly TaxReliefSharedCap[],
): TaxReliefSharedCap | undefined {
  return caps.find(cap => !cap.isPendingDelete && (cap.categoryIds.includes(relief.id) || cap.id === relief.sharedCapId))
}

/**
 * What a year's reliefs can claim. Reliefs under a shared cap are limited together on top of their
 * own limits, so neither the claimed total nor the total limit counts more than the cap for them.
 */
export function totalTaxRelief(
  reliefs: readonly TaxReliefCategorySummary[],
  caps: readonly TaxReliefSharedCap[],
): TaxReliefTotals {
  const capByRelief = new Map(reliefs.map(relief => [relief.id, sharedCapOf(relief, caps)]))
  const claimedBy = (members: readonly TaxReliefCategorySummary[]) =>
    members.reduce((total, relief) => total + Math.min(relief.confirmedAmount, relief.limit), 0)
  const limitOf = (members: readonly TaxReliefCategorySummary[]) =>
    members.reduce((total, relief) => total + relief.limit, 0)

  const ungrouped = reliefs.filter(relief => !capByRelief.get(relief.id))
  const groups = caps.flatMap(cap => {
    const members = reliefs.filter(relief => capByRelief.get(relief.id) === cap)
    return members.length > 0 ? [{ cap, reliefs: members, claimed: Math.min(cap.limit, claimedBy(members)) }] : []
  })
  return {
    groups,
    ungrouped,
    claimed: groups.reduce((total, group) => total + group.claimed, claimedBy(ungrouped)),
    limit: groups.reduce((total, group) => total + Math.min(group.cap.limit, limitOf(group.reliefs)), limitOf(ungrouped)),
  }
}
