import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ComponentProps } from 'react'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Transaction } from '../types'
import { readRecentSearches, rememberSearch } from '../lib/search/recentSearches'
import { SearchOverlay } from './SearchOverlay'

const documents = vi.hoisted(() => ({ listAllDocuments: vi.fn(), getTaxReliefCategoryBatch: vi.fn() }))
vi.mock('../lib/api/documents', () => documents)
const entries = vi.hoisted(() => ({ built: vi.fn() }))
vi.mock('../lib/search/searchSources', async importOriginal => {
  const actual = await importOriginal<typeof import('../lib/search/searchSources')>()
  return { ...actual, buildSearchEntries: (...args: Parameters<typeof actual.buildSearchEntries>) => {
    entries.built()
    return actual.buildSearchEntries(...args)
  } }
})

const transaction = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-1', date: '2026-01-04', description: 'Coffee beans', category: 'Food', ledgerCategory: 'Essentials', amount: -12.5, ...overrides,
})

type Props = ComponentProps<typeof SearchOverlay>

const setup = (overrides: { masked?: boolean; props?: Partial<Props>; financial?: object } = {}) => {
  const nav = {
    handleNavigateToLedger: vi.fn(), handleNavigateToDraft: vi.fn(), handleNavigateToAccounts: vi.fn(), handleNavigateToRecurring: vi.fn(),
    handleNavigateToLoan: vi.fn(), handleNavigateToCommitment: vi.fn(), handleNavigateToReward: vi.fn(),
  }
  const dialogs = { setShowLoginModal: vi.fn(), showToast: vi.fn(() => 'toast'), dismissToast: vi.fn() }
  const prefs = {
    maskPassiveFinancialFigures: overrides.masked ?? false, hideSensitive: overrides.masked ?? false, darkMode: false,
    sensitivePreferenceStatus: 'resolved', setActiveTab: vi.fn(),
  }
  const financial = {
    optimisticDashboardData: { setting: { cycleDay: 1, selectedMonth: 'Jan', selectedYear: 2026 } },
    allTransactions: [transaction({})], draftTransactions: [], allAccounts: [], allCategories: [], allRecurringPayments: [], allLoans: [],
    allSavingsGoals: [], allWishlist: [], activeOps: [], hasLoadedLoans: true, loanLoadStatus: 'loaded', loadLoans: vi.fn(() => Promise.resolve()),
    aiConfigured: true, formatSensitive: (value: number) => overrides.masked ? '••••' : `RM${Math.abs(value).toFixed(2)}`,
    ...overrides.financial,
  }
  const spies = {
    onQuickAdd: vi.fn(),
    commands: { toggleTheme: vi.fn(), toggleSensitive: vi.fn(), exportLedger: vi.fn() },
    apiClient: { fetchTransactionById: vi.fn(() => Promise.reject(new Error('gone'))) },
  }
  let rerenderApp = () => {}
  const App = () => {
    const [showSearch, setShowSearch] = useState(true)
    const [, setTick] = useState(0)
    rerenderApp = () => setTick(tick => tick + 1)
    return (
      <SearchOverlay {...{
        dialogs: { ...dialogs, showSearch, setShowSearch }, financial: { ...financial }, prefs: { ...prefs }, nav: { ...nav },
      } as unknown as Props} username="sam" investmentAllocation={null} pendingBillCount={0} {...spies} {...overrides.props} />
    )
  }
  render(<App />)
  return { ...spies, nav, dialogs, prefs, financial, rerenderApp: () => act(() => rerenderApp()) }
}

const type = async (value: string) => {
  await screen.findByRole('listbox')
  fireEvent.change(screen.getByRole('combobox'), { target: { value } })
}

