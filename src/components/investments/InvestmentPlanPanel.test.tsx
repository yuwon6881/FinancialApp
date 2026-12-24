import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { InvestmentAllocationOverview, InvestmentPortfolio } from '../../types'
import { InvestmentPlanPanel } from './InvestmentPlanPanel'

const allocation: InvestmentAllocationOverview = {
  status: 'OnTrack',
  appCurrency: 'MYR',
  plan: {
    usEquityTarget: 66,
    internationalExUsTarget: 10,
    bondsTarget: 24,
    watchDrift: 3,
    alertDrift: 5,
  },
  assignments: [],
  sleeves: [
    { sleeve: 'USEquity', label: 'US Equity', targetPercentage: 66, currentPercentage: 66, value: 660, driftPercentagePoints: 0, status: 'OnTrack' },
    { sleeve: 'InternationalExUS', label: 'International ex-US', targetPercentage: 10, currentPercentage: 10, value: 100, driftPercentagePoints: 0, status: 'OnTrack' },
    { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, currentPercentage: 24, value: 240, driftPercentagePoints: 0, status: 'OnTrack' },
  ],
  recommendations: [],
  incompleteReasons: [],
  freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  investedValue: 1000,
  availableCash: 0,
  minimumContribution: 0,
}

const plannedInstruments: InvestmentPortfolio['instruments'] = [
  { id: 'vti', symbol: 'VTI', name: 'US total market', type: 'ETF', currency: 'USD', allocationSleeve: 'USEquity', isCustom: false, isArchived: false },
  { id: 'vxus', symbol: 'VXUS', name: 'International market', type: 'ETF', currency: 'USD', allocationSleeve: 'InternationalExUS', isCustom: false, isArchived: false },
  { id: 'bnd', symbol: 'BND', name: 'US bonds', type: 'ETF', currency: 'USD', allocationSleeve: 'Bonds', isCustom: false, isArchived: false },
]

const usdFx: NonNullable<InvestmentPortfolio['planFxRates']> = [
  { currency: 'USD', rateToAppCurrency: 4.5, asOf: '2026-08-26', source: 'Frankfurter' },
]

describe('InvestmentPlanPanel guidance', () => {
  it('omits the guidance section when every sleeve is within its configured drift', () => {
    render(<InvestmentPlanPanel allocation={allocation} holdings={[]} instruments={[]} reference={{ currency: 'USD', rate: 0.25 }} masked={false} onNavigate={vi.fn()} />)

    expect(screen.getByText('What you hold vs your target')).toBeTruthy()
    expect(screen.queryByText('What to do next')).toBeNull()
  })

  it('uses the same three-card split instead of ordered steps when off target', () => {
    const watch: InvestmentAllocationOverview = {
      ...allocation,
      status: 'Watch',
      recommendations: [
        { priority: 1, kind: 'TopUp', amount: 100, message: 'top up' },
        { priority: 2, kind: 'Buy', sleeve: 'Bonds', amount: 50, message: 'buy' },
        { priority: 3, kind: 'Sell', sleeve: 'USEquity', amount: 20, message: 'sell' },
        { priority: 4, kind: 'TransferBuy', sleeve: 'Bonds', amount: 20, message: 'reinvest' },
      ],
      contributionPlan: {
        amount: 120,
        basis: 'The total needed to restore your target without selling. It includes RM 20.00 of uninvested cash already in your brokerage accounts; the remaining RM 100.00 is new money.',
        cyclesObserved: 1,
        isEstimated: false,
        sleeves: [
          { sleeve: 'USEquity', label: 'US Equity', amount: 0, percentageOfContribution: 0, projectedPercentage: 66, projectedDriftPercentagePoints: 0 },
          { sleeve: 'InternationalExUS', label: 'International ex-US', amount: 20, percentageOfContribution: 16.7, projectedPercentage: 10, projectedDriftPercentagePoints: 0 },
          { sleeve: 'Bonds', label: 'Bonds', amount: 100, percentageOfContribution: 83.3, projectedPercentage: 24, projectedDriftPercentagePoints: 0 },
        ],
      },
    }
    render(<InvestmentPlanPanel allocation={watch} holdings={[]} instruments={[]} reference={{ currency: 'USD', rate: 0.25 }} masked={false} onNavigate={vi.fn()} />)

    expect(screen.queryByText('What to do next')).toBeNull()
    expect(screen.getByRole('button', { name: /Plan money in or out/ })).toBeTruthy()
    expect(screen.queryByText(/routine/)).toBeNull()
    // Sleeve amounts are only revealed once the panel is opened.
    expect(screen.queryByText('RM 100.00')).toBeNull()
  })

  it('keeps incomplete setup guidance available', () => {
    const watch: InvestmentAllocationOverview = {
      ...allocation,
      status: 'Incomplete',
      recommendations: [],
      incompleteReasons: ['Assign VTI to a basket.'],
    }
    render(<InvestmentPlanPanel allocation={watch} holdings={[]} instruments={[]} masked={false} onNavigate={vi.fn()} />)

    expect(screen.getByText('What to do next')).toBeTruthy()
    expect(screen.getByText(/Assign VTI/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Plan a withdrawal/ })).toBeNull()
  })

  it('explains when missing cash exchange rates make cash-aware guidance unavailable', () => {
    render(<InvestmentPlanPanel allocation={{
      ...allocation,
      availableCash: undefined,
      incompleteReasons: ['EUR cash in Broker cannot be valued in MYR.'],
    }} holdings={[]} instruments={[]} masked={false} onNavigate={vi.fn()} />)

    expect(screen.getByText('Why guidance is unavailable')).toBeTruthy()
    expect(screen.getByText(/EUR cash in Broker/)).toBeTruthy()
  })
})

