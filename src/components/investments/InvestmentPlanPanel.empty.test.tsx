import { render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { InvestmentAllocationOverview, InvestmentPortfolio } from '../../types'
import { InvestmentPlanPanel } from './InvestmentPlanPanel'

const SHARES = 'a1111111111111111111111111111111'
const BONDS = 'b2222222222222222222222222222222'

const base: InvestmentAllocationOverview = {
  status: 'NotStarted',
  appCurrency: 'MYR',
  plan: {
    groups: [
      { key: SHARES, label: 'Shares', targetPercentage: 70, forecastClass: null },
      { key: BONDS, label: 'Bonds', targetPercentage: 30, forecastClass: null },
    ],
    groupingEnabled: true,
    targetsEnabled: true,
    watchDrift: 3,
    alertDrift: 5,
  },
  assignments: [],
  sleeves: [
    { sleeve: SHARES, label: 'Shares', targetPercentage: 70, value: 0, status: 'NotStarted' },
    { sleeve: BONDS, label: 'Bonds', targetPercentage: 30, value: 0, status: 'NotStarted' },
  ],
  recommendations: [],
  incompleteReasons: [],
  freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  investedValue: 0,
  availableCash: 0,
}

const instruments: InvestmentPortfolio['instruments'] = [
  { id: 'vt', symbol: 'VT', name: 'World shares', type: 'ETF', currency: 'USD', allocationSleeve: SHARES, isCustom: false, isArchived: false },
  { id: 'loose', symbol: 'LOOSE', name: 'Not sorted fund', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false },
]
const holding = (instrumentId: string, symbol: string, valueApp?: number): InvestmentPortfolio['holdings'][number] => ({
  accountId: 'a1', accountName: 'Broker', instrumentId, symbol, name: symbol, type: 'ETF', currency: 'USD',
  units: 1, averageCostNative: 1, valueApp, fxIncomplete: false,
})

// Currency formatting separates the symbol with a no-break space.
const ZERO = /RM\s0\.00/
const basketRow =(label: string) => within(screen.getByRole('list', { name: 'Your mix by group' }))
  .getAllByRole('listitem').find(item => item.textContent?.startsWith(label))!

describe('InvestmentPlanPanel with a known empty basket', () => {
  it('shows a known zero instead of waiting on prices before anything is invested', () => {
    render(<InvestmentPlanPanel allocation={base} holdings={[]} instruments={[]} masked={false} onNavigate={vi.fn()} />)

    expect(basketRow('Shares').textContent).toMatch(ZERO)
    expect(basketRow('Bonds').textContent).toMatch(ZERO)
    expect(screen.queryByText('Waiting on prices')).toBeNull()
    expect(screen.getByText('Nothing invested yet')).toBeTruthy()
  })

  it('still shows each group’s share while one priced holding is not sorted', () => {
    const incomplete: InvestmentAllocationOverview = {
      ...base,
      status: 'Incomplete',
      investedValue: undefined,
      incompleteReasons: ['LOOSE must be assigned to a portfolio group.'],
      sleeves: [
        { sleeve: SHARES, label: 'Shares', targetPercentage: 70, value: 500, status: 'Incomplete' },
        { sleeve: BONDS, label: 'Bonds', targetPercentage: 30, value: 0, status: 'Incomplete' },
      ],
    }
    render(<InvestmentPlanPanel allocation={incomplete} holdings={[holding('vt', 'VT', 500), holding('loose', 'LOOSE', 200)]}
      instruments={instruments} masked={false} onNavigate={vi.fn()} />)

    // 500 of the 700 held; how far that is from the target waits until the rest is sorted.
    expect(basketRow('Shares').textContent).toMatch(/71\.4% ?of 70%/)
    expect(basketRow('Shares').textContent).not.toMatch(/target/)
    expect(basketRow('Bonds').textContent).toMatch(ZERO)
    expect(basketRow('Not sorted yet').textContent).toContain('28.6%')
    expect(screen.queryByText('Waiting on prices')).toBeNull()
    expect(screen.getByText('Sort every holding into a group to compare your mix with your targets.')).toBeTruthy()
  })

  it('shows that assigned zero-value holdings have no mix yet', () => {
    render(<InvestmentPlanPanel allocation={base} holdings={[holding('vt', 'VT', 0)]}
      instruments={instruments} masked={false} onNavigate={vi.fn()} />)
    expect(screen.getByText('No positive value to show in the mix')).toBeTruthy()
  })

  it('still waits on prices when a basket value is unknown', () => {
    const unpriced: InvestmentAllocationOverview = {
      ...base,
      status: 'Incomplete',
      sleeves: [
        { sleeve: SHARES, label: 'Shares', targetPercentage: 70, status: 'Incomplete' },
        { sleeve: BONDS, label: 'Bonds', targetPercentage: 30, value: 0, status: 'Incomplete' },
      ],
    }
    render(<InvestmentPlanPanel allocation={unpriced} holdings={[holding('vt', 'VT')]} instruments={instruments}
      masked={false} onNavigate={vi.fn()} />)

    expect(basketRow('Shares').textContent).toContain('Waiting on prices')
    expect(basketRow('Bonds').textContent).toMatch(ZERO)
    expect(screen.getAllByText('Waiting on prices').length).toBe(2)
  })

  it('does not say Waiting on prices when the only unpriced holding is manual', () => {
    const manualInstruments: InvestmentPortfolio['instruments'] = [
      { id: 'man', symbol: 'PRIV', name: 'Private fund', type: 'MutualFund', currency: 'MYR', allocationSleeve: SHARES, isCustom: true, isArchived: false },
    ]
    const manualOverview: InvestmentAllocationOverview = {
      ...base,
      status: 'Incomplete',
      sleeves: [
        { sleeve: SHARES, label: 'Shares', targetPercentage: 70, status: 'Incomplete' },
        { sleeve: BONDS, label: 'Bonds', targetPercentage: 30, value: 0, status: 'Incomplete' },
      ],
    }
    render(<InvestmentPlanPanel allocation={manualOverview} holdings={[holding('man', 'PRIV')]} instruments={manualInstruments}
      masked={false} onNavigate={vi.fn()} />)

    expect(screen.queryByText('Waiting on prices')).toBeNull()
    expect(screen.getAllByText('No live price (manual)').length).toBe(2)
  })
})