describe('SearchOverlay', () => {
  // Read ahead, so a busy machine's first import does not count against a test's wait.
  beforeAll(async () => { await import('../components/search/GlobalSearch') })
  beforeEach(() => {
    localStorage.clear()
    window.history.replaceState(null, '')
    documents.listAllDocuments.mockReset().mockResolvedValue([])
    documents.getTaxReliefCategoryBatch.mockReset().mockResolvedValue({})
    entries.built.mockClear()
  })

  it('names the cycle on screen, and opens a transaction of today\'s without asking the server', async () => {
    const app = setup({ props: { currentCycleTransactions: [transaction({ id: 'tx-now', date: '2026-12-30', description: 'Coffee now' })] } })
    await type('coffee')
    expect(screen.getByText('Transactions in Jan 2026')).toBeTruthy()
    expect(screen.getByText(/the current cycle$/)).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: /^Coffee now/ }))
    await waitFor(() => expect(app.nav.handleNavigateToLedger).toHaveBeenCalledWith(expect.objectContaining({
      highlightedTxId: 'tx-now', targetMonth: 'Dec', targetYear: 2026, refreshMissingTarget: true,
    })))
    expect(app.apiClient.fetchTransactionById).not.toHaveBeenCalled()
    expect(readRecentSearches('sam')).toEqual(['coffee'])
  })

  it('prepares the records once, however often the app renders', async () => {
    const app = setup()
    await type('coffee')
    await waitFor(() => expect(documents.listAllDocuments).toHaveBeenCalled())
    await act(async () => { await Promise.resolve() })
    entries.built.mockClear()
    app.rerenderApp()
    app.rerenderApp()
    await type('coffee b')
    expect(entries.built).not.toHaveBeenCalled()
  })

  it('neither shows nor keeps what was searched for in sensitive mode', async () => {
    rememberSearch('sam', '12.50')
    setup({ masked: true })
    await screen.findByRole('listbox')
    expect(screen.queryByText('12.50')).toBeNull()
    await type('coffee')
    expect(screen.getByText('••••')).toBeTruthy()
    fireEvent.click(screen.getByRole('option', { name: /^Coffee beans/ }))
    expect(readRecentSearches('sam')).toEqual(['12.50'])
  })

  it('finds a vault document by its relief, and leads to it', async () => {
    documents.listAllDocuments.mockResolvedValue([{ id: 7, originalFileName: 'scan.pdf', taxYear: 2024, reliefCategory: 'medical', uploadedAt: '2024-05-01' }])
    documents.getTaxReliefCategoryBatch.mockResolvedValue({ 2024: [{ id: 'medical', name: 'Medical expenses', limit: 1 }] })
    const app = setup()
    await type('medical')
    fireEvent.click(await screen.findByRole('option', { name: /^scan\.pdf/ }))
    expect(app.prefs.setActiveTab).toHaveBeenCalledWith('documents', { search: { document: 7, documentYear: 2024 } })
  })

  it('says what could not be looked through, and tries it again', async () => {
    documents.listAllDocuments.mockRejectedValueOnce(new Error('offline'))
    setup()
    await type('scan')
    expect(await screen.findByText(/your vault documents could not be loaded/i)).toBeTruthy()
    documents.listAllDocuments.mockResolvedValue([{ id: 7, originalFileName: 'scan.pdf', taxYear: 2024, uploadedAt: '2024-05-01' }])
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('option', { name: /^scan\.pdf/ })).toBeTruthy()
  })

  it.each([
    ['new expense', (app: ReturnType<typeof setup>) => expect(app.onQuickAdd).toHaveBeenCalledWith('expense')],
    ['bills to review', (app: ReturnType<typeof setup>) => expect(app.dialogs.setShowLoginModal).toHaveBeenCalledWith(true)],
    ['dark theme', (app: ReturnType<typeof setup>) => expect(app.commands.toggleTheme).toHaveBeenCalled()],
    ['hide sensitive', (app: ReturnType<typeof setup>) => expect(app.commands.toggleSensitive).toHaveBeenCalled()],
    ['export ledger', (app: ReturnType<typeof setup>) => expect(app.commands.exportLedger).toHaveBeenCalled()],
  ])('runs "%s" and closes', async (query, expectation) => {
    const app = setup()
    await type(query)
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expectation(app)
    expect(screen.queryByRole('dialog', { name: 'Search' })).toBeNull()
  })

  it('opens the Ledger on a category', async () => {
    const app = setup({ financial: { allCategories: [{ id: 1, name: 'Groceries', cycleLimit: 600 }] } })
    await type('groceries')
    fireEvent.keyDown(screen.getByRole('combobox'), { key: 'Enter' })
    expect(app.nav.handleNavigateToLedger).toHaveBeenCalledWith({ category: 'Groceries' })
  })
})
