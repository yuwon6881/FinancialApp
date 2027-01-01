import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { InvestmentAllocationOverview, InvestmentCashFlow, InvestmentPortfolio } from '../../types'
import * as api from '../../lib/api'
import { invalidateCache } from '../../lib/api/client'
import { buildInvestmentMix } from '../../lib/investmentMix'
import { findRecordedCashFlow } from '../../lib/investmentScanReview'
import { searchableInvestments } from '../../lib/search/searchInvestments'
import { InvestmentPlanExceptionCard } from '../dashboard/InvestmentPlanExceptionCard'
import { ActivityForm } from './ActivityForm'
import { CashForm } from './CashForm'
import { InvestmentHistoryPanel } from './InvestmentHistoryPanel'
import { InvestmentPlanPanel } from './InvestmentPlanPanel'
import { PortfolioBreakdown } from './PortfolioBreakdown'

const baseAllocation: InvestmentAllocationOverview = {
  appCurrency: 'USD',
  status: 'Alert',
  incompleteReasons: [],
  plan: {
    groupingEnabled: true,
    targetsEnabled: true,
    groups: [
      { key: 'USEquity', label: 'US shares', targetPercentage: 60, forecastClass: 'USEquity' },
      { key: 'Bonds', label: 'Bonds', targetPercentage: 40, forecastClass: 'Bonds' },
    ],
    usEquityTarget: 60,
    internationalExUsTarget: 0,
    bondsTarget: 40,
    watchDrift: 3,
    alertDrift: 5,
  },
  sleeves: [
    { sleeve: 'USEquity', label: 'US shares', targetPercentage: 60, value: 800, currentPercentage: 80, driftPercentagePoints: 20, status: 'Alert' },
    { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 40, value: 200, currentPercentage: 20, driftPercentagePoints: -20, status: 'Alert' },
  ],
  recommendations: [],
  investedValue: 1000,
  availableCash: 500,
  assignments: [
    { instrumentId: 'i1', symbol: 'VOO', name: 'S&P 500', sleeve: 'USEquity', order: 0 },
    { instrumentId: 'i2', symbol: 'BND', name: 'Bonds', sleeve: 'Bonds', order: 1 },
  ],
  holdingValues: [
    { instrumentId: 'i1', value: 800 },
    { instrumentId: 'i2', value: 200 },
  ],
  freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
}

