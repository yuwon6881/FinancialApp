import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { InvestmentPortfolio } from '../../types'
import { AllocationChart } from './AllocationChart'
import { HoldingsTable } from './InvestmentTables'

const portfolio: InvestmentPortfolio = {
  appCurrency: 'USD',
  summary: { growthLedgerBalance: 0 },
  accounts: [{ id: 'account-1', name: 'Broker', baseCurrency: 'USD', isArchived: false, createdAt: '', updatedAt: '' }],
  instruments: [
    { id: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', allocationSleeve: 'USEquity', isCustom: false, isArchived: false },
    { id: 'other', symbol: 'OTHER', name: 'Other ETF', type: 'ETF', currency: 'USD', isCustom: true, isArchived: false },
  ],
  holdings: [
    { accountId: 'account-1', accountName: 'Broker', instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 90, valueNative: 100, valueApp: 100, fxIncomplete: false },
    { accountId: 'account-1', accountName: 'Broker', instrumentId: 'other', symbol: 'OTHER', name: 'Other ETF', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 40, valueNative: 50, valueApp: 50, fxIncomplete: false },
  ],
  activity: [], chart: [], cashBalances: [], cashFlows: [],
  activityCount: 0, cashFlowCount: 0, insights: [], warnings: [], marketDataConfigured: false,
  allocation: {
    status: 'Incomplete', appCurrency: 'USD',
    plan: { usEquityTarget: 66, internationalExUsTarget: 10, bondsTarget: 24, watchDrift: 3, alertDrift: 5 },
    assignments: [],
    sleeves: [
      { sleeve: 'USEquity', label: 'US Equity', targetPercentage: 66, status: 'Incomplete' },
      { sleeve: 'InternationalExUS', label: 'International ex-US', targetPercentage: 10, status: 'Incomplete' },
      { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, status: 'Incomplete' },
    ],
    recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
    availableCash: 0,
  },
}

describe('investment sleeve allocation view', () => {
  it('uses sleeves as the primary chart lens and emits a sleeve filter', () => {
    const onSelect = vi.fn()
    render(<AllocationChart portfolio={portfolio} masked={false} selected={null} onSelect={onSelect} />)

    expect(screen.getByRole('combobox', { name: 'Group by' }).textContent).toContain('Basket in your plan')
    const chart = screen.getByRole('group', { name: /US shares 66\.7%, Not sorted yet 33\.3%/ })
    fireEvent.keyDown(within(chart).getByRole('button', { name: /US shares:/ }), { key: 'Enter' })
    expect(onSelect).toHaveBeenCalledWith({ mode: 'sleeve', key: 'USEquity' })
  })

  it('filters the holdings table with the same sleeve lookup', () => {
    render(<HoldingsTable portfolio={portfolio} masked={false} filter={{ mode: 'sleeve', key: 'USEquity' }} onSelectHolding={vi.fn()} />)

    expect(screen.getAllByText(/Vanguard S&P 500 ETF/).length).toBeGreaterThan(0)
    expect(screen.queryByText('Other ETF')).toBeNull()
    const table = screen.getByRole('table')
    expect(table.className).toContain('table-fixed')
    expect(table.className).not.toContain('min-w-')
    expect(table.parentElement?.className).toContain('overflow-x-hidden')
    // Seven columns whose widths total 100%: the table never scrolls sideways, so every column has
    // to be wide enough to hold a currency figure with its cell padding intact.
    const columns = [...table.querySelectorAll('col')]
    expect(columns).toHaveLength(7)
    const widths = columns.map(column => Number(/w-\[(\d+)%\]/.exec(column.className)?.[1]))
    expect(widths.every(Number.isFinite)).toBe(true)
    expect(widths.reduce((sum, width) => sum + width, 0)).toBe(100)
  })
})
