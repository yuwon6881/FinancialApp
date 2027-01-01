import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { InvestmentActivity, InvestmentPortfolio } from '../../types'
import * as api from '../../lib/api'
import { HoldingsTable, PagedActivityTable } from './InvestmentTables'
import { SummaryCards } from './SummaryCards'

vi.mock('../../lib/api', () => ({
  fetchInvestmentActivity: vi.fn(),
  fetchInvestmentCashFlows: vi.fn(),
}))

const portfolio: InvestmentPortfolio = {
  appCurrency: 'USD',
  summary: { growthLedgerBalance: 0, totalValue: 150, marketValue: 150, cashValue: 0, costBasis: 130 },
  accounts: [{ id: 'a1', name: 'Broker', baseCurrency: 'USD', isArchived: false, createdAt: '', updatedAt: '' }],
  instruments: [
    { id: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false },
    { id: 'bnd', symbol: 'BND', name: 'Total Bond ETF', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false },
  ],
  holdings: [
    { accountId: 'a1', accountName: 'Broker', instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 90, latestPriceNative: 100, valueNative: 100, valueApp: 100, unrealisedProfitLossApp: 10, unrealisedPercent: 11.1, fxIncomplete: false },
    { accountId: 'a1', accountName: 'Broker', instrumentId: 'bnd', symbol: 'BND', name: 'Total Bond ETF', type: 'ETF', currency: 'USD', units: 2, averageCostNative: 40, fxIncomplete: false },
  ],
  activity: [], chart: [], cashBalances: [], cashFlows: [],
  activityCount: 1, cashFlowCount: 0, insights: [], warnings: [], marketDataConfigured: true,
  allocation: {
    status: 'NotStarted', appCurrency: 'USD',
    plan: { usEquityTarget: 66, internationalExUsTarget: 10, bondsTarget: 24, watchDrift: 3, alertDrift: 5 },
    assignments: [], sleeves: [], recommendations: [], incompleteReasons: [],
    freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
  },
}

const buy: InvestmentActivity = {
  id: 't1', accountId: 'a1', instrumentId: 'voo', type: 'Buy', tradeDate: '2026-09-02',
  units: 4, unitPrice: 100, cashAmount: 400, fees: 1, taxes: 0, createdAt: '',
}

// The page swaps its holdings table and activity table for grouped lists below the expanded tier.
// The shared matchMedia stub answers from window.innerWidth, so a phone width is set per test.
const originalWidth = window.innerWidth
const setWidth = (width: number) => Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width })

