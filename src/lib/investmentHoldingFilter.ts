import type { InvestmentPlan, InvestmentPortfolio } from '../types'
import { sleeveOf, UNASSIGNED_SLEEVE_KEY, type SleeveIndexEntry } from './investmentAllocation'
import { getInvestmentGroups, hasActiveGroups } from './investmentGroups'

type Holding = InvestmentPortfolio['holdings'][number]

export const CASH_SLICE_KEY = 'cash:uninvested'

export type AllocationMode = 'sleeve' | 'asset' | 'account' | 'instrument' | 'currency'
/** A chosen slice of the allocation chart. `key` is always a stable key, never a label. */
export type AllocationFilter = { mode: AllocationMode; key: string } | null

/**
 * The single definition of "this holding belongs to that slice". The allocation
 * chart and the holdings table both read it, so a slice can never highlight one
 * set of funds while the table lists another.
 */
export function matchesAllocationFilter(
  holding: Holding,
  filter: AllocationFilter,
  sleeveIndex: Map<string, SleeveIndexEntry>,
): boolean {
  if (!filter) return true
  switch (filter.mode) {
    case 'sleeve': return sleeveOf(holding, sleeveIndex).key === filter.key
    case 'asset': return holding.type === filter.key
    case 'instrument': return holding.symbol === filter.key
    case 'account': return holding.accountName === filter.key
    case 'currency': return holding.currency === filter.key
  }
}

export function filterHoldings(
  holdings: Holding[],
  filter: AllocationFilter,
  sleeveIndex: Map<string, SleeveIndexEntry>,
): Holding[] {
  return holdings.filter(holding => matchesAllocationFilter(holding, filter, sleeveIndex))
}

type CashBalance = InvestmentPortfolio['cashBalances'][number]

/**
 * Cash's counterpart to `matchesAllocationFilter`, using the keys the allocation chart gives cash
 * slices: the account name, the currency, or the single "Cash" slice in every other mode. Without
 * it a filtered table kept listing every account's cash under a heading that named one slice.
 */
export function matchesCashFilter(balance: CashBalance, filter: AllocationFilter): boolean {
  if (!filter) return true
  switch (filter.mode) {
    case 'account': return balance.accountName === filter.key
    case 'currency': return balance.currency === filter.key
    default: return filter.key === CASH_SLICE_KEY || filter.key === 'Cash'
  }
}

/**
 * The filter as it applies to the current plan. A group slice stays chosen only while that group
 * exists: a sync that removes it, or turns grouping off, would otherwise leave the table filtered
 * on a group nothing can belong to and showing no holdings.
 */
export function liveAllocationFilter(filter: AllocationFilter, plan: InvestmentPlan): AllocationFilter {
  if (filter?.key === CASH_SLICE_KEY) return filter
  if (filter?.mode !== 'sleeve') return filter
  if (!hasActiveGroups(plan)) return null
  return filter.key === UNASSIGNED_SLEEVE_KEY || getInvestmentGroups(plan).some(group => group.key === filter.key)
    ? filter
    : null
}
