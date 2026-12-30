import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useTransactionForm, type UseTransactionFormOptions } from './useTransactionForm'
import { setModalDraft } from '../../../lib/modalDrafts'
import { clearSessionSafeDrafts, markSessionSafeDrafts } from '../../../lib/sessionSafeDrafts'
import type { Transaction } from '../../../types'

vi.mock('../../../lib/api', () => ({
  startReceiptScan: vi.fn(),
  suggestTransactionCategories: vi.fn(),
  suggestTransactionNotes: vi.fn(),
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

describe('useTransactionForm stored draft', () => {
  beforeEach(() => {
    localStorage.clear()
    clearSessionSafeDrafts()
  })

  // The Ledger tab remounts this form on every navigation into the page, so a stored draft
  // must never reopen the sheet by itself -- it used to come back as "Edit Draft" each visit.
  it('stays closed on mount even when a draft from a previous session is stored', () => {
    setModalDraft('ledger-tx-form', {
      editorMode: 'create',
      editingTxId: null,
      description: 'Half typed coffee',
      amount: '12.00',
      txType: 'outflow',
      category: 'Food',
      ledgerCategory: 'Essentials',
      transferSource: 'Essentials',
      transferTarget: 'Rewards',
      date: '2026-08-20',
      accountId: '',
      counterAccountId: null,
      splitAccountIds: {},
      stabilityTopUpAccepted: false,
      stabilityTopUpAmount: '',
      stabilityReloadIntent: 'Unanswered',
    })

    const { result } = renderHook(() => useTransactionForm(createOptions()))

    expect(result.current.state.showAddForm).toBe(false)
    expect(result.current.state.mode).toBe('create')
    expect(result.current.state.description).toBe('')
  })

  it('offers an entry that was cut off on the next new one, and fills it in only when asked', async () => {
    const onAddTransaction = vi.fn()
    const first = renderHook(() => useTransactionForm(createOptions()))
    act(() => first.result.current.openFresh('outflow'))
    act(() => {
      first.result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Half typed coffee' })
      first.result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '12.00' })
      first.result.current.dispatch({ type: 'SET_FIELD', field: 'date', value: '2026-08-20' })
    })
    // The phone closes the app: nothing gets to tidy up.
    first.unmount()

    const { result } = renderHook(() => useTransactionForm(createOptions({ onAddTransaction })))
    act(() => result.current.openFresh('outflow'))
    expect(result.current.state.description).toBe('')
    expect(result.current.unfinishedEntry).toMatchObject({ description: 'Half typed coffee', amount: '12.00' })

    act(() => result.current.resumeUnfinishedEntry())
    expect(result.current.state).toMatchObject({
      mode: 'create', editingId: null, description: 'Half typed coffee', amount: '12.00', date: '2026-08-20',
    })
    expect(result.current.unfinishedEntry).toBeNull()

    await act(async () => { await result.current.handleCloseForm() })
    act(() => result.current.openFresh('outflow'))
    expect(result.current.unfinishedEntry).toBeNull()
  })

  it('keeps an offered entry safe until something new is typed, then lets it go', () => {
    const first = renderHook(() => useTransactionForm(createOptions()))
    act(() => first.result.current.openFresh('outflow'))
    act(() => first.result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '12.00' }))
    first.unmount()

    const second = renderHook(() => useTransactionForm(createOptions()))
    act(() => second.result.current.openFresh('outflow'))
    second.unmount()

    const { result } = renderHook(() => useTransactionForm(createOptions()))
    act(() => result.current.openFresh('outflow'))
    expect(result.current.unfinishedEntry).toMatchObject({ amount: '12.00' })
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Tea' }))
    expect(result.current.unfinishedEntry).toBeNull()
  })

  it('never offers what was left in an edit, a blank form or a hidden one', () => {
    setModalDraft('ledger-tx-form', { editorMode: 'edit', transactionType: 'outflow', description: 'Old', amount: '5.00' })
    const { result } = renderHook(() => useTransactionForm(createOptions()))
    act(() => result.current.openFresh('outflow'))
    expect(result.current.unfinishedEntry).toBeNull()

    setModalDraft('ledger-tx-form', { editorMode: 'create', transactionType: 'transfer', description: 'Transfer from Essentials to Rewards', amount: '' })
    const other = renderHook(() => useTransactionForm(createOptions()))
    act(() => other.result.current.openFresh('transfer'))
    expect(other.result.current.unfinishedEntry).toBeNull()

    setModalDraft('ledger-tx-form', { editorMode: 'create', transactionType: 'outflow', description: 'Lunch', amount: '5.00' })
    const hidden = renderHook(() => useTransactionForm(createOptions({ hideSensitive: true, sensitivePreferenceStatus: 'pending' })))
    act(() => hidden.result.current.openFresh('outflow'))
    expect(hidden.result.current.unfinishedEntry).toBeNull()
  })

  it('does not open a session-safe draft if authorization is cleared while attachments load', async () => {
    const draftId = 'draft-authorization-revoked'
    const draft = {
      id: draftId,
      description: 'Coffee',
      amount: -12,
      date: '2026-08-20',
      category: 'Food',
      ledgerCategory: 'Essentials',
      isPendingSync: true,
    } as Transaction
    markSessionSafeDrafts([draftId])
    let finishLoad!: (changes: { pending: []; unlinkIds: [] }) => void
    const onLoadDraftDocumentChanges = vi.fn(() => new Promise<{ pending: []; unlinkIds: [] }>(resolve => { finishLoad = resolve }))
    const onAddFormOpenChange = vi.fn()
    const { result } = renderHook(() => useTransactionForm(createOptions({
      hideSensitive: true,
      onLoadDraftDocumentChanges,
      onAddFormOpenChange,
    })))

    let opening!: Promise<void>
    act(() => { opening = result.current.handleStartDraft(draft) })
    act(() => { clearSessionSafeDrafts() })
    await act(async () => {
      finishLoad({ pending: [], unlinkIds: [] })
      await opening
    })

    expect(result.current.state.showAddForm).toBe(false)
    expect(onAddFormOpenChange).not.toHaveBeenCalledWith(true)
  })
})
