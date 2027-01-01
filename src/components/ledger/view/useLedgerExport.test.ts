import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'
import { useLedgerExport, type UseLedgerExportOptions } from './useLedgerExport'

const downloadCsvBlob = vi.fn()
const downloadCsvRows = vi.fn()

vi.mock('../../../lib/csvExport', async () => {
  const actual = await vi.importActual<typeof import('../../../lib/csvExport')>('../../../lib/csvExport')
  return {
    ...actual,
    downloadCsvBlob: (...args: unknown[]) => downloadCsvBlob(...args),
    downloadCsvRows: (...args: unknown[]) => downloadCsvRows(...args),
  }
})

const baseOptions = (overrides: Partial<UseLedgerExportOptions> = {}): UseLedgerExportOptions => ({
  hideSensitive: false,
  showAllCycles: true,
  cyclesRange: 'all',
  selectedMonth: 'Aug',
  selectedYear: 2026,
  cycleDay: 28,
  accounts: [],
  appliedFilters: [],
  appliedSearch: '',
  appliedSearchMode: 'contains',
  appliedStartDate: '',
  appliedEndDate: '',
  appliedMinAmount: '',
  appliedMaxAmount: '',
  appliedRecurringFilter: 'all',
  appliedWishlistFilter: 'all',
  appliedAccountIds: [],
  appliedTxTypeFilter: [],
  sortOrder: 'date-desc',
  allCyclesRange: null,
  serverResult: { items: [], total: 0, page: 1, pageSize: 10 },
  serverIsReplacingRows: false,
  pageTransactions: [],
  filteredTransactions: [],
  filteredPendingTransactions: [],
  onExportTransactions: vi.fn().mockResolvedValue({ blob: new Blob(['a']), filename: 'server.csv' }),
  currentPage: 1,
  ...overrides,
})

const exportedFilename = async (overrides: Partial<UseLedgerExportOptions> = {}) => {
  const { result } = renderHook(() => useLedgerExport(baseOptions(overrides)))
  await act(() => result.current.handleExportAll())
  return downloadCsvBlob.mock.calls.at(-1)?.[1] as string
}