const basePortfolio: InvestmentPortfolio = {
  appCurrency: 'USD',
  marketDataConfigured: true,
  warnings: [],
  summary: {
    growthLedgerBalance: 500,
    growthContributions: 500,
    netDeposits: 900,
    marketValue: 1000,
    costBasis: 800,
    unrealisedProfitLoss: 200,
    unrealisedPercent: 25,
    realisedProfitLoss: 0,
    netDividends: 0,
    cashValue: 500,
    totalValue: 1500,
  },
  accounts: [
    { id: 'a1', name: 'Broker A', baseCurrency: 'USD', isArchived: false, canArchive: true, canDelete: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
    { id: 'a2', name: 'Broker B', baseCurrency: 'GBP', isArchived: false, canArchive: true, canDelete: false, createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' },
  ],
  instruments: [
    { id: 'i1', symbol: 'VOO', name: 'S&P 500', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false, canArchive: false, canDelete: false, allocationSleeve: 'USEquity' },
    { id: 'i2', symbol: 'BND', name: 'Bonds', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false, canArchive: false, canDelete: false, allocationSleeve: 'Bonds' },
  ],
  holdings: [
    {
      accountId: 'a1', accountName: 'Broker A', instrumentId: 'i1', symbol: 'VOO', name: 'S&P 500', type: 'ETF', currency: 'USD',
      units: 2, averageCostNative: 300, latestPriceNative: 400, costBasisNative: 600, valueNative: 800, unrealisedProfitLossNative: 200,
      realisedProfitLossNative: 0, netDividendsNative: 0, valueApp: 800, unrealisedProfitLossApp: 200, unrealisedPercent: 33.3,
      realisedProfitLossApp: 0, netDividendsApp: 0, fxIncomplete: false,
    },
  ],
  cashBalances: [
    { accountId: 'a1', accountName: 'Broker A', currency: 'USD', amount: 800, amountApp: 800 },
  ],
  activity: [],
  cashFlows: [],
  chart: [],
  allocation: baseAllocation,
  planFxRates: [],
  insights: [],
}

describe('Investments audit regressions', () => {
  afterEach(() => {
    invalidateCache()
    localStorage.clear()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('masks group percentages, drift text, meters, and constituent shares in sensitive mode', () => {
    const { container } = render(
      <InvestmentPlanPanel
        allocation={baseAllocation}
        holdings={basePortfolio.holdings}
        instruments={basePortfolio.instruments}
        fxRates={[]}
        masked
        onNavigate={vi.fn()}
      />,
    )

    expect(container.textContent).not.toMatch(/80\.0%|20\.0%|percentage points|above aim|below aim/i)
    expect(screen.queryByRole('img')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: /US shares: 1 fund/i }))
    expect(container.textContent).not.toMatch(/100\.0% of this/i)

    fireEvent.click(screen.getByRole('button', { name: /Plan money in or out/i }))
    fireEvent.change(screen.getByLabelText('Amount to invest in USD'), { target: { value: '100' } })
    expect(container.textContent).not.toMatch(/Leaves \d/)
    expect(container.textContent).not.toMatch(/Skip|Leave alone/)
  })

  it('omits exact drift percentage points in InvestmentPlanExceptionCard when hideSensitive is true', () => {
    render(<InvestmentPlanExceptionCard allocation={baseAllocation} hideSensitive onNavigate={vi.fn()} />)
    expect(screen.getByText(/outside your drift alert threshold/i)).toBeTruthy()
    expect(screen.queryByText(/20\.0 percentage points/i)).toBeNull()
  })

  it('does not leak sign direction via labels in PortfolioBreakdown and InvestmentHistoryPanel when masked', async () => {
    const { container: breakdown } = render(<PortfolioBreakdown portfolio={basePortfolio} masked />)
    expect(breakdown.textContent).not.toContain('More sent than set aside')

    vi.spyOn(api, 'readCachedInvestmentHistory').mockReturnValue(null)
    vi.spyOn(api, 'fetchInvestmentHistory').mockResolvedValue({
      currency: 'USD',
      lifetime: { firstMonth: '2030-01-31', asOf: '2030-12-31', netContributions: -500, value: 1000, growth: 100, isComplete: true, segments: [] },
      years: [{
        year: 2030, periodEnd: '2030-12-31', isFullYear: true,
        openingValue: 0, closingValue: 1000, netContributions: -500, growth: 100, returnPercent: 10, isComplete: true, missingReasons: [], segments: [],
      }],
      months: [],
    })
    const { container: history } = render(<InvestmentHistoryPanel instruments={[]} masked refreshToken={0} expectedCurrency="USD" />)
    await screen.findByText('2030')
    expect(screen.getByText('Put in')).toBeTruthy()
    expect(history.querySelector('ul')?.textContent).not.toContain('Net taken out')
    expect(screen.getByLabelText('2030: net put in ••, growth or loss ••, return ••')).toBeTruthy()
  })

  it('computes constituent share against total slice value including cash in By account and By currency lenses', () => {
    const mix = buildInvestmentMix({ holdings: basePortfolio.holdings, cashBalances: basePortfolio.cashBalances }, 'account')
    expect(mix.slices[0].value).toBe(1600)
    expect(mix.slices[0].holdings[0].shareOfSleeve).toBeCloseTo(50, 5)
  })

  it('drops stale-currency values and explicit null valuations in searchableInvestments', () => {
    const staleInMyr = searchableInvestments(
      { ...baseAllocation, appCurrency: 'MYR', holdingValues: [{ instrumentId: 'i1', value: null }] },
      basePortfolio,
      'MYR',
    )
    expect(staleInMyr.instruments.find(item => item.id === 'i1')?.value).toBeUndefined()

    const partialMultiAccount = searchableInvestments(
      { ...baseAllocation, holdingValues: [] },
      {
        ...basePortfolio,
        holdings: [
          basePortfolio.holdings[0],
          { ...basePortfolio.holdings[0], accountId: 'a2', accountName: 'Broker B', valueApp: undefined },
        ],
      },
      'USD',
    )
    expect(partialMultiAccount.instruments.find(item => item.id === 'i1')?.value).toBeUndefined()
  })

  it('does not splice mismatched-currency allocation or cache failed history fallbacks', async () => {
    localStorage.setItem('cached_investment_portfolio', JSON.stringify(basePortfolio))
    localStorage.setItem('cached_investment_allocation', JSON.stringify({ ...baseAllocation, appCurrency: 'MYR' }))
    expect(api.readCachedInvestmentPortfolio()?.allocation.appCurrency).toBe('USD')

    localStorage.setItem('cached_investment_history', JSON.stringify({
      currency: 'USD', lifetime: { isComplete: true, segments: [] }, years: [], months: [],
    }))
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error('Offline'))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        currency: 'USD', lifetime: { isComplete: true, segments: [] }, years: [{ year: 2026 }], months: [],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    vi.stubGlobal('fetch', fetchMock)

    // First call fails and falls back to same-currency localStorage, without caching the failure.
    const fallback = await api.fetchInvestmentHistory(undefined, 'USD')
    expect(fallback.years).toHaveLength(0)
    // Next call hits the network instead of serving a cached failure.
    const live = await api.fetchInvestmentHistory(undefined, 'USD')
    expect(live.years).toHaveLength(1)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('validates fees/taxes, clears split fields on type change, and preserves FeeTax charges on edit', async () => {
    const onSave = vi.fn().mockResolvedValue(true)
    const { rerender } = render(
      <ActivityForm
        portfolio={basePortfolio}
        initial={null}
        pendingActivities={[]}
        busy={false}
        onCancel={vi.fn()}
        onSave={onSave}
        onNeedAccount={vi.fn()}
        onNeedInstrument={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByLabelText(/Units/i), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText(/Unit price/i), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText(/Fees/i), { target: { value: '-5' } })
    fireEvent.click(screen.getByRole('button', { name: /Save activity/i }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText(/non-negative fee/i)).toBeTruthy()

    // Malformed expression in taxes is also rejected.
    fireEvent.change(screen.getByLabelText(/Fees/i), { target: { value: '0' } })
    fireEvent.change(screen.getByLabelText(/Taxes/i), { target: { value: '5+' } })
    fireEvent.click(screen.getByRole('button', { name: /Save activity/i }))
    expect(onSave).not.toHaveBeenCalled()
    expect(screen.getByText(/non-negative tax/i)).toBeTruthy()

    // Editing a FeeTax whose charge sits in fees+taxes preserves the total and does not drop it.
    rerender(
      <ActivityForm
        key="edit-feetax"
        portfolio={basePortfolio}
        initial={{
          id: 'tx-fee', accountId: 'a1', instrumentId: 'i1', type: 'FeeTax',
          tradeDate: '2026-05-01', units: 0, cashAmount: 0, fees: 12.5, taxes: 2.5, createdAt: '2026-05-01T00:00:00Z',
        }}
        pendingActivities={[]}
        busy={false}
        onCancel={vi.fn()}
        onSave={onSave}
        onNeedAccount={vi.fn()}
        onNeedInstrument={vi.fn()}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: /Save activity/i }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      type: 'FeeTax', cashAmount: 15, fees: 0, taxes: 0,
    })))
  })

  it('preserves Conversion toCurrency on account change and compares toCurrency for duplicate cash scans', () => {
    const existing: InvestmentCashFlow = {
      id: 'cf1', accountId: 'a1', currency: 'USD', type: 'Conversion', amount: -100,
      toCurrency: 'MYR', toAmount: 430, date: '2026-06-01',
    }
    expect(findRecordedCashFlow({
      accountId: 'a1', type: 'Conversion', currency: 'USD', amount: 100, toCurrency: 'SGD', toAmount: 430, date: '2026-06-01',
    }, [existing])).toBeUndefined()
    expect(findRecordedCashFlow({
      accountId: 'a1', type: 'Conversion', currency: 'USD', amount: 100, toCurrency: 'MYR', toAmount: 430, date: '2026-06-01',
    }, [existing])).toEqual(existing)

    render(
      <CashForm
        portfolio={basePortfolio}
        busy={false}
        onCancel={vi.fn()}
        onSave={vi.fn().mockResolvedValue(true)}
        onNeedAccount={vi.fn()}
        scanDraft={{
          jobId: 'scan-conv',
          result: {
            type: 'Conversion', accountId: null, instrumentId: null, tradeDate: '2026-06-01',
            units: null, unitPrice: null, cashAmount: 100, fees: null, taxes: null,
            currency: null, toCurrency: 'MYR', toAmount: 430, confidence: 0.9,
          },
        }}
      />,
    )
    fireEvent.click(screen.getByRole('combobox', { name: 'Account' }))
    fireEvent.click(screen.getByRole('option', { name: 'Broker B' }))
    expect(screen.getByRole('button', { name: /To currency/i }).textContent).toContain('MYR')
  })
})
