import { describe, expect, it } from 'vitest'
import type { InvestmentPortfolio } from '../types'
import { buildSleeveIndex } from './investmentAllocation'
import { filterHoldings, liveAllocationFilter, matchesAllocationFilter, matchesCashFilter } from './investmentHoldingFilter'

type Holding = InvestmentPortfolio['holdings'][number]

const instruments = [
  { id: 'us', symbol: 'VTI', name: 'US shares', type: 'ETF' as const, currency: 'USD', isCustom: false, isArchived: false, allocationSleeve: 'USEquity' as const },
  { id: 'intl', symbol: 'VXUS', name: 'Shares outside the US', type: 'ETF' as const, currency: 'USD', isCustom: false, isArchived: false, allocationSleeve: 'InternationalExUS' as const },
]

const holding = (instrumentId: string, accountName: string, type: 'ETF' | 'Stock' = 'ETF'): Holding => ({
  accountId: accountName,
  accountName,
  instrumentId,
  symbol: instruments.find(instrument => instrument.id === instrumentId)?.symbol ?? instrumentId,
  name: 'Fund',
  type,
  currency: 'USD',
  units: 1,
  averageCostNative: 10,
  fxIncomplete: false,
})

describe('investment holding allocation filters', () => {
  const index = buildSleeveIndex(instruments)
  const holdings = [holding('us', 'Broker A'), holding('intl', 'Broker B', 'Stock')]

  it('matches the selected sleeve by stable key', () => {
    expect(matchesAllocationFilter(holdings[0], { mode: 'sleeve', key: 'USEquity' }, index)).toBe(true)
    expect(matchesAllocationFilter(holdings[0], { mode: 'sleeve', key: 'InternationalExUS' }, index)).toBe(false)
  })

  it('matches asset, account, and instrument filters without using display labels', () => {
    expect(filterHoldings(holdings, { mode: 'asset', key: 'Stock' }, index)).toEqual([holdings[1]])
    expect(filterHoldings(holdings, { mode: 'account', key: 'Broker A' }, index)).toEqual([holdings[0]])
    expect(filterHoldings(holdings, { mode: 'instrument', key: 'VXUS' }, index)).toEqual([holdings[1]])
    expect(filterHoldings(holdings, { mode: 'currency', key: 'USD' }, index)).toEqual(holdings)
  })

  it('returns all holdings when no slice is selected', () => {
    expect(filterHoldings(holdings, null, index)).toEqual(holdings)
  })

  it('keeps cash only in the slice the chart put it in', () => {
    const cash = { accountId: 'a', accountName: 'Broker A', currency: 'SGD', amount: 50, amountApp: 40 }
    expect(matchesCashFilter(cash, null)).toBe(true)
    expect(matchesCashFilter(cash, { mode: 'account', key: 'Broker A' })).toBe(true)
    expect(matchesCashFilter(cash, { mode: 'account', key: 'Broker B' })).toBe(false)
    expect(matchesCashFilter(cash, { mode: 'currency', key: 'SGD' })).toBe(true)
    expect(matchesCashFilter(cash, { mode: 'sleeve', key: 'USEquity' })).toBe(false)
    expect(matchesCashFilter(cash, { mode: 'sleeve', key: 'Cash' })).toBe(true)
  })
})

describe('liveAllocationFilter', () => {
  const plan = {
    groups: [{ key: 'a1111111111111111111111111111111', label: 'Shares', targetPercentage: 100, forecastClass: null }],
    groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 5,
  }

  it('keeps a slice for a group that still exists, the unsorted slice, and other modes', () => {
    expect(liveAllocationFilter({ mode: 'sleeve', key: 'a1111111111111111111111111111111' }, plan)).toEqual({ mode: 'sleeve', key: 'a1111111111111111111111111111111' })
    expect(liveAllocationFilter({ mode: 'sleeve', key: 'Unassigned' }, plan)).toEqual({ mode: 'sleeve', key: 'Unassigned' })
    expect(liveAllocationFilter({ mode: 'currency', key: 'USD' }, { ...plan, groupingEnabled: false })).toEqual({ mode: 'currency', key: 'USD' })
  })

  it('drops a slice whose group a sync removed or whose grouping was turned off', () => {
    expect(liveAllocationFilter({ mode: 'sleeve', key: 'b2222222222222222222222222222222' }, plan)).toBeNull()
    expect(liveAllocationFilter({ mode: 'sleeve', key: 'a1111111111111111111111111111111' }, { ...plan, groupingEnabled: false })).toBeNull()
  })
})
