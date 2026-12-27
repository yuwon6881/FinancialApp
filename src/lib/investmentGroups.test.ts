import { describe, expect, it } from 'vitest'
import type { InvestmentAllocationOverview, InvestmentGroup } from '../types'
import { hasCompleteTargets, investmentGroupColor, MAX_INVESTMENT_GROUPS, renameInvestmentGroup, unsortedHoldings } from './investmentGroups'

const groups: InvestmentGroup[] = [
  { key: 'a', label: 'Shares', targetPercentage: 70, forecastClass: 'USEquity' },
  { key: 'b', label: 'Bonds', targetPercentage: 30, forecastClass: null },
]

describe('renameInvestmentGroup', () => {
  it('changes only the name, so its investments, share and history stay with it', () => {
    const renamed = renameInvestmentGroup(groups, 'b', '  Safe money ')
    expect(renamed).toEqual([groups[0], { ...groups[1], label: 'Safe money' }])
    expect(hasCompleteTargets(renamed)).toBe(true)
  })
})

it('gives every group a plan can hold its own colour', () => {
  const colors = Array.from({ length: MAX_INVESTMENT_GROUPS }, (_, index) => investmentGroupColor(index))
  expect(new Set(colors).size).toBe(MAX_INVESTMENT_GROUPS)
})

describe('unsortedHoldings', () => {
  const overview = {
    plan: { groups, groupingEnabled: true, targetsEnabled: true, watchDrift: 3, alertDrift: 5 },
    assignments: [
      { instrumentId: 'voo', symbol: 'VOO', name: 'VOO', sleeve: 'a', order: 0 },
      { instrumentId: 'gone', symbol: 'GONE', name: 'GONE', sleeve: 'removed', order: 1 },
      { instrumentId: 'loose', symbol: 'LOOSE', name: 'LOOSE', order: 2 },
      { instrumentId: 'watch', symbol: 'WATCH', name: 'WATCH', order: 3 },
    ],
    holdingValues: [{ instrumentId: 'voo' }, { instrumentId: 'gone', value: 5 }, { instrumentId: 'loose', value: 1 }],
  } as unknown as InvestmentAllocationOverview

  it('names what is held outside every current group, not what is only saved', () => {
    expect(unsortedHoldings(overview).map(item => item.symbol)).toEqual(['GONE', 'LOOSE'])
  })

  it('goes by every investment when an older copy does not say what is held', () => {
    expect(unsortedHoldings({ ...overview, holdingValues: undefined }).map(item => item.symbol)).toEqual(['GONE', 'LOOSE', 'WATCH'])
  })
})