describe('investment lists on a phone', () => {
  beforeEach(() => {
    // The label leaves the year out only while it is the current one.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-09-10T04:00:00Z') })
    setWidth(390)
    vi.mocked(api.fetchInvestmentActivity).mockReset()
    vi.mocked(api.fetchInvestmentActivity).mockResolvedValue({ items: [buy], total: 1, page: 1, pageSize: 10 })
    vi.mocked(api.fetchInvestmentCashFlows).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
  })
  afterEach(() => {
    vi.useRealTimers()
    setWidth(originalWidth)
  })

  it('shows no return percentage when the return is unknown, never 0%', () => {
    const unknownReturn: InvestmentPortfolio = {
      ...portfolio,
      holdings: [{ ...portfolio.holdings[0], unrealisedPercent: undefined }],
    }
    render(<HoldingsTable portfolio={unknownReturn} masked={false} onSelectHolding={vi.fn()} />)

    expect(screen.queryByText(/0.0%/)).toBeNull()
  })

  it('names a missing price, not a missing exchange rate, when that is why an account total is unknown', () => {
    render(<HoldingsTable portfolio={portfolio} masked={false} onSelectHolding={vi.fn()} />)

    expect(screen.queryByText('Exchange rate missing')).toBeNull()
  })

  it('lists holdings as rows that open the fund, without a table or a single-page pager', () => {
    const onSelect = vi.fn()
    render(<HoldingsTable portfolio={portfolio} masked={false} onSelectHolding={onSelect} />)

    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(/Rows per page/)).toBeNull()
    // A fund with no saved price says so instead of showing a blank value.
    expect(screen.getByRole('button', { name: 'BND · Total Bond ETF' }).textContent).toContain('No price yet')
    fireEvent.click(screen.getByRole('button', { name: 'VOO · Vanguard S&P 500 ETF' }))
    expect(onSelect).toHaveBeenCalledWith(portfolio.holdings[0])
  })

  it('keeps the activity filters in a sheet and applies them on Search', async () => {
    render(<PagedActivityTable portfolio={portfolio} masked={false} refreshToken={0} operations={[]} activeSyncId={null} onEdit={vi.fn()} onDelete={vi.fn()} onEditCashFlow={vi.fn()} onDeleteCashFlow={vi.fn()} />)
    await screen.findByText('Buy VOO')

    // No inline filter controls on a phone, only the pill that opens them.
    expect(screen.queryByRole('combobox', { name: 'Filter by type' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /Filters/ }))
    const sheet = await screen.findByRole('dialog', { name: 'Filter activity' })
    fireEvent.click(within(sheet).getByRole('combobox', { name: 'Filter by type' }))
    fireEvent.click(screen.getByRole('option', { name: 'Sell' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'Search' }))

    await waitFor(() => expect(api.fetchInvestmentActivity).toHaveBeenLastCalledWith(
      expect.objectContaining({ type: 'Sell', page: 1 }),
      expect.anything(),
    ))
    expect(screen.getByRole('button', { name: /Filters/ }).textContent).toContain('1')
  })

  it('shows a split as its ratio, never as a missing amount', async () => {
    const split: InvestmentActivity = {
      id: 's1', accountId: 'a1', instrumentId: 'voo', type: 'Split', tradeDate: '2026-09-03',
      units: 0, splitFrom: 1, splitTo: 4, fees: 0, taxes: 0, createdAt: '',
    }
    vi.mocked(api.fetchInvestmentActivity).mockResolvedValue({ items: [split], total: 1, page: 1, pageSize: 10 })
    render(<PagedActivityTable portfolio={portfolio} masked={false} refreshToken={0} operations={[]} activeSyncId={null} onEdit={vi.fn()} onDelete={vi.fn()} onEditCashFlow={vi.fn()} onDeleteCashFlow={vi.fn()} />)

    await screen.findByText('Split VOO')
    expect(screen.getByText('4-for-1 split · no cash moved')).toBeTruthy()
    expect(screen.queryByText('Unavailable')).toBeNull()
  })

  it('edits from the row and deletes from its menu', async () => {
    // A day is named without its year only while that year lasts.
    vi.useFakeTimers({ now: new Date('2026-09-15T04:00:00Z'), toFake: ['Date'] })
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    render(<PagedActivityTable portfolio={portfolio} masked={false} refreshToken={0} operations={[]} activeSyncId={null} onEdit={onEdit} onDelete={onDelete} onEditCashFlow={vi.fn()} onDeleteCashFlow={vi.fn()} />)
    await screen.findByText('Buy VOO')

    expect(screen.getByText('Wed, Sep 2')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit Buy 2026-09-02' }))
    expect(onEdit).toHaveBeenCalledWith(buy)
    fireEvent.click(screen.getByRole('button', { name: 'More actions for Buy 2026-09-02' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    expect(onDelete).toHaveBeenCalledWith(buy)
  })

  // Geometry (trailing edge, never beside a half-empty row) is checked in a real browser by
  // tests/visual/investment-activity-filters.spec.ts; jsdom can only check the structure.
  it('keeps Search and Clear all single-line, together, as the last trailing cell of the filter grid', async () => {
    setWidth(1280)
    render(<PagedActivityTable portfolio={portfolio} masked={false} refreshToken={0} operations={[]} activeSyncId={null} onEdit={vi.fn()} onDelete={vi.fn()} onEditCashFlow={vi.fn()} onDeleteCashFlow={vi.fn()} />)
    await screen.findByText('VOO')

    const searchButton = screen.getByRole('button', { name: 'Search' })
    const clearButton = screen.getByRole('button', { name: 'Clear all' })

    expect(searchButton.className).toContain('whitespace-nowrap')
    expect(searchButton.className).toContain('shrink-0')
    expect(clearButton.className).toContain('whitespace-nowrap')
    expect(clearButton.className).toContain('shrink-0')
    expect(searchButton.parentElement).toBe(clearButton.parentElement)
    const actions = searchButton.parentElement!
    expect(actions.className).toContain('items-center')
    expect(actions.className).toContain('justify-end')
    expect(actions.parentElement?.className).toContain('grid-cols-[repeat(5,minmax(0,1fr))_auto]')
    expect(actions.parentElement?.lastElementChild).toBe(actions)
  })
})

describe('investments hero', () => {
  afterEach(() => setWidth(originalWidth))

  it('shows three figures: the value, the total gain and the latest move', () => {
    const summary = { ...portfolio.summary, netDeposits: 175, dailyChange: 3 }
    const { container } = render(<SummaryCards portfolio={{ ...portfolio, summary }} masked={false} />)
    expect(screen.getByTestId('investment-total').textContent).toBe('$150.00')
    expect([...container.querySelectorAll('dl > div')].map(row => row.textContent)).toEqual(['Total gain-$25.00', 'Latest move+$3.00'])
  })

  it('says a gain is not available, never zero, while a side of it is unknown', () => {
    const { container } = render(<SummaryCards portfolio={portfolio} masked={false} />)
    expect(container.querySelector('dl')?.textContent).toBe('Total gain—Not available yetLatest move—Not available yet')
  })

  it.each([390, 820, 1280])('opens the breakdown in a sheet at %i px', async width => {
    setWidth(width)
    render(<SummaryCards portfolio={portfolio} masked={false} />)
    expect(screen.queryByText('Money in')).toBeNull()
    const trigger = screen.getByRole('button', { name: 'Cost, cash and earnings' })
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog')
    fireEvent.click(trigger)
    const dialog = await screen.findByRole('dialog', { name: 'Portfolio breakdown' })
    expect(within(dialog).getByText('Money in')).toBeTruthy()
    expect(within(dialog).getByText('Earned so far')).toBeTruthy()
    expect(within(dialog).getByText('Available cash')).toBeTruthy()
    expect(within(dialog).getByText('Cost of holdings').nextElementSibling?.textContent).toBe('$130.00')
    // One sentence per group explains it; no help button on any row.
    expect(within(dialog).queryByRole('button', { name: /^What is/ })).toBeNull()
    await waitFor(() => expect(dialog.contains(document.activeElement)).toBe(true))
    expect(screen.queryByRole('tooltip')).toBeNull()
  })

  it('masks every figure, on the card and in the breakdown, in sensitive mode', async () => {
    const summary = {
      ...portfolio.summary, netDeposits: 175, dailyChange: 333, growthContributions: 444, realisedProfitLoss: 555,
      unrealisedProfitLoss: 666, unrealisedPercent: 77.7, netDividends: 888, annualReturn: 0.999,
      currencies: [{ currency: 'SGD', rateToAppCurrency: 0.74, cashValue: 0, marketValue: 501, totalValue: 502, netDeposits: 503, costBasis: 504, unrealisedProfitLoss: 505, unrealisedPercent: 50.6, realisedProfitLoss: 0, netDividends: 0 }],
    }
    const { container } = render(<SummaryCards portfolio={{ ...portfolio, summary }} masked />)
    expect(container.textContent).not.toMatch(/\d/)
    fireEvent.click(screen.getByRole('button', { name: 'Cost, cash and earnings' }))
    const dialog = await screen.findByRole('dialog', { name: 'Portfolio breakdown' })
    // Today's public exchange rate is not a private figure.
    expect(dialog.textContent?.replace('1 SGD = 0.74 USD', '')).not.toMatch(/\d/)
  })
})
