import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { StrictMode } from 'react'
import { renderHook, act, waitFor } from '@testing-library/react'
import { useLedgerView } from './useLedgerView'
import type { Transaction } from '../../../types'
import type { QueuedOp } from '../../../lib/outboxTypes'

it('waits for the selected period before fetching a scoped Activity link and clears its URL filter', async () => {
  const originalUrl = window.location.href
  window.history.replaceState(null, '', '/activity?filters=Food&all=1&range=6month')
  const fetchPage = vi.fn().mockResolvedValue({ items: [], total: 0, page: 1, pageSize: 10 })
  try {
    const { result, rerender } = renderHook(({ month, year }) => useLedgerView({
      transactions: [], categories: [], showAllCycles: true, cyclesRange: '6month',
      incomingFilters: ['Food'], selectedMonth: month, selectedYear: year, cycleDay: 1,
      isMobile: false, hideSensitive: false, formRef: { current: null },
      onDeleteTransaction: vi.fn(), onFetchPagedTransactions: fetchPage,
    }), { initialProps: { month: '', year: 0 } })

    expect(fetchPage).not.toHaveBeenCalled()
    rerender({ month: 'Jun', year: 2026 })
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(1))
    expect(fetchPage).toHaveBeenCalledWith(expect.objectContaining({
      categories: ['Food'], startDate: '2026-01-01', endDate: '2026-06-30',
    }))

    await act(async () => result.current.handleClearFilters())
    expect(new URLSearchParams(window.location.search).get('filters')).toBeNull()
  } finally {
    window.history.replaceState(null, '', originalUrl)
  }
})

it('drops amount criteria and discards the prior server page when masking begins', async () => {
  const fetchPage = vi.fn().mockResolvedValueOnce({ items: [], total: 10, page: 1, pageSize: 10 })
    .mockImplementation(() => new Promise(() => {}))
  const { result, rerender } = renderHook(({ hidden }) => useLedgerView({
    transactions: [], categories: [], showAllCycles: true, cyclesRange: 'all',
    incomingMinAmount: '86.40', incomingMaxAmount: '86.40', preferredSortOrder: 'amount-desc',
    selectedMonth: 'Jun', selectedYear: 2026, cycleDay: 1, isMobile: false,
    hideSensitive: hidden, formRef: { current: null },
    onDeleteTransaction: vi.fn(), onFetchPagedTransactions: fetchPage,
  }), { initialProps: { hidden: false } })
  await waitFor(() => expect(result.current.serverResult?.total).toBe(10))
  expect(fetchPage).toHaveBeenLastCalledWith(expect.objectContaining({
    minAmount: 86.4, maxAmount: 86.4, sort: 'amount-desc',
  }))

  rerender({ hidden: true })
  expect(result.current.serverResult).toBeNull()
  expect(result.current.appliedMaxAmount).toBe('')
  await waitFor(() => expect(fetchPage).toHaveBeenLastCalledWith(expect.objectContaining({
    minAmount: undefined, maxAmount: undefined, sort: 'date-desc',
  })))
})

it('reissues the first scoped page after a Strict Mode effect cleanup', async () => {
  const item: Transaction = {
    id: 'food', date: '2026-05-15', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials', amount: -10,
  }
  const fetchPage = vi.fn().mockResolvedValue({ items: [item], total: 1, page: 1, pageSize: 10 })
  const { result } = renderHook(() => useLedgerView({
    transactions: [], categories: [], showAllCycles: true, cyclesRange: '3month',
    incomingFilters: ['Food'], selectedMonth: 'Jun', selectedYear: 2026, cycleDay: 1,
    isMobile: false, hideSensitive: false, formRef: { current: null },
    onDeleteTransaction: vi.fn(), onFetchPagedTransactions: fetchPage,
  }), { wrapper: StrictMode })

  await waitFor(() => expect(result.current.pageTransactions).toEqual([item]))
  expect(fetchPage).toHaveBeenLastCalledWith(expect.objectContaining({
    categories: ['Food'], startDate: '2026-04-01', endDate: '2026-06-30',
  }))
})