describe('InvestmentPlanPanel contribution split', () => {
  const withPlan: InvestmentAllocationOverview = {
    ...allocation,
    contributionPlan: {
      amount: 1000,
      basis: 'The median of your Growth deposits across 3 completed cycles.',
      cyclesObserved: 3,
      isEstimated: false,
      sleeves: [
        { sleeve: 'USEquity', label: 'US Equity', amount: 660, percentageOfContribution: 66, projectedPercentage: 66, projectedDriftPercentagePoints: 0 },
        { sleeve: 'InternationalExUS', label: 'International ex-US', amount: 100, percentageOfContribution: 10, projectedPercentage: 10, projectedDriftPercentagePoints: 0 },
        { sleeve: 'Bonds', label: 'Bonds', amount: 240, percentageOfContribution: 24, projectedPercentage: 24, projectedDriftPercentagePoints: 0 },
      ],
    },
  }

  it('plans only the entered total and leaves unused broker cash out', () => {
    render(<InvestmentPlanPanel allocation={{ ...withPlan, availableCash: 1500 }} holdings={[]} instruments={plannedInstruments} fxRates={usdFx} masked={false} onNavigate={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Plan money in or out/ }))
    fireEvent.change(screen.getByLabelText('Amount to invest in MYR'), { target: { value: '1000' } })

    expect(screen.getByText(/RM\s+1,000\.00 from spare broker cash/)).toBeTruthy()
    expect(screen.getByText(/RM\s+500\.00 broker cash remaining/)).toBeTruthy()
    expect(screen.queryByText(/new funds required/)).toBeNull()
    expect(screen.getAllByText(/RM\s+660\.00/).length).toBeGreaterThan(1)
  })

  it('shows the precise new funds needed beyond broker cash', () => {
    render(<InvestmentPlanPanel allocation={{ ...withPlan, availableCash: 5.92 }} holdings={[]} instruments={plannedInstruments} fxRates={usdFx} masked={false} onNavigate={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Plan money in or out/ }))
    fireEvent.change(screen.getByLabelText('Amount to invest in MYR'), { target: { value: '1000' } })

    expect(screen.getByText(/RM\s+5\.92 from spare broker cash/)).toBeTruthy()
    expect(screen.getByText(/RM\s+994\.08 new funds required/)).toBeTruthy()
    expect(screen.queryByText(/broker cash remaining/)).toBeNull()
    expect(screen.getAllByText(/RM\s+660\.00/).length).toBeGreaterThan(1)
  })

  it('shows the deposit toggle even when the plan is on track', () => {
    render(<InvestmentPlanPanel allocation={withPlan} holdings={[]} instruments={[]} masked={false} onNavigate={vi.fn()} />)

    // The rebalancing guidance stays hidden; the deposit guide's toggle is visible.
    expect(screen.queryByText('What to do next')).toBeNull()
    expect(screen.getByRole('button', { name: /Plan money in or out/ })).toBeTruthy()
    expect(screen.queryByText(/routine/)).toBeNull()
    // Sleeve amounts and basis text stay hidden until the panel is opened.
    expect(screen.queryByText('RM 660.00')).toBeNull()
    expect(screen.queryByText(/median of your Growth deposits/)).toBeNull()
  })

  it('masks deposit plan sleeve amounts when sensitive values are hidden', () => {
    render(<InvestmentPlanPanel allocation={{ ...withPlan, availableCash: 5.92 }} holdings={[]} instruments={plannedInstruments} fxRates={usdFx} masked onNavigate={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Plan money in or out/ }))
    fireEvent.change(screen.getByLabelText('Amount to invest in MYR'), { target: { value: '1000' } })
    expect(screen.getAllByText('••••').length).toBeGreaterThan(0)
    expect(screen.getByText('•••• from spare broker cash')).toBeTruthy()
    expect(screen.getByText('•••• new funds required')).toBeTruthy()
  })

  it('keeps the planner available and explains incomplete classification', () => {
    render(<InvestmentPlanPanel allocation={allocation} holdings={[]} instruments={[]} masked={false} onNavigate={vi.fn()} />)

    fireEvent.click(screen.getByRole('button', { name: /Plan money in or out/ }))
    expect(screen.getByText('Classify at least one investment into a plan basket first.')).toBeTruthy()
  })
})

