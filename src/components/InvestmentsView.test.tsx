import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ComponentProps } from 'react'
import { AppProvider } from '../contexts/AppProvider'
import type { AppContextValue } from '../contexts/AppContext'
import type { InvestmentPortfolio } from '../types'
import { InvestmentsView } from './InvestmentsView'
import * as api from '../lib/api'

vi.mock('../lib/api', () => ({
  readCachedInvestmentPortfolio: vi.fn(),
  fetchInvestmentPortfolio: vi.fn(),
  fetchInvestmentActivity: vi.fn(),
  fetchInvestmentCashFlows: vi.fn(),
  fetchCurrencyCatalog: vi.fn(),
  fetchInstrumentHistory: vi.fn(() => new Promise(() => {})),
  searchInvestmentInstruments: vi.fn(),
  createInvestmentAccount: vi.fn(),
  createInvestmentInstrument: vi.fn(),
  createInvestmentActivity: vi.fn(),
  createManualInvestmentPrice: vi.fn(),
  deleteInvestmentActivity: vi.fn(),
  refreshInvestmentMarketData: vi.fn(),
  // The year-by-year panel loads on its own; these tests are about the rest of the page.
  readCachedInvestmentHistory: () => null,
  fetchInvestmentHistory: () => Promise.resolve({ currency: 'USD', lifetime: { isComplete: true, segments: [] }, years: [], months: [] }),
}))

const emptyPortfolio: InvestmentPortfolio = {
  appCurrency: 'USD',
  summary: { growthLedgerBalance: 400 },
  accounts: [],
  instruments: [],
  holdings: [],
  activity: [],
  chart: [],
  cashBalances: [],
  cashFlows: [],
  activityCount: 0,
  cashFlowCount: 0,
  insights: [],
  warnings: [],
      marketDataConfigured: true,
      allocation: {
        status: 'NotStarted',
        appCurrency: 'USD',
        plan: {
          usEquityTarget: 66,
          internationalExUsTarget: 10,
          bondsTarget: 24,
          watchDrift: 3,
          alertDrift: 5,
        },
        assignments: [],
        sleeves: [
          { sleeve: 'USEquity', label: 'US Equity', targetPercentage: 66, status: 'NotStarted' },
          { sleeve: 'InternationalExUS', label: 'International ex-US', targetPercentage: 10, status: 'NotStarted' },
          { sleeve: 'Bonds', label: 'Bonds', targetPercentage: 24, status: 'NotStarted' },
        ],
        recommendations: [],
        incompleteReasons: [],
        freshness: { isStale: false, hasMissingData: false, maxAgeMinutes: 60, staleInputs: [] },
        availableCash: 0,
      },
}

const tradablePortfolio: InvestmentPortfolio = {
  ...emptyPortfolio,
  accounts: [{ id: 'a1', name: 'Broker', baseCurrency: 'USD', isArchived: false, createdAt: '', updatedAt: '' }],
  instruments: [{ id: 'i1', symbol: 'VOO', name: 'Vanguard S&P 500', type: 'ETF', currency: 'USD', isCustom: false, isArchived: false }],
}

const context: AppContextValue = {
  hideSensitive: false,
  currency: 'USD',
  darkMode: false,
  activeSyncId: null,
  deletingId: null,
  isSyncing: false,
  isOffline: false,
  formatSensitive: value => `$${value}`,
  showToast: vi.fn(),
  guardSensitive: () => true,
  confirm: vi.fn(),
  operations: [],
  queueMutation: vi.fn(),
}

// The hero total is an AmountText (marker, units and cents in separate spans) that ticks to a new
// value, so it is read as one string from its container and given time to settle.
const heroTotal = () => screen.queryByTestId('investment-total')?.textContent ?? ''
const expectHeroTotal = (text: string) =>
  waitFor(() => expect(heroTotal()).toBe(text), { timeout: 4000 })

const availableCash = () => screen.getByTestId('available-cash-total').textContent
const openBreakdown = async () => fireEvent.click(await screen.findByRole('button', { name: 'Cost, cash and earnings' }))

const renderView = (props: Partial<ComponentProps<typeof InvestmentsView>> = {}) => render(
  <AppProvider value={context}>
    <InvestmentsView onNavigate={vi.fn()} {...props} />
  </AppProvider>,
)