describe('useLedgerView highlighted transaction navigation', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  const generateTransactions = (count: number): Transaction[] => {
    return Array.from({ length: count }, (_, i) => ({
      id: `tx-${i + 1}`,
      date: '2026-08-29',
      description: `Transaction ${i + 1}`,
      category: 'General',
      ledgerCategory: 'Essentials',
      amount: -10,
    }))
  }

  it('drops the previous all-cycles filters when opening an exact transaction', () => {
    const transactions = generateTransactions(12)
    const { result, rerender } = renderHook(({ showAllCycles, highlightedTxId }) => useLedgerView({
      transactions,
      categories: [],
      selectedMonth: 'Aug',
      selectedYear: 2026,
      cycleDay: 28,
      isMobile: false,
      showAllCycles,
      highlightedTxId,
      hideSensitive: false,
      onDeleteTransaction: vi.fn(),
      formRef: { current: null },
    }), { initialProps: { showAllCycles: true, highlightedTxId: null as string | null } })

    act(() => result.current.setPendingSearchTerm('coffee'))
    act(() => result.current.handleServerSearch())
    expect(result.current.appliedSearch).toBe('coffee')

    rerender({ showAllCycles: false, highlightedTxId: 'tx-1' })
    expect(result.current.searchTerm).toBe('')
    expect(result.current.pageTransactions.map(transaction => transaction.id)).toContain('tx-1')
  })

  it('selects the correct page directly when highlightedTxId is on page 2 or higher', () => {
    const transactions = generateTransactions(25)
    const targetId = 'tx-15'

    const onClearHighlightedTx = vi.fn()
    const { result } = renderHook(() =>
      useLedgerView({
        transactions,
        categories: [],
        selectedMonth: 'Aug',
        selectedYear: 2026,
        cycleDay: 28,
        isMobile: false,
        highlightedTxId: targetId,
        onClearHighlightedTx,
        showAllCycles: false,
        onDeleteTransaction: vi.fn(),
        hideSensitive: false,
        formRef: { current: null },
      })
    )

    expect(result.current.currentPage).toBe(2)
    expect(result.current.displayTransactions.map(t => t.id)).toContain('tx-15')
  })

  it('applies the highlight class to the row element on page 2 and clears it after delay', () => {
    const transactions = generateTransactions(25)
    const targetId = 'tx-15'

    const rowEl = document.createElement('tr')
    rowEl.id = `tx-row-mobile-${targetId}`
    rowEl.scrollIntoView = vi.fn()
    document.body.appendChild(rowEl)

    const onClearHighlightedTx = vi.fn()
    renderHook(() =>
      useLedgerView({
        transactions,
        categories: [],
        selectedMonth: 'Aug',
        selectedYear: 2026,
        cycleDay: 28,
        isMobile: false,
        highlightedTxId: targetId,
        onClearHighlightedTx,
        showAllCycles: false,
        onDeleteTransaction: vi.fn(),
        hideSensitive: false,
        formRef: { current: null },
      })
    )

    act(() => {
      vi.advanceTimersByTime(100)
    })

    expect(rowEl.scrollIntoView).toHaveBeenCalled()
    expect(rowEl.classList.contains('search-target-highlight')).toBe(true)

    act(() => {
      vi.advanceTimersByTime(2600)
    })

    expect(rowEl.classList.contains('search-target-highlight')).toBe(false)
    expect(onClearHighlightedTx).toHaveBeenCalled()

    document.body.removeChild(rowEl)
  })

  it('retains the current page when highlightedTxId clears and only resets to page 1 on filter changes', () => {
    const transactions = generateTransactions(25)
    const targetId = 'tx-15'
    const onClearHighlightedTx = vi.fn()

    const { result, rerender } = renderHook(
      ({ highlightId, search }: { highlightId: string | null; search?: string }) =>
        useLedgerView({
          transactions,
          categories: [],
          selectedMonth: 'Aug',
          selectedYear: 2026,
          cycleDay: 28,
          isMobile: false,
          highlightedTxId: highlightId,
          incomingSearch: search,
          onClearHighlightedTx,
          showAllCycles: false,
          onDeleteTransaction: vi.fn(),
          hideSensitive: false,
          formRef: { current: null },
        }),
      {
        initialProps: { highlightId: targetId as string | null, search: '' },
      }
    )

    expect(result.current.currentPage).toBe(2)

    // Simulate timer expiring and highlightedTxId clearing to null
    act(() => {
      vi.advanceTimersByTime(3600)
    })
    expect(onClearHighlightedTx).toHaveBeenCalled()

    // Rerender with highlightedTxId = null
    rerender({ highlightId: null, search: '' })

    // MUST remain on page 2, not reset to page 1!
    expect(result.current.currentPage).toBe(2)

    // Now simulate user actively typing a search filter
    act(() => {
      result.current.setSearchTerm('Transaction 1')
    })

    // Now it should reset to page 1
    expect(result.current.currentPage).toBe(1)
  })
})