describe('InvestmentPlanPanel sleeve holdings', () => {
  const instruments: InvestmentPortfolio['instruments'] = [
    { id: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', allocationSleeve: 'USEquity', isCustom: false, isArchived: false },
    { id: 'other', symbol: 'OTHER', name: 'Unclassified ETF', type: 'ETF', currency: 'USD', isCustom: true, isArchived: false },
  ]
  const holdings: InvestmentPortfolio['holdings'] = [
    { accountId: 'a1', accountName: 'Broker', instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 400, valueApp: 500, unrealisedProfitLossApp: 100, fxIncomplete: false },
    { accountId: 'a1', accountName: 'Broker', instrumentId: 'other', symbol: 'OTHER', name: 'Unclassified ETF', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 20, fxIncomplete: false },
  ]

  it('shows assigned and unassigned funds without inventing missing values', () => {
    render(<InvestmentPlanPanel allocation={allocation} holdings={holdings} instruments={instruments} masked={false} onNavigate={vi.fn()} />)

    expect(screen.getByText('VOO · Vanguard S&P 500 ETF')).toBeTruthy()
    expect(screen.getByText('Not sorted yet')).toBeTruthy()
    expect(screen.getByText('OTHER · Unclassified ETF')).toBeTruthy()
    expect(screen.getByText('Share unavailable')).toBeTruthy()
    expect(screen.getByText('Gain unavailable')).toBeTruthy()
    const disclosures = screen.getAllByText(/See the 1 fund in this basket/)
    expect(disclosures.length).toBe(2)
    // Each basket is a row of one list, with its funds one tap away rather than always open.
    disclosures.forEach(disclosure => expect(disclosure.closest('details')?.open).toBe(false))
    expect(screen.getByRole('list', { name: 'Plan baskets' }).children).toHaveLength(4)
  })
})

describe('InvestmentPlanPanel share rounding', () => {
  const roundableAllocation: InvestmentAllocationOverview = {
    ...allocation,
    sleeves: [
      { sleeve: 'USEquity', label: 'US Equity', targetPercentage: 66, currentPercentage: 75.04, value: 750.4, driftPercentagePoints: 9.04, status: 'Watch' },
      { sleeve: 'InternationalExUS', label: 'International ex-US', targetPercentage: 10, currentPercentage: 10.02, value: 100.2, driftPercentagePoints: 0.02, status: 'OnTrack' },
      { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, currentPercentage: 14.94, value: 149.4, driftPercentagePoints: -9.06, status: 'Watch' },
    ],
  }

  it('visibly adds up to 100.0% when all funds are assigned to plan baskets', () => {
    render(
      <InvestmentPlanPanel
        allocation={roundableAllocation}
        holdings={[]}
        instruments={plannedInstruments}
        masked={false}
        onNavigate={vi.fn()}
      />,
    )

    const basketList = screen.getByRole('list', { name: 'Plan baskets' })
    const rows = basketList.querySelectorAll('li')
    const shares = Array.from(rows).map(row => {
      const match = row.textContent?.match(/(\d+\.\d+)%\s*of\s*\d+%/)
      return match ? parseFloat(match[1]) : Number.NaN
    })

    expect(shares).toEqual([75.1, 10.0, 14.9])
    const sum = shares.reduce((acc, v) => acc + v, 0)
    expect(Math.round(sum * 10) / 10).toBe(100.0)
  })

  it('keeps plain toFixed(1) values unchanged when some funds are unsorted', () => {
    const unsortedHolding: InvestmentPortfolio['holdings'] = [
      {
        accountId: 'a1',
        accountName: 'Broker',
        instrumentId: 'unsorted-1',
        symbol: 'UNSORTED',
        name: 'Unsorted Fund',
        type: 'ETF',
        currency: 'USD',
        units: 1,
        averageCostNative: 50,
        valueApp: 50,
        fxIncomplete: false,
      },
    ]
    const unsortedInstruments: InvestmentPortfolio['instruments'] = [
      {
        id: 'unsorted-1',
        symbol: 'UNSORTED',
        name: 'Unsorted Fund',
        type: 'ETF',
        currency: 'USD',
        isCustom: true,
        isArchived: false,
      },
    ]

    render(
      <InvestmentPlanPanel
        allocation={roundableAllocation}
        holdings={unsortedHolding}
        instruments={unsortedInstruments}
        masked={false}
        onNavigate={vi.fn()}
      />,
    )

    const basketList = screen.getByRole('list', { name: 'Plan baskets' })
    const rows = basketList.querySelectorAll('li')
    const plainShares = Array.from(rows).slice(0, 3).map(row => {
      const match = row.textContent?.match(/(\d+\.\d+)%\s*of\s*\d+%/)
      return match ? parseFloat(match[1]) : Number.NaN
    })

    expect(plainShares).toEqual([75.0, 10.0, 14.9])
  })

  it('keeps full-width planner trigger boundary-stable on active press', () => {
    render(
      <InvestmentPlanPanel
        allocation={allocation}
        holdings={[]}
        instruments={[]}
        masked={false}
        onNavigate={vi.fn()}
      />,
    )

    const plannerTrigger = screen.getByRole('button', { name: /Plan money in or out/ })
    expect(plannerTrigger.className).toContain('active:scale-100')
    expect(plannerTrigger.className).toContain('active:bg-surface-3')
    expect(plannerTrigger.className).toContain('rounded-none')
  })

  it('renders human labels rather than raw allocation or sleeve codes', () => {
    render(
      <InvestmentPlanPanel
        allocation={{
          ...allocation,
          status: 'NotStarted',
          sleeves: [
            { sleeve: 'USEquity', label: 'US shares', targetPercentage: 66, currentPercentage: undefined, value: undefined, status: 'NotStarted' },
            { sleeve: 'InternationalExUS', label: 'Shares outside the US', targetPercentage: 10, currentPercentage: undefined, value: undefined, status: 'NotStarted' },
            { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, currentPercentage: undefined, value: undefined, status: 'NotStarted' },
          ],
          investedValue: 0,
          availableCash: 0,
          minimumContribution: undefined,
        }}
        holdings={[]}
        instruments={[]}
        masked={false}
        onNavigate={vi.fn()}
      />,
    )

    expect(screen.getAllByText('Not started').length).toBeGreaterThan(0)
    expect(screen.getAllByText('US shares').length).toBeGreaterThan(0)
    expect(screen.getByText('Shares outside the US')).toBeTruthy()
    expect(screen.queryByText('NotStarted')).toBeNull()
    expect(screen.queryByText('InternationalExUS')).toBeNull()
  })
})