describe('useLedgerExport filenames', () => {
  beforeEach(() => {
    downloadCsvBlob.mockClear()
    downloadCsvRows.mockClear()
  })

  it('does not claim a transaction-type filter when none is selected', async () => {
    expect(await exportedFilename()).toBe('All_Records.csv')
  })

  it('names the one selected transaction type', async () => {
    expect(await exportedFilename({ appliedTxTypeFilter: ['outflow'] })).toBe('All_Outflows_Records.csv')
  })

  it('names both selected transaction types', async () => {
    expect(await exportedFilename({ appliedTxTypeFilter: ['inflow', 'transfer'] }))
      .toBe('All_Inflows_+_Transfers_Records.csv')
  })

  it('names the active reload filter for either export scope', async () => {
    expect(await exportedFilename({ appliedReloadFilter: 'needs-put-back' })).toBe('All_Stability_Needs_Put_Back_Records.csv')
    const { result } = renderHook(() => useLedgerExport(baseOptions({ showAllCycles: false, appliedReloadFilter: 'complete' })))
    await act(() => result.current.handleExportAll())
    expect(downloadCsvRows.mock.calls.at(-1)?.[1]).toContain('Stability_Complete.csv')
  })

  it('exports the same saved and syncing rows shown on page one', async () => {
    const visible = [
      { id: 'queued', description: 'Local change', date: '2026-08-29', amount: -25, category: 'Food', ledgerCategory: 'Essentials' },
      { id: 'saved', description: 'Saved row', date: '2026-08-28', amount: -10, category: 'Food', ledgerCategory: 'Essentials' },
    ]
    const { result } = renderHook(() => useLedgerExport(baseOptions({ pageTransactions: visible, filteredPendingTransactions: [visible[0]] })))
    await act(() => result.current.handleExportPage())
    expect(downloadCsvRows.mock.calls.at(-1)?.[0]).toEqual(visible)
  })

  it('keeps the scoped range in the name alongside other filters', async () => {
    expect(await exportedFilename({ cyclesRange: '3month', appliedFilters: ['Stability'] }))
      .toBe('Last_3_Cycles_Stability_Category_Records.csv')
  })

  it('includes the cycle year in current-cycle filenames, naming both years across December', async () => {
    const { result: aug } = renderHook(() => useLedgerExport(baseOptions({
      showAllCycles: false, selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 28,
    })))
    await act(() => aug.current.handleExportAll())
    expect(downloadCsvRows.mock.calls.at(-1)?.[1]).toBe('Aug_28th_-_Sep_27th_2026.csv')

    const { result: dec } = renderHook(() => useLedgerExport(baseOptions({
      showAllCycles: false, selectedMonth: 'Dec', selectedYear: 2026, cycleDay: 28,
    })))
    await act(() => dec.current.handleExportAll())
    expect(downloadCsvRows.mock.calls.at(-1)?.[1]).toBe('Dec_28th_2026_-_Jan_27th_2027.csv')
  })

  it('omits unusable amount bounds and names a single filtered account in the filename', async () => {
    const filename = await exportedFilename({
      appliedMinAmount: '-5',
      appliedMaxAmount: 'abc',
      appliedAccountIds: ['acc-1'],
      accounts: [{ id: 'acc-1', name: 'Visa Card', bucket: 'Essentials', kind: 'CreditCard', isArchived: false, remaining: -100, createdAt: '', updatedAt: '' }],
    })
    expect(filename).toBe('All_Account_Visa_Card_Records.csv')
  })

  it('excludes pending-delete rows from client-side page and cycle exports', async () => {
    const kept = { id: 'kept', description: 'Kept', date: '2026-08-29', amount: -10, category: 'Food', ledgerCategory: 'Essentials' }
    const deleting = { id: 'del', description: 'Deleting', date: '2026-08-29', amount: -20, category: 'Food', ledgerCategory: 'Essentials', isPendingDelete: true }
    const { result } = renderHook(() => useLedgerExport(baseOptions({
      showAllCycles: false,
      pageTransactions: [kept, deleting],
      filteredTransactions: [kept, deleting],
    })))

    await act(() => result.current.handleExportPage())
    expect(downloadCsvRows.mock.calls.at(-1)?.[0]).toEqual([kept])

    await act(() => result.current.handleExportAll())
    expect(downloadCsvRows.mock.calls.at(-1)?.[0]).toEqual([kept])
  })

  it('blocks server export while waiting for a scoped period, offline, or on page server errors', async () => {
    const onShowAlert = vi.fn()
    const onExportTransactions = vi.fn()

    const { result: waiting } = renderHook(() => useLedgerExport(baseOptions({
      waitingForPeriod: true, onExportTransactions, onShowAlert,
    })))
    await act(() => waiting.current.handleExportAll())
    expect(onExportTransactions).not.toHaveBeenCalled()
    expect(onShowAlert).toHaveBeenLastCalledWith(expect.stringContaining('selected period'), 'Export Not Ready')

    const { result: offline } = renderHook(() => useLedgerExport(baseOptions({
      isOffline: true, onExportTransactions, onShowAlert,
    })))
    await act(() => offline.current.handleExportAll())
    expect(onExportTransactions).not.toHaveBeenCalled()
    expect(onShowAlert).toHaveBeenLastCalledWith(expect.stringContaining('Reconnect'), 'Export Unavailable Offline')

    const { result: errored } = renderHook(() => useLedgerExport(baseOptions({
      serverError: 'Network failed', onShowAlert,
    })))
    await act(() => errored.current.handleExportPage())
    expect(downloadCsvRows).not.toHaveBeenCalled()
    expect(onShowAlert).toHaveBeenLastCalledWith(expect.stringContaining('Load the saved transactions'), 'Export Not Ready')
  })

  it('surfaces the server error message when full export fails', async () => {
    const onShowAlert = vi.fn()
    const { result } = renderHook(() => useLedgerExport(baseOptions({
      onExportTransactions: vi.fn().mockRejectedValue(new Error('Rate limit exceeded')),
      onShowAlert,
    })))
    await act(() => result.current.handleExportAll())
    expect(onShowAlert).toHaveBeenCalledWith('Rate limit exceeded', 'Export Error')
  })
})