describe('useLedgerView mode parity', () => {
  const baseTransaction = (id: string, pending = false): Transaction => ({
    id,
    date: '2026-08-20',
    description: id,
    category: 'General',
    ledgerCategory: 'Essentials',
    amount: -10,
    isPendingSync: pending,
  })

  it('keeps current-cycle and all-cycle page sizes independent', () => {
    const { result, rerender } = renderHook(
      ({ showAllCycles }) => useLedgerView({
        transactions: [], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
        cycleDay: 28, isMobile: false, showAllCycles, onDeleteTransaction: vi.fn(),
        hideSensitive: false, formRef: { current: null },
      }),
      { initialProps: { showAllCycles: false } },
    )

    act(() => result.current.setPageSize(25))
    rerender({ showAllCycles: true })
    expect(result.current.pageSize).toBe(10)
    act(() => result.current.setPageSize(50))
    rerender({ showAllCycles: false })
    expect(result.current.pageSize).toBe(25)
  })

  it('refetches when the scoped range narrows the window without changing a filter', async () => {
    const onFetchPagedTransactions = vi.fn().mockResolvedValue({
      items: [], total: 0, page: 1, pageSize: 10,
    })
    const { rerender } = renderHook(
      ({ cyclesRange }: { cyclesRange: '3month' | '6month' }) => useLedgerView({
        transactions: [], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
        cycleDay: 28, isMobile: false, showAllCycles: true, cyclesRange,
        onFetchPagedTransactions, onDeleteTransaction: vi.fn(),
        hideSensitive: false, formRef: { current: null },
      }),
      { initialProps: { cyclesRange: '3month' } },
    )

    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenCalledTimes(1))
    const threeCycleStart = onFetchPagedTransactions.mock.calls[0][0].startDate

    rerender({ cyclesRange: '6month' })

    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenCalledTimes(2))
    expect(onFetchPagedTransactions.mock.calls[1][0].startDate).not.toBe(threeCycleStart)
  })

  it('refetches when the selected cycle moves the window in a scoped range', async () => {
    const onFetchPagedTransactions = vi.fn().mockResolvedValue({
      items: [], total: 0, page: 1, pageSize: 10,
    })
    const { rerender } = renderHook(
      ({ selectedYear }) => useLedgerView({
        transactions: [], categories: [], selectedMonth: 'Aug', selectedYear,
        cycleDay: 28, isMobile: false, showAllCycles: true, cyclesRange: 'yearly',
        onFetchPagedTransactions, onDeleteTransaction: vi.fn(),
        hideSensitive: false, formRef: { current: null },
      }),
      { initialProps: { selectedYear: 2026 } },
    )

    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenCalledTimes(1))
    expect(onFetchPagedTransactions.mock.calls[0][0].startDate).toContain('2026')

    rerender({ selectedYear: 2025 })

    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenCalledTimes(2))
    expect(onFetchPagedTransactions.mock.calls[1][0].startDate).toContain('2025')
  })

  it('shows matching unsynced entries separately and keeps saved rows authoritative', async () => {
    const pending = baseTransaction('pending', true)
    const saved = baseTransaction('saved')
    const onFetchPagedTransactions = vi.fn().mockResolvedValue({
      items: [pending, saved], total: 2, page: 1, pageSize: 10,
    })
    const { result } = renderHook(() => useLedgerView({
      transactions: [pending], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
      cycleDay: 28, isMobile: false, showAllCycles: true, onFetchPagedTransactions,
      onDeleteTransaction: vi.fn(), hideSensitive: false, formRef: { current: null },
    }))

    await waitFor(() => expect(result.current.serverResult).not.toBeNull())
    expect(result.current.syncingTransactions.map(transaction => transaction.id)).toEqual(['pending'])
    expect(result.current.displayTransactions.map(transaction => transaction.id)).toEqual(['saved'])
    expect(result.current.serverResult?.total).toBe(2)
  })

  it('retains a recoverable server error instead of rejecting the effect', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const onFetchPagedTransactions = vi.fn().mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useLedgerView({
      transactions: [], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
      cycleDay: 28, isMobile: false, showAllCycles: true, onFetchPagedTransactions,
      incomingReloadFilter: 'partly-repaid',
      onDeleteTransaction: vi.fn(), hideSensitive: false, formRef: { current: null },
    }))

    await waitFor(() => expect(result.current.serverError).toContain('try again'))
    await act(() => result.current.retryServerFetch())
    expect(onFetchPagedTransactions).toHaveBeenCalledTimes(2)
    expect(onFetchPagedTransactions).toHaveBeenLastCalledWith(expect.objectContaining({
      reloadFilter: 'partly-repaid',
    }))
  })

  it('withdraws the superseded page instead of showing it while the next one loads', async () => {
    const pageOne = baseTransaction('page-1-row')
    const pageTwo = baseTransaction('page-2-row')
    let releaseSecondPage: ((value: unknown) => void) | undefined
    const onFetchPagedTransactions = vi.fn()
      // Total spans more than one page at the all-cycles page size, so page 2 is real and the
      // out-of-range clamp cannot pull the request back to page 1.
      .mockResolvedValueOnce({ items: [pageOne], total: 250, page: 1, pageSize: 10 })
      .mockImplementationOnce(() => new Promise(resolve => {
        releaseSecondPage = resolve
      }))

    const { result } = renderHook(() => useLedgerView({
      transactions: [], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
      cycleDay: 28, isMobile: false, showAllCycles: true, onFetchPagedTransactions,
      onDeleteTransaction: vi.fn(), hideSensitive: false, formRef: { current: null },
    }))

    await waitFor(() => expect(result.current.displayTransactions.map(t => t.id)).toEqual(['page-1-row']))

    act(() => result.current.setCurrentPage(2))
    await waitFor(() => expect(result.current.serverIsFetching).toBe(true))

    expect(result.current.serverIsReplacingRows).toBe(true)
    expect(result.current.displayTransactions).toEqual([])

    await act(async () => {
      releaseSecondPage?.({ items: [pageTwo], total: 250, page: 2, pageSize: 10 })
    })

    await waitFor(() => expect(result.current.displayTransactions.map(t => t.id)).toEqual(['page-2-row']))
    expect(result.current.serverIsReplacingRows).toBe(false)
  })

  it('shows loading for a rows-per-page change as well as a page turn', async () => {
    const row = baseTransaction('row')
    let releaseResize: ((value: unknown) => void) | undefined
    const onFetchPagedTransactions = vi.fn()
      .mockResolvedValueOnce({ items: [row], total: 1, page: 1, pageSize: 10 })
      .mockImplementationOnce(() => new Promise(resolve => {
        releaseResize = resolve
      }))

    const { result } = renderHook(() => useLedgerView({
      transactions: [], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
      cycleDay: 28, isMobile: false, showAllCycles: true, onFetchPagedTransactions,
      onDeleteTransaction: vi.fn(), hideSensitive: false, formRef: { current: null },
    }))

    await waitFor(() => expect(result.current.displayTransactions.map(t => t.id)).toEqual(['row']))

    act(() => result.current.setPageSize(25))
    await waitFor(() => expect(result.current.serverIsReplacingRows).toBe(true))
    expect(result.current.displayTransactions).toEqual([])
    expect(onFetchPagedTransactions).toHaveBeenLastCalledWith(expect.objectContaining({ pageSize: 25 }))

    await act(async () => {
      releaseResize?.({ items: [row], total: 1, page: 1, pageSize: 25 })
    })
    expect(result.current.serverIsReplacingRows).toBe(false)
  })

  it('keeps rows on screen for a background revalidation after a sync', async () => {
    const row = baseTransaction('row')
    let releaseRevalidation: ((value: unknown) => void) | undefined
    const onFetchPagedTransactions = vi.fn()
      .mockResolvedValueOnce({ items: [row], total: 1, page: 1, pageSize: 10 })
      .mockImplementationOnce(() => new Promise(resolve => {
        releaseRevalidation = resolve
      }))

    const { result, rerender } = renderHook(
      ({ activeSyncId }) => useLedgerView({
        transactions: [], categories: [], selectedMonth: 'Aug', selectedYear: 2026,
        cycleDay: 28, isMobile: false, showAllCycles: true, onFetchPagedTransactions,
        incomingReloadFilter: 'complete',
        onDeleteTransaction: vi.fn(), hideSensitive: false, formRef: { current: null },
        activeSyncId,
      }),
      { initialProps: { activeSyncId: null as string | null } },
    )

    await waitFor(() => expect(result.current.displayTransactions.map(t => t.id)).toEqual(['row']))

    rerender({ activeSyncId: 'op-1' })
    rerender({ activeSyncId: null })

    await waitFor(() => expect(result.current.serverIsFetching).toBe(true))
    expect(onFetchPagedTransactions).toHaveBeenLastCalledWith(expect.objectContaining({
      reloadFilter: 'complete',
    }))
    expect(result.current.serverIsReplacingRows).toBe(false)
    expect(result.current.displayTransactions.map(t => t.id)).toEqual(['row'])

    await act(async () => {
      releaseRevalidation?.({ items: [row], total: 1, page: 1, pageSize: 10 })
    })
  })

  // A bulk move's targetId is synthetic, so retention keyed on it matched no row and the moved
  // salary plus its four generated children blinked out between dispatch and the refresh.
  it('holds a moved parent and its split rows on screen until the refresh lands', async () => {
    const parent = baseTransaction('tx-1')
    const children = ['Essentials', 'Growth', 'Stability', 'Rewards']
      .map(bucket => baseTransaction(`tx-1-split-${bucket}`))
    const movedRows = [parent, ...children].map(row => ({ ...row, date: '2026-08-25' }))

    let releaseRevalidation: ((value: unknown) => void) | undefined
    const onFetchPagedTransactions = vi.fn()
      .mockResolvedValueOnce({ items: [parent, ...children], total: 5, page: 1, pageSize: 10 })
      .mockImplementationOnce(() => new Promise(resolve => {
        releaseRevalidation = resolve
      }))

    const moveOp: QueuedOp = {
      id: 'op-move-1',
      entity: 'transaction',
      type: 'bulkMove',
      targetId: 'move-123',
      createdAt: 1,
      retryCount: 0,
      payload: {
        moves: [{ id: 'tx-1', targetDate: '2026-08-25' }],
        beforeSnapshots: [{ id: 'tx-1', date: '2026-08-20' }],
      },
    }

    const { result, rerender } = renderHook(
      ({ activeSyncId, operations }) => useLedgerView({
        transactions: movedRows, categories: [], selectedMonth: 'Aug', selectedYear: 2026,
        cycleDay: 28, isMobile: false, showAllCycles: true, onFetchPagedTransactions,
        onDeleteTransaction: vi.fn(), hideSensitive: false, formRef: { current: null },
        activeSyncId, operations,
      }),
      { initialProps: { activeSyncId: null as string | null, operations: [] as typeof moveOp[] } },
    )

    await waitFor(() => expect(result.current.displayTransactions.length).toBe(5))

    // Dispatch in flight, then completed-but-not-yet-refreshed: the operation stays in activeOps
    // with isCompleted, which is exactly the window the rows used to vanish in.
    rerender({ activeSyncId: 'move-123', operations: [moveOp] })
    rerender({ activeSyncId: null, operations: [{ ...moveOp, isCompleted: true }] })

    await waitFor(() => expect(result.current.serverIsFetching).toBe(true))
    expect(result.current.serverIsReplacingRows).toBe(false)
    expect(result.current.syncingTransactions.map(t => String(t.id)).sort()).toEqual(
      ['tx-1', 'tx-1-split-Essentials', 'tx-1-split-Growth', 'tx-1-split-Rewards', 'tx-1-split-Stability'],
    )

    await act(async () => {
      releaseRevalidation?.({ items: movedRows, total: 5, page: 1, pageSize: 10 })
    })

    // The refresh succeeded, so the outbox drops the completed operation. The rows hand over from
    // the retained list to the server list without passing through a frame that shows neither.
    rerender({ activeSyncId: null, operations: [] })
    expect(result.current.syncingTransactions).toEqual([])
    expect(result.current.displayTransactions.length).toBe(5)
  })

  it('supports multi-type filtering and resets to All Types when all 3 are selected', () => {
    const inflow: Transaction = {
      id: 'tx-inflow',
      date: '2026-08-29',
      description: 'Income',
      category: 'Salary',
      ledgerCategory: 'Income',
      amount: 1000,
    }
    const outflow: Transaction = {
      id: 'tx-outflow',
      date: '2026-08-30',
      description: 'Groceries',
      category: 'Food',
      ledgerCategory: 'Essentials',
      amount: -50,
    }
    const transfer: Transaction = {
      id: 'tx-transfer',
      date: '2026-08-31',
      description: 'Fund move',
      category: 'Transfer',
      ledgerCategory: 'Transfer:Essentials->Rewards',
      amount: 50,
    }

    const { result } = renderHook(() =>
      useLedgerView({
        transactions: [inflow, outflow, transfer],
        categories: [],
        selectedMonth: 'Aug',
        selectedYear: 2026,
        cycleDay: 28,
        isMobile: false,
        showAllCycles: false,
        onDeleteTransaction: vi.fn(),
        hideSensitive: false,
        formRef: { current: null },
      })
    )

    // Initially all 3 displayed
    expect(result.current.displayTransactions.length).toBe(3)

    // Select inflow
    act(() => {
      result.current.handleToggleTxType('inflow')
    })
    expect(result.current.displayTransactions.map(t => t.id)).toEqual(['tx-inflow'])

    // Select outflow as well (inflow + outflow)
    act(() => {
      result.current.handleToggleTxType('outflow')
    })
    expect(result.current.displayTransactions.map(t => t.id).sort()).toEqual(['tx-inflow', 'tx-outflow'])

    // Select transfer as well (all 3 selected -> resets to all 3 deselected / All types)
    act(() => {
      result.current.handleToggleTxType('transfer')
    })
    expect(result.current.selectedTxTypeFilter).toEqual([])
    expect(result.current.displayTransactions.length).toBe(3)
  })

  it('filters by stability put-back records in useLedgerView', () => {
    const putBack: Transaction = {
      id: 'tx-putback',
      date: '2026-08-29',
      description: 'Emergency repair',
      category: 'Emergency',
      ledgerCategory: 'Stability',
      amount: -300,
      stabilityReloadIntent: 'Required',
    }
    const spentForGood: Transaction = {
      id: 'tx-spent',
      date: '2026-08-30',
      description: 'Permanent spend',
      category: 'Emergency',
      ledgerCategory: 'Stability',
      amount: -200,
      stabilityReloadIntent: 'NotRequired',
    }

    const { result } = renderHook(() =>
      useLedgerView({
        transactions: [putBack, spentForGood],
        categories: [],
        selectedMonth: 'Aug',
        selectedYear: 2026,
        cycleDay: 28,
        isMobile: false,
        incomingReloadFilter: 'put-back',
        showAllCycles: false,
        onDeleteTransaction: vi.fn(),
        hideSensitive: false,
        formRef: { current: null },
      })
    )

    expect(result.current.displayTransactions.map(t => t.id)).toEqual(['tx-putback'])
  })

  it('carries active filters both ways when switching between this cycle and all cycles', async () => {
    const onFetchPagedTransactions = vi.fn().mockResolvedValue({
      items: [], total: 0, page: 1, pageSize: 10,
    })
    const foodTx: Transaction = {
      id: 'tx-food',
      date: '2026-08-29',
      description: 'Coffee',
      category: 'Food',
      ledgerCategory: 'Essentials',
      amount: -15,
      accountId: 'acc-1',
    }
    const otherTx: Transaction = {
      id: 'tx-other',
      date: '2026-08-30',
      description: 'Coffee beans',
      category: 'Food',
      ledgerCategory: 'Essentials',
      amount: -45,
      accountId: 'acc-2',
    }

    const { result, rerender } = renderHook(
      ({ showAllCycles }) => useLedgerView({
        transactions: [foodTx, otherTx],
        categories: [{ id: 'cat-1', name: 'Food', type: 'outflow' }, { id: 'cat-2', name: 'Transport', type: 'outflow' }],
        selectedMonth: 'Aug',
        selectedYear: 2026,
        cycleDay: 28,
        isMobile: false,
        showAllCycles,
        onFetchPagedTransactions,
        onDeleteTransaction: vi.fn(),
        hideSensitive: false,
        formRef: { current: null },
      }),
      { initialProps: { showAllCycles: false } },
    )

    // Configure filters in this-cycle mode
    act(() => {
      result.current.handleToggleFilter('Food')
      result.current.handleToggleAccount('acc-1')
      result.current.setSearchTerm('Coffee')
      result.current.setSearchMode('exact')
      result.current.setSelectedMinAmount('10')
    })
    expect(result.current.displayTransactions.map(t => t.id)).toEqual(['tx-food'])

    // Switch to all-cycles mode: active filters must carry into server fetch
    rerender({ showAllCycles: true })
    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenCalledTimes(1))
    expect(onFetchPagedTransactions).toHaveBeenLastCalledWith(expect.objectContaining({
      categories: ['Food'],
      accountIds: ['acc-1'],
      search: 'Coffee',
      searchMode: 'exact',
      minAmount: 10,
    }))

    // Modify and apply filters in all-cycles mode, then return to this-cycle mode
    act(() => {
      result.current.handleToggleAccount('acc-1')
      result.current.handleToggleAccount('acc-2')
      result.current.setPendingMinAmount('40')
    })
    act(() => {
      result.current.handleApplyFilters()
      result.current.handlePendingSearchModeChange('contains')
    })
    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenLastCalledWith(expect.objectContaining({
      accountIds: ['acc-2'],
      minAmount: 40,
      searchMode: 'contains',
    })))

    rerender({ showAllCycles: false })
    expect(result.current.selectedAccountIds).toEqual(['acc-2'])
    expect(result.current.selectedMinAmount).toBe('40')
    expect(result.current.searchMode).toBe('contains')
    expect(result.current.displayTransactions.map(t => t.id)).toEqual(['tx-other'])
  })

  it('reverts unapplied popover drafts on close in all-cycles mode and keeps search drafts when applying', async () => {
    const onFetchPagedTransactions = vi.fn().mockResolvedValue({
      items: [], total: 0, page: 1, pageSize: 10,
    })
    const { result, rerender } = renderHook(
      ({ incomingFilters }: { incomingFilters: string[] }) => useLedgerView({
        transactions: [],
        categories: [{ id: 'cat-1', name: 'Food', type: 'outflow' }, { id: 'cat-2', name: 'Health', type: 'outflow' }],
        incomingFilters,
        selectedMonth: 'Aug',
        selectedYear: 2026,
        cycleDay: 28,
        isMobile: false,
        showAllCycles: true,
        onFetchPagedTransactions,
        onDeleteTransaction: vi.fn(),
        hideSensitive: false,
        formRef: { current: null },
      }),
      { initialProps: { incomingFilters: [] as string[] } },
    )

    await waitFor(() => expect(onFetchPagedTransactions).toHaveBeenCalledTimes(1))

    // Draft a category filter, then close the dropdown without applying -> must revert
    act(() => {
      result.current.handleFilterDropdownOpenChange(true)
      result.current.handleToggleFilter('Health')
    })
    expect(result.current.pendingFilters).toEqual(['Health'])
    act(() => result.current.handleFilterDropdownOpenChange(false))
    expect(result.current.pendingFilters).toEqual([])

    // Type a draft search term, then apply a category filter and echo route state back -> draft search survives
    act(() => {
      result.current.setPendingSearchTerm('unsubmitted query')
      result.current.handleToggleFilter('Food')
    })
    act(() => result.current.handleApplyFilters())
    rerender({ incomingFilters: ['Food'] })
    expect(result.current.appliedFilters).toEqual(['Food'])
    expect(result.current.pendingSearchTerm).toBe('unsubmitted query')
  })

  it('updates pending syncing rows when exact searchMode toggles in all-cycles mode and allows lone category filtering', async () => {
    const onFetchPagedTransactions = vi.fn().mockResolvedValue({
      items: [], total: 0, page: 1, pageSize: 10,
    })
    const exactPending: Transaction = {
      id: 'pending-exact',
      date: '2026-08-20',
      description: 'Badminton',
      category: 'Sports',
      ledgerCategory: 'Essentials',
      amount: -20,
      isPendingSync: true,
    }
    const partialPending: Transaction = {
      id: 'pending-partial',
      date: '2026-08-20',
      description: 'Badminton String',
      category: 'Sports',
      ledgerCategory: 'Essentials',
      amount: -35,
      isPendingSync: true,
    }

    const { result } = renderHook(() => useLedgerView({
      transactions: [exactPending, partialPending],
      categories: [{ id: 'cat-only', name: 'Sports', type: 'outflow' }],
      incomingFilters: ['stability'],
      selectedMonth: 'Aug',
      selectedYear: 2026,
      cycleDay: 28,
      isMobile: false,
      showAllCycles: true,
      onFetchPagedTransactions,
      onDeleteTransaction: vi.fn(),
      hideSensitive: false,
      formRef: { current: null },
    }))

    // Deep-linked lowercase bucket is canonicalized for UI matching
    expect(result.current.appliedFilters).toEqual(['Stability'])

    // Lone category can still be selected without auto-clearing
    act(() => result.current.handleToggleFilter('Sports'))
    expect(result.current.pendingFilters).toEqual(['Stability', 'Sports'])

    // Clear bucket filter, search 'Badminton', then switch searchMode to 'exact'
    act(() => {
      result.current.handleClearFilters()
      result.current.setPendingSearchTerm('Badminton')
    })
    act(() => result.current.handleServerSearch())
    expect(result.current.syncingTransactions.map(t => t.id).sort()).toEqual(['pending-exact', 'pending-partial'])

    act(() => result.current.handlePendingSearchModeChange('exact'))
    expect(result.current.syncingTransactions.map(t => t.id)).toEqual(['pending-exact'])
  })
})