describe('InvestmentsView provider call boundaries', () => {
  beforeEach(() => {
    vi.mocked(api.readCachedInvestmentPortfolio).mockReturnValue(null)
    vi.mocked(api.fetchInvestmentPortfolio).mockReset()
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(emptyPortfolio)
    vi.mocked(api.fetchInvestmentActivity).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
    vi.mocked(api.fetchInvestmentCashFlows).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
    vi.mocked(api.fetchCurrencyCatalog).mockResolvedValue([])
    vi.mocked(api.searchInvestmentInstruments).mockReset()
    vi.mocked(api.createInvestmentInstrument).mockReset()
    vi.mocked(context.queueMutation!).mockReset()
    vi.mocked(context.queueMutation!).mockReturnValue(true)
    vi.mocked(context.showToast).mockReset()
    vi.mocked(api.refreshInvestmentMarketData).mockReset()
  })

  it('loads an empty portfolio without searching or refreshing market data', async () => {
    renderView()

    expect(await screen.findByRole('heading', { name: 'Build your investment view' })).toBeTruthy()
    expect(api.fetchInvestmentPortfolio).toHaveBeenCalledTimes(1)
    expect(api.searchInvestmentInstruments).not.toHaveBeenCalled()
    expect(api.refreshInvestmentMarketData).not.toHaveBeenCalled()
  })

  it('opens the fund or the account a link names, once, and takes it out of the address', async () => {
    const held = {
      accountId: 'a1', accountName: 'Broker', instrumentId: 'i1', symbol: 'VOO', name: 'Vanguard S&P 500', type: 'ETF', currency: 'USD',
      units: 2, valueApp: 900,
    } as unknown as InvestmentPortfolio['holdings'][number]
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue({
      ...tradablePortfolio,
      instruments: [...tradablePortfolio.instruments, { ...tradablePortfolio.instruments[0], id: 'i2', symbol: 'GLD', name: 'Gold trust' }],
      holdings: [held],
    })
    window.history.replaceState({}, '', '/wealth/investments?holding=i1')
    const { unmount } = renderView()
    expect(await screen.findByRole('dialog', { name: /VOO/ })).toBeTruthy()
    expect(window.location.search).toBe('')
    unmount()

    // Nothing is held of this one, so it is shown where every fund is listed.
    window.history.replaceState({}, '', '/wealth/investments?holding=i2')
    const second = renderView()
    const manage = await screen.findByRole('dialog', { name: 'Manage portfolio' })
    expect((within(manage).getByRole('textbox', { name: 'Search investments' }) as HTMLInputElement).value).toBe('GLD')
    second.unmount()

    window.history.replaceState({}, '', '/wealth/investments?brokerage=a1')
    renderView()
    const accounts = await screen.findByRole('dialog', { name: 'Manage portfolio' })
    expect((within(accounts).getByRole('textbox', { name: 'Search accounts' }) as HTMLInputElement).value).toBe('Broker')
  })

  it('opens the Investment Plan settings tab from Configure', async () => {
    const onNavigate = vi.fn()
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView({ onNavigate })

    fireEvent.click(await screen.findByRole('button', { name: 'Configure' }))
    expect(onNavigate).toHaveBeenCalledWith('settings', { search: { section: 'investment-plan' } })
  })

  it('shows the themed refresh status while a cached portfolio is replaced by the API response', async () => {
    let resolveFetch!: (portfolio: InvestmentPortfolio) => void
    vi.mocked(api.readCachedInvestmentPortfolio).mockReturnValue(tradablePortfolio)
    vi.mocked(api.fetchInvestmentPortfolio).mockReturnValue(new Promise(resolve => {
      resolveFetch = resolve
    }))

    renderView()

    expect(await screen.findByText('Updating prices…')).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain('Updating prices…')

    resolveFetch(tradablePortfolio)
    await waitFor(() => expect(screen.queryByText('Updating prices…')).toBeNull())
  })

  it('reloads every portfolio-derived figure after an allocation-bearing investment sync', async () => {
    const beforeSync: InvestmentPortfolio = {
      ...tradablePortfolio,
      summary: { ...tradablePortfolio.summary, totalValue: 100, cashValue: 25 },
    }
    const afterSync: InvestmentPortfolio = {
      ...tradablePortfolio,
      summary: { ...tradablePortfolio.summary, totalValue: 160, cashValue: 85 },
    }
    vi.mocked(api.fetchInvestmentPortfolio)
      .mockResolvedValueOnce(beforeSync)
      .mockResolvedValueOnce(afterSync)

    renderView()
    await expectHeroTotal('$100.00')
    await openBreakdown()
    expect(availableCash()).toBe('$25.00')

    let reconciliation: Promise<void> | undefined
    fireEvent(window, new CustomEvent('investment-sync', {
      detail: {
        allocation: afterSync.allocation,
        acknowledge: (work: Promise<void>) => { reconciliation = work },
      },
    }))

    await waitFor(() => expect(api.fetchInvestmentPortfolio).toHaveBeenCalledTimes(2))
    await reconciliation
    await expectHeroTotal('$160.00')
    await waitFor(() => expect(availableCash()).toBe('$85.00'))
  })

  it('does not let an older chart-range response replace the latest portfolio', async () => {
    const cached: InvestmentPortfolio = {
      ...tradablePortfolio,
      summary: { ...tradablePortfolio.summary, totalValue: 100 },
    }
    const latest: InvestmentPortfolio = {
      ...tradablePortfolio,
      summary: { ...tradablePortfolio.summary, totalValue: 300 },
    }
    const stale: InvestmentPortfolio = {
      ...tradablePortfolio,
      summary: { ...tradablePortfolio.summary, totalValue: 200 },
    }
    let resolveInitial!: (portfolio: InvestmentPortfolio) => void
    let resolveLatest!: (portfolio: InvestmentPortfolio) => void
    vi.mocked(api.readCachedInvestmentPortfolio).mockReturnValue(cached)
    vi.mocked(api.fetchInvestmentPortfolio).mockImplementation(range => new Promise(resolve => {
      if (range === '3m') resolveInitial = resolve
      else resolveLatest = resolve
    }))

    renderView()
    await expectHeroTotal('$100.00')
    fireEvent.click(screen.getByRole('button', { name: '1Y' }))
    resolveLatest(latest)
    await expectHeroTotal('$300.00')

    resolveInitial(stale)
    await Promise.resolve()
    expect(heroTotal()).not.toBe('$200.00')
    expect(heroTotal()).toBe('$300.00')
  })

  it('lists investments in the portfolio manager', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView()

    expect(await screen.findByText('Manage portfolio')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /Manage portfolio/ }))
    fireEvent.click(screen.getByRole('tab', { name: 'Investments (1)' }))
    expect(screen.getByRole('tabpanel', { name: 'Investments (1)' }).textContent).toContain('VOO')
  })

  it('shows one view at a time, starting on the portfolio, with the summary always above', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView()

    const views = await screen.findByRole('tablist', { name: 'Investment views' })
    expect(screen.getByRole('tab', { name: 'Portfolio' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel', { name: 'Portfolio' }).textContent).toContain('Manage portfolio')
    expect(screen.queryByRole('region', { name: 'Year by year' })).toBeNull()
    expect(views.compareDocumentPosition(screen.getByRole('button', { name: 'Add activity' })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: 'History' }))
    expect(await screen.findByRole('region', { name: 'Year by year' })).toBeTruthy()
    expect(screen.queryByText('Manage portfolio')).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: 'Activity' }))
    expect(screen.getByRole('tabpanel', { name: 'Activity' }).querySelector('#activity-title')).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Year by year' })).toBeNull()
    // The summary actions stay reachable from every view.
    expect(screen.getByRole('button', { name: 'Add activity' })).toBeTruthy()
  })

  it('shows a retry instead of another year of activity when a history page fails', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    const trade = {
      id: 'recent', accountId: 'a1', instrumentId: 'i1', type: 'Buy' as const,
      tradeDate: '2026-01-16', units: 1, unitPrice: 100, fees: 0, taxes: 0, createdAt: '',
    }
    vi.mocked(api.fetchInvestmentActivity)
      .mockResolvedValueOnce({ items: [trade], total: 11, page: 1, pageSize: 10 })
      .mockRejectedValueOnce(new Error('Network unavailable'))
      .mockResolvedValueOnce({ items: [{ ...trade, id: 'older', tradeDate: '2024-01-16' }], total: 11, page: 2, pageSize: 10 })
    renderView()

    fireEvent.click(await screen.findByRole('tab', { name: 'Activity' }))
    await screen.findByRole('button', { name: 'Edit Buy 2026-01-16' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Next' })[0])

    expect((await screen.findByRole('alert')).textContent).toContain('Could not load activity')
    expect(screen.queryByRole('button', { name: 'Edit Buy 2026-01-16' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByRole('button', { name: 'Edit Buy 2024-01-16' })).toBeTruthy()
    expect(vi.mocked(api.fetchInvestmentActivity)).toHaveBeenLastCalledWith(
      expect.objectContaining({ page: 2 }), expect.any(AbortSignal),
    )
  })

  it('debounces explicit searches and starts at three characters', async () => {
    vi.mocked(api.searchInvestmentInstruments).mockResolvedValue({
      results: [],
      providerConfigured: true,
      providerContacted: true,
    })
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Add investment' }))
    const input = screen.getByPlaceholderText('Search at least 3 characters')

    fireEvent.change(input, { target: { value: 'VO' } })
    await new Promise(resolve => window.setTimeout(resolve, 650))
    expect(api.searchInvestmentInstruments).not.toHaveBeenCalled()

    fireEvent.change(input, { target: { value: 'VOO' } })
    await waitFor(() => expect(api.searchInvestmentInstruments).toHaveBeenCalledTimes(1), { timeout: 1200 })
    expect(api.searchInvestmentInstruments).toHaveBeenCalledWith('VOO', expect.any(AbortSignal))
  })

  it('queues a discovered instrument without triggering a price refresh', async () => {
    vi.mocked(api.searchInvestmentInstruments).mockResolvedValue({
      results: [{
        symbol: 'VOO',
        name: 'Vanguard ETF',
        type: 'ETF',
        exchange: 'NYSE Arca',
        mic: 'ARCX',
        country: 'United States',
        currency: 'USD',
        availableOnBasic: true,
        source: 'twelvedata',
        availability: 'Available',
        marketDataReference: { providerId: 'twelvedata', externalId: 'VOO|ARCX' },
      }],
      providerConfigured: true,
      providerContacted: true,
    })
    vi.mocked(api.createInvestmentInstrument).mockResolvedValue({
      id: 'instrument-1',
      symbol: 'VOO',
      name: 'Vanguard ETF',
      type: 'ETF',
      currency: 'USD',
      isCustom: false,
      isArchived: false,
    })
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Add investment' }))
    fireEvent.change(screen.getByPlaceholderText('Search at least 3 characters'), { target: { value: 'VOO' } })
    fireEvent.click(await screen.findByRole('button', { name: /VOO/ }, { timeout: 1500 }))
    fireEvent.click(screen.getByRole('button', { name: 'Save investment' }))

    await waitFor(() => expect(context.queueMutation).toHaveBeenCalledWith(
      'investmentInstrument',
      'add',
      expect.any(String),
      expect.objectContaining({
        symbol: 'VOO',
        name: 'Vanguard ETF',
        marketDataReference: { providerId: 'twelvedata', externalId: 'VOO|ARCX' },
      }),
    ))
    expect(api.createInvestmentInstrument).not.toHaveBeenCalled()
    expect(api.refreshInvestmentMarketData).not.toHaveBeenCalled()
    expect(context.showToast).not.toHaveBeenCalled()
  })

  it('renders provider-neutral availability and blocks only unavailable results', async () => {
    vi.mocked(api.searchInvestmentInstruments).mockResolvedValue({
      results: [
        {
          symbol: 'LOCKED', name: 'Unavailable fund', type: 'ETF', currency: 'USD',
          availableOnBasic: false, source: 'market-provider', availability: 'Unavailable',
          availabilityMessage: 'This investment is unavailable from the configured source.',
          marketDataReference: { providerId: 'market-provider', externalId: 'locked' },
        },
        {
          symbol: 'UNKNOWN', name: 'Unknown fund', type: 'ETF', currency: 'USD',
          availableOnBasic: true, source: 'market-provider', availability: 'Unknown',
          marketDataReference: { providerId: 'market-provider', externalId: 'unknown' },
        },
      ],
      providerConfigured: true,
      providerContacted: true,
    })
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Add investment' }))
    fireEvent.change(screen.getByPlaceholderText('Search at least 3 characters'), { target: { value: 'fund' } })

    fireEvent.click(await screen.findByRole('button', { name: /LOCKED/ }, { timeout: 1500 }))
    expect((screen.getByRole('button', { name: 'Save investment' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'Change' }))
    expect(screen.getByText('Availability not confirmed')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /UNKNOWN/ }))
    expect((screen.getByRole('button', { name: 'Save investment' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('derives the missing one of units / unit price / gross and keeps it in sync', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Add activity' }))

    const units = screen.getByLabelText('Units') as HTMLInputElement
    const price = screen.getByLabelText(/Unit price/) as HTMLInputElement
    const gross = screen.getByLabelText(/Gross amount/) as HTMLInputElement

    // units + price -> gross derives, and re-derives live when units changes.
    fireEvent.change(units, { target: { value: '10' } })
    fireEvent.change(price, { target: { value: '10.00' } })
    await waitFor(() => expect(gross.value).toBe('100.00'))
    expect(gross.readOnly).toBe(true)
    fireEvent.change(units, { target: { value: '20' } })
    await waitFor(() => expect(gross.value).toBe('200.00'))
    expect(gross.readOnly).toBe(true)

    // The worked-out field is uneditable until a user clears one field, leaving only one field with value
    fireEvent.change(price, { target: { value: '' } })
    await waitFor(() => {
      expect(gross.value).toBe('')
      expect(gross.readOnly).toBe(false)
    })
    expect(units.value).toBe('20')

    // Entering gross now works out unit price and makes unit price uneditable
    fireEvent.change(gross, { target: { value: '250.00' } })
    await waitFor(() => expect(price.value).toBe('12.50'))
    expect(price.readOnly).toBe(true)
    expect(units.value).toBe('20')
    expect(gross.value).toBe('250.00')
  })

  it('auto-opens a completed investment scan and applies only supported fields', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    const onResetAutoOpen = vi.fn()
    renderView({
      autoOpenAddForm: true,
      onResetAutoOpen,
      investmentScanDraft: {
        jobId: 'scan-1',
        result: {
          type: 'Sell',
          accountId: 'a1',
          instrumentId: 'i1',
          tradeDate: '2026-07-20',
          units: 2,
          unitPrice: 25,
          cashAmount: null,
          fees: null,
          taxes: null,
          confidence: 0.93,
        },
      },
      activeScanJobIds: ['scan-1'],
    })

    expect(await screen.findByText(/Investment activity scanned/)).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Activity type' }).textContent).toContain('Sell')
    await waitFor(() => {
      expect((screen.getByLabelText('Units') as HTMLInputElement).value).toBe('2')
      expect((screen.getByLabelText(/Unit price/) as HTMLInputElement).value).toBe('25.00')
      expect((screen.getByLabelText(/Gross amount/) as HTMLInputElement).value).toBe('50.00')
    })
    expect(onResetAutoOpen).toHaveBeenCalled()
  })

  // A first trade in a new fund: adding the fund must not lose the scan or fight it for the sheet.
  it('adds the fund a scan names and comes back to the same scan with it chosen', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    const operations: NonNullable<AppContextValue['operations']> = []
    vi.mocked(context.queueMutation!).mockImplementation((entity, type, targetId, payload) => {
      operations.push({ id: targetId, entity, type, targetId, payload, createdAt: 0, attempts: 0 } as never)
      return true
    })
    const scan = {
      jobId: 'new-fund',
      result: {
        type: 'Buy' as const, accountId: 'a1', instrumentId: null, tradeDate: '2026-07-21', units: 2, unitPrice: 120, cashAmount: 240,
        fees: 1, taxes: 0, currency: 'USD', symbol: 'VT', instrumentName: 'Vanguard Total World', confidence: 0.9,
      },
    }
    const view = () => (
      <AppProvider value={{ ...context, isOffline: true, operations: [...operations] }}>
        <InvestmentsView onNavigate={vi.fn()} autoOpenAddForm investmentScanDraft={scan} />
      </AppProvider>
    )
    const { rerender } = render(view())
    fireEvent.click(await screen.findByRole('button', { name: 'Add VT' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add it manually' }))
    expect(screen.queryByText('Investment activity scanned')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save investment' }))
    await waitFor(() => expect(operations).toHaveLength(1))
    rerender(view())

    expect(await screen.findByText('Investment activity scanned')).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Investment' }).textContent).toContain('VT')
    expect((screen.getByRole('spinbutton', { name: 'Units' }) as HTMLInputElement).value).toBe('2')
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))
    await waitFor(() => expect(operations).toHaveLength(2))
    expect(operations[1].payload).toMatchObject({ instrumentId: operations[0].targetId, units: 2, cashAmount: 240, fees: 1 })
  })

  it('routes a scanned conversion to Cash Movement and prefills it for review', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView({
      autoOpenAddForm: true,
      investmentScanDraft: {
        jobId: 'cash-scan-1',
        result: {
          type: 'Conversion',
          accountId: 'a1',
          instrumentId: null,
          tradeDate: '2026-07-21',
          units: null,
          unitPrice: null,
          cashAmount: 100,
          fees: null,
          taxes: null,
          currency: 'USD',
          toCurrency: 'MYR',
          toAmount: 430,
          confidence: 0.91,
        },
      },
      activeScanJobIds: ['cash-scan-1'],
    })

    expect(await screen.findByText(/Cash movement scanned/)).toBeTruthy()
    expect(screen.getByRole('combobox', { name: 'Cash movement type' }).textContent).toContain('Convert currency')
    expect((screen.getByLabelText(/^From amount/) as HTMLInputElement).value).toBe('100.00')
    expect((screen.getByLabelText(/^To amount/) as HTMLInputElement).value).toBe('430.00')
    expect(context.queueMutation).not.toHaveBeenCalled()
  })

  const choose = (ariaLabel: string, option: string) => {
    fireEvent.click(screen.getByRole('combobox', { name: ariaLabel }))
    fireEvent.click(screen.getByRole('option', { name: option }))
  }

  it('queues a buy that temporarily overdraws broker cash', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Add activity' }))
    choose('Activity type', 'Buy')

    fireEvent.change(screen.getByLabelText('Units'), { target: { value: '1' } })
    fireEvent.change(screen.getByLabelText(/Unit price/), { target: { value: '100.00' } })
    await waitFor(() => expect((screen.getByLabelText(/Gross amount/) as HTMLInputElement).value).toBe('100.00'))
    fireEvent.click(screen.getByRole('button', { name: 'Save activity' }))

    await waitFor(() => expect(context.queueMutation).toHaveBeenCalledOnce())
    expect(screen.queryByText(/is available in Broker/)).toBeNull()
  })

  it('refuses a withdrawal the account has no cash for', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView()
    fireEvent.click(await screen.findByRole('button', { name: 'Manage cash' }))
    choose('Cash movement type', 'Withdrawal (cash out)')

    fireEvent.change(screen.getByLabelText(/Amount/), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record withdrawal' }))

    expect(await screen.findByText(/before withdrawing/)).toBeTruthy()
    expect(context.queueMutation).not.toHaveBeenCalled()
  })
})

describe('InvestmentsView money-sent-to-broker card', () => {
  beforeEach(() => {
    vi.mocked(api.readCachedInvestmentPortfolio).mockReturnValue(null)
    vi.mocked(api.fetchInvestmentActivity).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
    vi.mocked(api.fetchInvestmentCashFlows).mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
    vi.mocked(api.fetchCurrencyCatalog).mockResolvedValue([])
  })

  const withSummary = (summary: Partial<InvestmentPortfolio['summary']>): InvestmentPortfolio => ({
    ...tradablePortfolio,
    summary: { ...tradablePortfolio.summary, ...summary },
  })

  it('derives the waiting amount from earmarked minus sent, not from the ledger balance', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(withSummary({
      // The ledger balance used to be printed here and happened to equal netDeposits,
      // which made the card claim nothing was waiting when 155.29 was.
      growthLedgerBalance: 2943.5,
      growthContributions: 3098.79,
      netDeposits: 2943.5,
    }))
    renderView()
    await openBreakdown()

    expect(await screen.findByText('Waiting to be sent')).toBeTruthy()
    expect(screen.getByText('$155.29')).toBeTruthy()
    expect(screen.queryByText('Not yet sent')).toBeNull()
    expect(screen.getByText('Sent to broker')).toBeTruthy()
    // The share sent said the same thing as the waiting amount, so it is gone.
    expect(screen.queryByText('Share sent')).toBeNull()
  })

  it('names the overshoot when the broker received more than the budget earmarked', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(withSummary({
      growthLedgerBalance: 0,
      growthContributions: 1000,
      netDeposits: 1250,
    }))
    renderView()
    await openBreakdown()

    expect(await screen.findByText('More sent than set aside')).toBeTruthy()
    expect(screen.getByText('$250.00')).toBeTruthy()
  })

  it('counts money withdrawn from the broker as waiting to be sent again', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(withSummary({
      growthLedgerBalance: 1000,
      growthContributions: 1000,
      netDeposits: -250,
    }))
    renderView()
    await openBreakdown()

    expect(await screen.findByText('Waiting to be sent')).toBeTruthy()
    expect(screen.getByText('$1,250.00')).toBeTruthy()
  })

  it('blocks record controls but keeps price refresh available in sensitive mode', async () => {
    const portfolio = {
      ...tradablePortfolio,
      holdings: [{
        accountId: 'a1', accountName: 'Broker', instrumentId: 'i1', symbol: 'VOO', name: 'Vanguard S&P 500',
        type: 'ETF', currency: 'USD', units: 1, averageCostNative: 100, latestPriceNative: 110,
        valueNative: 110, valueApp: 110, fxIncomplete: false,
      }],
    } as InvestmentPortfolio
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(portfolio)

    render(
      <AppProvider value={{ ...context, hideSensitive: true, guardSensitive: () => false }}>
        <InvestmentsView onNavigate={vi.fn()} />
      </AppProvider>,
    )

    expect((await screen.findByRole('button', { name: 'Add activity' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Manage cash' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Add account' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Add investment' }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /Manage portfolio/ }) as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Update prices' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('labels saved valuation figures without claiming they are from today', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(withSummary({
      totalValue: 1200,
      dailyChange: 25,
    }))
    renderView()

    const summary = await screen.findByRole('region', { name: 'Investment summary' })
    expect(within(summary).getByText('Latest move')).toBeTruthy()
    // Each figure once: the move lives in the headline, not again in the breakdown.
    await openBreakdown()
    expect(screen.getByText('Earned so far')).toBeTruthy()
    expect(within(screen.getByRole('dialog', { name: 'Portfolio breakdown' })).queryByText('Latest move')).toBeNull()
    expect(screen.queryByText('Total today')).toBeNull()
    expect(screen.queryByText('Change today')).toBeNull()
  })

  it('shows each currency in its own figures, never converted, when something is held abroad', async () => {
    const portfolio = withSummary({
      totalValue: 1200,
      currencies: [
        {
          currency: 'SGD', rateToAppCurrency: 0.74, cashValue: 0, marketValue: 500, totalValue: 500,
          netDeposits: 450, costBasis: 450, unrealisedProfitLoss: 50, unrealisedPercent: 11.1111,
          realisedProfitLoss: 0, netDividends: 0,
        },
        {
          currency: 'USD', cashValue: 20, marketValue: 610, totalValue: 630,
          netDeposits: 600, costBasis: 590, unrealisedProfitLoss: 20, unrealisedPercent: 3.39,
          realisedProfitLoss: 0, netDividends: 0,
        },
      ],
    })
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(portfolio)
    renderView()
    await openBreakdown()

    const list = await screen.findByRole('list', { name: 'Each currency' })
    expect(list.textContent).toContain('1 SGD = 0.74 USD today')
    expect(list.textContent).toContain('+11.1% on paper')
    // Only currencies besides the app currency get a line; USD is already the total.
    expect(list.textContent).toContain('In SGD')
    expect(list.textContent).not.toContain('In USD')
    // The split of a day's move into price and currency is gone: rates never move a gain.
    expect(screen.queryByText('From currency')).toBeNull()
  })

  it('calls a partly priced allocation what is known so far, never the total', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue({
      ...tradablePortfolio,
      holdings: [
        { accountId: 'a1', accountName: 'Broker', instrumentId: 'i1', symbol: 'VOO', name: 'Vanguard S&P 500', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 100, latestPriceNative: 110, valueNative: 110, valueApp: 110, fxIncomplete: false },
        { accountId: 'a1', accountName: 'Broker', instrumentId: 'i2', symbol: 'BND', name: 'Bonds', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 100, fxIncomplete: false },
      ],
    } as InvestmentPortfolio)
    renderView()
    fireEvent.click(await screen.findByRole('combobox', { name: 'Split the mix' }))
    fireEvent.click(screen.getByRole('option', { name: 'By fund' }))

    expect(await screen.findByText(/One holding or cash balance is left out until a price or today’s exchange rate arrives/)).toBeTruthy()
    expect(screen.getByText(/these shares are of what is known so far/)).toBeTruthy()
  })

  it('leaves out the currency list when everything is in the app currency', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(withSummary({
      totalValue: 1200,
      currencies: [{
        currency: 'USD', cashValue: 0, marketValue: 1200, totalValue: 1200,
        netDeposits: 1000, costBasis: 1000, unrealisedProfitLoss: 200, unrealisedPercent: 20,
        realisedProfitLoss: 0, netDividends: 0,
      }],
    }))
    renderView()
    await openBreakdown()

    expect(await screen.findByText('Earned so far')).toBeTruthy()
    expect(screen.queryByRole('list', { name: 'Each currency' })).toBeNull()
  })

  it('switches panel from cash to activity when a trade draft arrives', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    const { rerender } = renderView({ activeScanJobIds: ['trade-scan-1'] })

    // Open cash panel
    fireEvent.click(await screen.findByRole('button', { name: 'Manage cash' }))
    expect(screen.getByRole('heading', { name: 'Record cash movement' })).toBeTruthy()

    // Receive a trade draft
    rerender(
      <AppProvider value={context}>
        <InvestmentsView
          onNavigate={vi.fn()}
          activeScanJobIds={['trade-scan-1']}
          investmentScanDraft={{
            jobId: 'trade-scan-1',
            result: {
              type: 'Buy',
              accountId: 'a1',
              instrumentId: 'i1',
              tradeDate: '2026-07-20',
              units: 2,
              unitPrice: 25,
              cashAmount: null,
              fees: null,
              taxes: null,
              confidence: 0.93,
            },
          }}
        />
      </AppProvider>,
    )

    // Should switch to Activity panel
    expect(await screen.findByRole('heading', { name: 'Add activity' })).toBeTruthy()
  })

  const scan = (jobId: string, result: Record<string, unknown>) => ({
    jobId,
    result: {
      type: 'Buy', accountId: 'a1', instrumentId: 'i1', tradeDate: '2026-07-20', units: 2, unitPrice: 25,
      cashAmount: null, fees: null, taxes: null, confidence: 0.93, ...result,
    },
  }) as unknown as NonNullable<ComponentProps<typeof InvestmentsView>['investmentScanDraft']>

  it('keeps a scan waiting while an investment is added, then opens the form it belongs in', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    const { rerender } = renderView({ investmentScanDraft: scan('trade', { instrumentId: null, symbol: 'XYZ' }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Review scan' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Add XYZ' }))
    expect(await screen.findByRole('heading', { name: 'Add investment' })).toBeTruthy()

    rerender(
      <AppProvider value={context}>
        <InvestmentsView onNavigate={vi.fn()} investmentScanDraft={scan('cash', { type: 'Deposit', instrumentId: null, cashAmount: 50 })} />
      </AppProvider>,
    )
    expect(screen.getByRole('heading', { name: 'Add investment' })).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(await screen.findByRole('heading', { name: 'Record cash movement' })).toBeTruthy()
  })

  it('leaves the form the user opened alone while a scan for the other one waits', async () => {
    vi.mocked(api.fetchInvestmentPortfolio).mockResolvedValue(tradablePortfolio)
    renderView({ investmentScanDraft: scan('trade', {}) })
    await screen.findByRole('button', { name: 'Review scan' })

    fireEvent.click(screen.getByRole('button', { name: 'Manage cash' }))
    expect(await screen.findByText(/This looks like a trade, not a cash movement/)).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'Record cash movement' })).toBeTruthy()
  })
})
