import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTransactionForm, type UseTransactionFormOptions } from './useTransactionForm'

const apiMocks = vi.hoisted(() => ({
  startReceiptScan: vi.fn(),
}))

vi.mock('../../../lib/api', () => ({
  startReceiptScan: apiMocks.startReceiptScan,
  suggestTransactionCategories: vi.fn(),
  suggestTransactionNotes: vi.fn(),
}))

vi.mock('../../../lib/api/documents', () => ({
  listAllDocumentsForTransaction: vi.fn().mockResolvedValue([]),
  getTaxReliefCategories: vi.fn().mockResolvedValue([]),
  downloadDocument: vi.fn(),
}))

function createOptions(overrides: Partial<UseTransactionFormOptions> = {}): UseTransactionFormOptions {
  return {
    categories: [{ id: 'food', name: 'Food' }],
    currency: 'MYR',
    hideSensitive: false,
    autocompleteSuggestions: [],
    transactions: [],
    essentialsAlloc: 0.5,
    growthAlloc: 0.25,
    stabilityAlloc: 0.15,
    rewardsAlloc: 0.1,
    cycleDay: 28,
    stabilityBalance: 0,
    stabilityTarget: 10_000,
    stabilityOverflowRedirect: 'Rewards',
    onAddTransaction: vi.fn(),
    onUpdateTransaction: vi.fn(),
    onReceiptScanStarted: vi.fn(),
    onReceiptScanCleared: vi.fn(),
    activeScanJobIds: [],
    ...overrides,
  }
}

