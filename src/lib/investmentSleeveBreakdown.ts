import type { InvestmentPortfolio } from '../types'
import { sleeveOf, type SleeveIndexEntry } from './investmentAllocation'

type InvestmentHolding = InvestmentPortfolio['holdings'][number]

export type SleeveConstituent = InvestmentHolding & { shareOfSleeve?: number }

/** The holdings of one group, largest first, each with its share of that group. */
export function withGroupShares(
  constituents: readonly InvestmentHolding[],
  groupTotal?: number,
): SleeveConstituent[] {
  // One unpriced holding makes the group's total unknown, and a share of an unknown total is
  // unknown too: dividing by the priced holdings alone would inflate every other share.
  const totalKnown = constituents.every(holding => holding.valueApp !== undefined)
  const holdingsTotal = constituents.reduce((sum, holding) => sum + (holding.valueApp ?? 0), 0)
  const denominator = groupTotal ?? holdingsTotal
  return constituents
    .map(holding => ({
      ...holding,
      shareOfSleeve: !totalKnown || holding.valueApp === undefined || denominator <= 0
        ? undefined
        : holding.valueApp / denominator * 100,
    }))
    .sort((left, right) => (right.valueApp ?? Number.NEGATIVE_INFINITY) - (left.valueApp ?? Number.NEGATIVE_INFINITY))
}

/**
 * Groups holdings into the plan's baskets, keyed by sleeve key — never by label,
 * see the note on `SleeveIndexEntry`. A holding with no value yet keeps an
 * `undefined` share rather than a misleading 0%.
 */
export function breakdownBySleeve(
  holdings: InvestmentHolding[],
  sleeveIndex: Map<string, SleeveIndexEntry>,
): Map<string, SleeveConstituent[]> {
  const grouped = new Map<string, InvestmentHolding[]>()
  holdings.forEach(holding => {
    const { key } = sleeveOf(holding, sleeveIndex)
    grouped.set(key, [...(grouped.get(key) ?? []), holding])
  })

  return new Map([...grouped].map(([key, constituents]) => [key, withGroupShares(constituents)]))
}