describe('useTransactionForm receipt cleanup', () => {
  beforeEach(() => {
    apiMocks.startReceiptScan.mockReset()
  })

  it('issues one clear callback when cancelling an active scan', async () => {
    apiMocks.startReceiptScan.mockResolvedValue({ scanId: 'scan-pending', status: 'queued' })
    const onReceiptScanCleared = vi.fn()
    const options = createOptions({ onReceiptScanCleared })
    const { result } = renderHook(() => useTransactionForm(options))

    await act(async () => {
      await result.current.scanner.handleScanReceipt(
        new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' }),
      )
    })

    act(() => {
      result.current.handleCloseForm()
    })

    expect(onReceiptScanCleared).toHaveBeenCalledTimes(1)
    expect(onReceiptScanCleared).toHaveBeenCalledWith('scan-pending')
  })

  it('opens a fresh outflow prefilled from a confirmed receipt share', () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      accounts: [
        { id: 'essentials-main', name: 'Main', bucket: 'Essentials', remaining: 0, isArchived: false },
        { id: 'essentials-card', name: 'Card', bucket: 'Essentials', remaining: 0, isArchived: false },
      ] as UseTransactionFormOptions['accounts'],
    })))

    act(() => {
      result.current.openWithDraft({
        description: 'Shared Dinner',
        amount: 23.2,
        date: '2026-07-28',
        category: 'Food',
        ledgerCategory: 'Essentials',
        txType: 'outflow',
        accountId: 'essentials-card',
      })
    })

    expect(result.current.state.showAddForm).toBe(true)
    expect(result.current.state.mode).toBe('create')
    expect(result.current.state.description).toBe('Shared Dinner')
    expect(result.current.state.amount).toBe('23.20')
    expect(result.current.state.date).toBe('2026-07-28')
    expect(result.current.state.category).toBe('Food')
    expect(result.current.state.ledgerCategory).toBe('Essentials')
    expect(result.current.state.transactionType).toBe('outflow')
    expect(result.current.state.accountId).toBe('essentials-card')
  })

  it('drops a reserved category and an invalid bucket from a completed receipt scan instead of guessing', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      autoOpenAddForm: true,
      categories: [
        { id: 'transfer', name: 'Transfer' },
        { id: 'food', name: 'Food' },
        { id: 'other', name: 'Other' },
      ],
      receiptScanDraft: {
        jobId: 'legacy-scan',
        result: {
          description: 'Lunch', amount: 12, date: '2026-07-28', category: 'Transfer',
          ledgerCategory: 'Income' as any, txType: 'transfer' as any, confidence: 0.9,
        },
      },
    })))

    await waitFor(() => expect(result.current.state.showAddForm).toBe(true))
    expect(result.current.state.transactionType).toBe('outflow')
    expect(result.current.state.category).toBe('')
    expect(result.current.state.ledgerCategory).toBe('')
  })

  // The completion toast's "Review" action flags autoOpenAddForm, which schedules a
  // deferred openFresh() on the next frame. That blank-create dispatch must not land on
  // top of the scan the same flag just caused to be applied.
  it('keeps a scanned receipt applied after the deferred auto-open frame runs', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      autoOpenAddForm: true,
      categories: [
        { id: 'food', name: 'Food' },
        { id: 'other', name: 'Other' },
      ],
      receiptScanDraft: {
        jobId: 'toast-review-scan',
        result: {
          description: 'Corner Cafe', amount: 42.5, date: '2026-07-28', category: 'Food',
          ledgerCategory: 'Essentials', txType: 'outflow', confidence: 0.9,
        },
      },
    })))

    await waitFor(() => expect(result.current.state.showAddForm).toBe(true))
    await act(async () => {
      await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    })

    expect(result.current.state.showAddForm).toBe(true)
    expect(result.current.state.description).toBe('Corner Cafe')
    expect(result.current.state.amount).toBe('42.50')
    expect(result.current.state.category).toBe('Food')
  })

  // Privacy mode closes any create-mode form on the next commit, and closing one clears its
  // scan job. Applying a draft while masked therefore both flashed the scanned amount and
  // destroyed the scan; it has to wait for the mask to come off instead.
  it('holds a scanned receipt back while sensitive mode is on, then applies it', async () => {
    const onReceiptScanCleared = vi.fn()
    const options = createOptions({
      hideSensitive: true,
      autoOpenAddForm: true,
      onReceiptScanCleared,
      receiptScanDraft: {
        jobId: 'masked-scan',
        result: {
          description: 'Corner Cafe', amount: 42.5, date: '2026-07-28', category: 'Food',
          ledgerCategory: 'Essentials', txType: 'outflow', confidence: 0.9,
        },
      },
    })
    const { result, rerender } = renderHook(props => useTransactionForm(props), { initialProps: options })

    await act(async () => {
      await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    })
    expect(result.current.state.showAddForm).toBe(false)
    expect(result.current.state.description).toBe('')
    expect(onReceiptScanCleared).not.toHaveBeenCalled()

    rerender({ ...options, hideSensitive: false })
    await waitFor(() => expect(result.current.state.showAddForm).toBe(true))
    expect(result.current.state.description).toBe('Corner Cafe')
  })

  it('opens the blank editor while the server privacy preference is pending', () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      hideSensitive: true,
      sensitivePreferenceStatus: 'pending',
    })))

    act(() => {
      result.current.openFresh('outflow')
    })

    expect(result.current.state.showAddForm).toBe(true)
    expect(result.current.state.transactionType).toBe('outflow')
  })

  it('preserves scanned category on inflow receipt instead of overwriting with Salary', () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      categories: [
        { id: 'salary', name: 'Salary' },
        { id: 'refund', name: 'Refund' },
      ],
    })))

    act(() => {
      result.current.dispatch({
        type: 'APPLY_RECEIPT',
        payload: {
          description: 'Store Refund',
          amount: 50,
          txType: 'inflow',
          category: 'Refund',
          date: '2026-07-28',
        },
        todayDate: '2026-07-28',
      })
    })

    expect(result.current.state.transactionType).toBe('inflow')
    expect(result.current.state.category).toBe('Refund')
    // The scan named no bucket, so none is chosen for the user.
    expect(result.current.state.ledgerCategory).toBe('')
  })

  // A new inflow starts with neither a category nor a bucket; whatever the user then picks stays.
  it('keeps a manually chosen category on an inflow', () => {
    const options = createOptions({
      categories: [
        { id: 'salary', name: 'Salary' },
        { id: 'bonus', name: 'Bonus' },
      ],
    })
    const { result } = renderHook(() => useTransactionForm(options))

    act(() => {
      result.current.openFresh('inflow')
    })
    expect(result.current.state.category).toBe('')

    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'category', value: 'Bonus' })
    })

    expect(result.current.state.category).toBe('Bonus')
  })

  it('keeps a direct bucket deposit ledger category on an inflow', () => {
    const options = createOptions()
    const { result } = renderHook(() => useTransactionForm(options))

    act(() => {
      result.current.openFresh('inflow')
    })
    expect(result.current.state.ledgerCategory).toBe('')

    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Rewards' })
    })

    expect(result.current.state.ledgerCategory).toBe('Rewards')
  })

  it('still opens an explicit quick-add transaction type when a masked scan draft is waiting', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      hideSensitive: true,
      autoOpenAddForm: true,
      autoOpenTxType: 'outflow',
      receiptScanDraft: {
        jobId: 'masked-scan',
        result: {
          description: 'Corner Cafe', amount: 42.5, date: '2026-07-28', category: 'Food',
          ledgerCategory: 'Essentials', txType: 'outflow', confidence: 0.9,
        },
      },
    })))

    await act(async () => {
      await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    })

    expect(result.current.state.showAddForm).toBe(true)
    expect(result.current.state.transactionType).toBe('outflow')
    expect(result.current.state.description).toBe('')
  })
})

describe('a receipt scan and the entry it belongs to', () => {
  const accounts = [
    { id: 'essentials-main', name: 'Main', bucket: 'Essentials', remaining: 0, isArchived: false },
    { id: 'essentials-card', name: 'Card', bucket: 'Essentials', remaining: 0, isArchived: false },
    { id: 'rewards-main', name: 'Fun', bucket: 'Rewards', remaining: 0, isArchived: false },
    { id: 'rewards-card', name: 'Fun card', bucket: 'Rewards', remaining: 0, isArchived: false },
  ] as UseTransactionFormOptions['accounts']
  const saved = {
    id: 'saved-1', date: '2026-07-03', description: 'Petrol', category: 'Transport',
    ledgerCategory: 'Essentials', amount: -80, accountId: 'essentials-card',
  }
  const scanOptions = (overrides: Partial<UseTransactionFormOptions> = {}) => createOptions({
    accounts,
    categories: [
      { id: 'food', name: 'Food' },
      { id: 'transport', name: 'Transport' },
      { id: 'salary', name: 'Salary', type: 'inflow' },
    ],
    ...overrides,
  })
  const receipt = (overrides: Record<string, unknown> = {}) => ({
    description: 'Corner Cafe', amount: 42.5, date: '2026-07-28', category: 'Food',
    ledgerCategory: 'Essentials' as const, txType: 'outflow' as const, confidence: 0.9, ...overrides,
  })
  const pickFile = () => new File(['receipt'], 'receipt.jpg', { type: 'image/jpeg' })

  beforeEach(() => {
    apiMocks.startReceiptScan.mockReset()
    apiMocks.startReceiptScan.mockResolvedValue({ scanId: 'scan-1', status: 'queued' })
  })

  it('opens a finished receipt as a new entry after an edit was closed, never as that old entry', async () => {
    const options = scanOptions()
    const { result, rerender } = renderHook(props => useTransactionForm(props), { initialProps: options })
    await act(async () => { result.current.handleStartEdit(saved) })
    await act(async () => { await result.current.handleCloseForm() })

    rerender({
      ...options,
      autoOpenAddForm: true,
      receiptScanDraft: { jobId: 'toast-scan', result: receipt() },
    })
    await waitFor(() => expect(result.current.state.showAddForm).toBe(true))

    expect(result.current.state.mode).toBe('create')
    expect(result.current.state.editingId).toBeNull()
    expect(result.current.state.description).toBe('Corner Cafe')
  })

  it('fills the entry being edited when the scan was started from it, keeping what the receipt does not say', async () => {
    const options = scanOptions()
    const { result, rerender } = renderHook(props => useTransactionForm(props), { initialProps: options })
    await act(async () => { result.current.handleStartEdit(saved) })
    await act(async () => { await result.current.scanner.handleScanReceipt(pickFile()) })
    expect(result.current.scanner.isScanning).toBe(true)

    rerender({
      ...options,
      activeScanJobIds: ['scan-1'],
      receiptScanDraft: { jobId: 'scan-1', result: receipt({ date: null, category: null, ledgerCategory: null }) as any },
    })
    await waitFor(() => expect(result.current.state.description).toBe('Corner Cafe'))

    expect(result.current.scanner.isScanning).toBe(false)
    expect(result.current.state.mode).toBe('edit')
    expect(result.current.state.editingId).toBe('saved-1')
    expect(result.current.state.amount).toBe('42.50')
    expect(result.current.state.date).toBe('2026-07-03')
    expect(result.current.state.category).toBe('Transport')
    expect(result.current.state.accountId).toBe('essentials-card')
  })

  it('drops the scan of an edit that is closed before the receipt is read', async () => {
    const onReceiptScanCleared = vi.fn()
    const options = scanOptions({ onReceiptScanCleared })
    const { result } = renderHook(props => useTransactionForm(props), { initialProps: options })
    await act(async () => { result.current.handleStartEdit(saved) })
    await act(async () => { await result.current.scanner.handleScanReceipt(pickFile()) })
    await act(async () => { await result.current.handleCloseForm() })

    expect(onReceiptScanCleared).toHaveBeenCalledWith('scan-1')
  })

  it('never turns money received into a spend when its receipt is scanned', async () => {
    const options = scanOptions()
    const { result, rerender } = renderHook(props => useTransactionForm(props), { initialProps: options })
    await act(async () => {
      result.current.handleStartEdit({
        ...saved, id: 'refund', description: 'Refund', category: 'Salary', amount: 80, ledgerCategory: 'Rewards', accountId: 'rewards-card',
      })
    })
    await act(async () => { await result.current.scanner.handleScanReceipt(pickFile()) })
    rerender({
      ...options,
      activeScanJobIds: ['scan-1'],
      receiptScanDraft: { jobId: 'scan-1', result: receipt() },
    })
    await waitFor(() => expect(result.current.state.description).toBe('Corner Cafe'))

    expect(result.current.state.transactionType).toBe('inflow')
    expect(result.current.state.category).toBe('Salary')
    expect(result.current.state.ledgerCategory).toBe('Rewards')
    expect(result.current.state.accountId).toBe('rewards-card')
  })

  it('leaves another open edit alone when an older scan finishes', async () => {
    const options = scanOptions()
    const { result, rerender } = renderHook(props => useTransactionForm(props), { initialProps: options })
    await act(async () => { result.current.handleStartEdit(saved) })

    rerender({
      ...options,
      autoOpenAddForm: true,
      receiptScanDraft: { jobId: 'older-scan', result: receipt() },
    })
    await act(async () => { await new Promise(resolve => requestAnimationFrame(() => resolve(null))) })

    expect(result.current.state.editingId).toBe('saved-1')
    expect(result.current.state.description).toBe('Petrol')
  })

  it('keeps the category, date and account picked before the scan when the receipt names none', async () => {
    const options = scanOptions()
    const { result, rerender } = renderHook(props => useTransactionForm(props), { initialProps: options })
    act(() => result.current.openFresh('outflow'))
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'category', value: 'Transport' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'date', value: '2026-07-10' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Essentials' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'accountId', value: 'essentials-card' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '12.00' })
    })
    await act(async () => { await result.current.scanner.handleScanReceipt(pickFile()) })
    rerender({
      ...options,
      activeScanJobIds: ['scan-1'],
      receiptScanDraft: { jobId: 'scan-1', result: receipt({ date: null, category: 'Unknown', amount: null, ledgerCategory: null }) as any },
    })
    await waitFor(() => expect(result.current.state.description).toBe('Corner Cafe'))

    expect(result.current.state).toMatchObject({
      category: 'Transport', date: '2026-07-10', ledgerCategory: 'Essentials', accountId: 'essentials-card', amount: '12.00',
    })
  })

  it('does not carry the last receipt into the next one', () => {
    const { result } = renderHook(props => useTransactionForm(props), { initialProps: scanOptions() })
    act(() => result.current.openFresh('outflow'))
    const apply = (payload: Record<string, unknown>) => act(() => result.current.dispatch({
      type: 'APPLY_RECEIPT', payload: { txType: 'outflow', ...payload }, todayDate: '2026-07-28',
    }))
    apply({ description: 'First', amount: 42.5, category: 'Food', date: '2026-07-01' })
    apply({ description: 'Second', amount: null, category: '', date: null })

    expect(result.current.state).toMatchObject({ description: 'Second', amount: '', category: '', date: '2026-07-28' })
  })
})
