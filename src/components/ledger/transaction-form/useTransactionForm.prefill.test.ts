import { createElement, type ReactNode } from 'react'
import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTransactionForm, type UseTransactionFormOptions } from './useTransactionForm'
import { PurchaseCaptureContext, type PurchaseCaptureActions } from '../../../contexts/PurchaseCaptureContext'
import type { Transaction } from '../../../types'

vi.mock('../../../lib/api/documents', () => ({
  listAllDocumentsForTransaction: vi.fn().mockResolvedValue([]),
  getTaxReliefCategories: vi.fn().mockResolvedValue([]),
  downloadDocument: vi.fn(),
}))

vi.mock('../../../lib/api', () => ({
  startReceiptScan: vi.fn(),
  suggestTransactionCategories: vi.fn().mockResolvedValue([]),
  suggestTransactionNotes: vi.fn().mockResolvedValue([]),
}))

const CATEGORIES = [{ id: 'food', name: 'Food' }]

const createOptions = (overrides: Partial<UseTransactionFormOptions> = {}): UseTransactionFormOptions => ({
  categories: CATEGORIES,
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
  ...overrides,
})

const transaction = (id: string, amount = -10): Transaction => ({
  id,
  date: '2026-08-20',
  description: id,
  category: 'Food',
  ledgerCategory: 'Essentials',
  amount,
})

const share = { description: 'Shared receipt', amount: 42.5, date: '2026-08-21', txType: 'outflow' } as const

describe('transfer form changes', () => {
  it('keeps a custom description when the transfer route changes', () => {
    const { result } = renderHook(() => useTransactionForm(createOptions()))
    act(() => result.current.openFresh('transfer'))
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Essentials' }))
    expect(result.current.state.description).toBe('Transfer within Essentials')
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Move money before payday' }))
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Growth' }))
    expect(result.current.state.description).toBe('Move money before payday')
  })

  it('clears the account-move route when a transfer draft is changed to an outflow', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions()))
    await act(() => result.current.handleStartDraft({
      ...transaction('move-draft', 50), category: 'Transfer', ledgerCategory: 'AccountMove',
      accountId: 'bank', counterAccountId: 'card',
    }))
    act(() => result.current.changeTransactionType('outflow'))
    expect(result.current.state.transactionType).toBe('outflow')
    expect(result.current.state.ledgerCategory).toBe('')
    expect(result.current.state.counterAccountId).toBeNull()
  })
})

it('keeps the next-statement choice when reopening a card purchase draft', async () => {
  const card = { id: 'card', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', statementDay: 23, isArchived: false } as const
  const { result } = renderHook(() => useTransactionForm(createOptions({ accounts: [card as NonNullable<UseTransactionFormOptions['accounts']>[number]] })))
  await act(() => result.current.handleStartDraft({ ...transaction('card-draft'), accountId: card.id, postsNextStatement: true }))
  expect(result.current.state.postsNextStatement).toBe(true)
})

describe('applying a computed share to the transaction sheet', () => {
  it('opens a captured purchase without inventing missing date, amount, category, bucket or account', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      autoOpenPrefill: { captureId: 'capture', description: 'Coffee' },
      accounts: [{ id: 'one', name: 'Cash', bucket: 'Essentials', isArchived: false } as any],
    })))
    await act(async () => result.current.openFresh())
    expect(result.current.state.captureId).toBe('capture')
    expect(result.current.state.description).toBe('Coffee')
    expect(result.current.state.amount).toBe('')
    expect(result.current.state.date).toBe('')
    expect(result.current.state.category).toBe('')
    expect(result.current.state.ledgerCategory).toBe('')
    expect(result.current.state.accountId).toBeFalsy()
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Essentials' }))
    expect(result.current.state.accountId).toBeFalsy()
  })

  it('opens a captured transfer with empty categories and requires the reviewer to choose both accounts', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      autoOpenTxType: 'transfer',
      autoOpenPrefill: {
        captureId: 'transfer-capture',
        transactionType: 'transfer',
        transferSource: '',
        transferTarget: '',
        description: 'Transfer to savings',
      },
      accounts: [
        { id: 'essentials', name: 'Main', bucket: 'Essentials', isArchived: false } as any,
        { id: 'rewards', name: 'Savings', bucket: 'Rewards', isArchived: false } as any,
      ],
    })))

    await act(async () => result.current.openFresh())

    expect(result.current.state.captureId).toBe('transfer-capture')
    expect(result.current.state.transactionType).toBe('transfer')
    expect(result.current.state.transferSource).toBe('')
    expect(result.current.state.transferTarget).toBe('')
    expect(result.current.state.accountId).toBeFalsy()
    expect(result.current.state.counterAccountId).toBeFalsy()
  })
  it('opens a put-back transfer into Stability with its amount, without a capture', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      autoOpenTxType: 'transfer',
      autoOpenPrefill: {
        transactionType: 'transfer',
        transferTarget: 'Stability',
        amount: '180.00',
        description: 'Put back into Stability fund',
      },
    })))

    await act(async () => result.current.openFresh())

    expect(result.current.state.transactionType).toBe('transfer')
    expect(result.current.state.transferTarget).toBe('Stability')
    expect(result.current.state.amount).toBe('180.00')
    expect(result.current.state.description).toBe('Put back into Stability fund')
    expect(result.current.state.captureId).toBeFalsy()
  })

  it('edits an open edit in place instead of reopening a blank create', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions()))

    await act(async () => { result.current.handleStartEdit(transaction('tx-a')) })
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Dinner with Sam' })
    })

    act(() => result.current.applyPrefill({ ...share }))

    expect(result.current.state.mode).toBe('edit')
    expect(result.current.state.editingId).toBe('tx-a')
    expect(result.current.state.amount).toBe('42.50')
    expect(result.current.state.description).toBe('Shared receipt')
  })

  it('does not retype a saved inflow', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions()))

    await act(async () => { result.current.handleStartEdit(transaction('tx-in', 500)) })
    expect(result.current.state.transactionType).toBe('inflow')

    act(() => result.current.applyPrefill({ ...share }))

    expect(result.current.state.transactionType).toBe('inflow')
    expect(result.current.state.editingId).toBe('tx-in')
  })

  it('leaves the category to the person when the split names none', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({
      categories: [{ id: 'food', name: 'Food' }, { id: 'transport', name: 'Transport' }],
    })))

    act(() => result.current.applyPrefill({ ...share }))
    expect(result.current.state.category).toBe('')

    await act(async () => { result.current.handleStartEdit({ ...transaction('tx-a'), category: 'Transport' }) })
    act(() => result.current.applyPrefill({ ...share, date: undefined }))
    expect(result.current.state.category).toBe('Transport')
    expect(result.current.state.date).toBe('2026-08-20')
  })

  it('opens the draft tapped last when an earlier one is still loading its files', async () => {
    let releaseFirst: () => void = () => undefined
    const none = { pending: [], unlinkIds: [] }
    const { result } = renderHook(() => useTransactionForm(createOptions({
      onLoadDraftDocumentChanges: id => id === 'draft-1'
        ? new Promise(resolve => { releaseFirst = () => resolve(none) })
        : Promise.resolve(none),
    })))
    let first: Promise<void> = Promise.resolve()
    act(() => { first = result.current.handleStartDraft(transaction('draft-1')) })
    await act(async () => { await result.current.handleStartDraft(transaction('draft-2')) })
    await act(async () => { releaseFirst(); await first })

    expect(result.current.state.editingId).toBe('draft-2')
  })

  it('does not show the accounts of the last salary on the next one', async () => {
    const accounts = (['Essentials', 'Growth', 'Stability', 'Rewards'] as const).flatMap(bucket => [1, 2].map(number => ({
      id: `${bucket}-${number}`, name: `${bucket} ${number}`, bucket, remaining: 0, isArchived: false,
    }))) as unknown as UseTransactionFormOptions['accounts']
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts })))
    act(() => result.current.openFresh('inflow'))
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Income' })
      for (const bucket of ['Essentials', 'Growth', 'Stability', 'Rewards'] as const) {
        result.current.dispatch({ type: 'SET_SPLIT_ACCOUNT', bucket, accountId: `${bucket}-2` })
      }
    })
    await act(async () => { await result.current.handleCloseForm() })
    await act(async () => { result.current.handleStartEdit({ ...transaction('salary', 5000), ledgerCategory: 'Income' }) })

    expect(result.current.state.splitAccountIds).toEqual({ Essentials: '', Growth: '', Stability: '', Rewards: '' })
  })

  it('reads the accounts of a salary whose parts are in another cycle', async () => {
    const accounts = (['Essentials', 'Growth', 'Stability', 'Rewards'] as const).flatMap(bucket => [1, 2].map(number => ({
      id: `${bucket}-${number}`, name: `${bucket} ${number}`, bucket, remaining: 0, isArchived: false,
    }))) as unknown as UseTransactionFormOptions['accounts']
    const onFetchTransactionById = vi.fn(async (id: string) => {
      const bucket = id.split('-split-')[1]
      if (bucket === 'Growth') throw new Error('not found')
      return { ...transaction(id, 100), ledgerCategory: bucket, accountId: `${bucket}-2` }
    })
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, onFetchTransactionById })))
    await act(async () => { result.current.handleStartEdit({ ...transaction('salary', 5000), ledgerCategory: 'Income' }) })

    expect(result.current.state.splitAccountIds).toEqual({
      Essentials: 'Essentials-2', Growth: '', Stability: 'Stability-2', Rewards: 'Rewards-2',
    })
  })

  it('saves an entry once when its form is submitted twice at the same moment', async () => {
    const onAddTransaction = vi.fn().mockResolvedValue(undefined)
    const accounts = [{ id: 'bank', name: 'Bank', bucket: 'Essentials', remaining: 0, isArchived: false }] as unknown as UseTransactionFormOptions['accounts']
    const { result } = renderHook(() => useTransactionForm(createOptions({ onAddTransaction, accounts })))
    act(() => result.current.openFresh('outflow'))
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: '  Lunch ' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '12.00' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'category', value: 'Food' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Essentials' })
    })
    const submit = result.current.handleSubmit
    const event = () => ({ preventDefault: vi.fn(), currentTarget: document.createElement('form'), nativeEvent: {} }) as never
    await act(async () => { await Promise.all([submit(event()), submit(event())]) })

    expect(onAddTransaction).toHaveBeenCalledTimes(1)
    expect(onAddTransaction.mock.calls[0][0].description).toBe('Lunch')
  })

  it('opens a fresh create when no edit is on screen', () => {
    const { result } = renderHook(() => useTransactionForm(createOptions()))

    act(() => result.current.applyPrefill({ ...share }))

    expect(result.current.state.mode).toBe('create')
    expect(result.current.state.editingId).toBeNull()
    expect(result.current.state.amount).toBe('42.50')
    expect(result.current.state.transactionType).toBe('outflow')
  })

  it('opens a fresh create when the sheet was closed while still holding an edit', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions()))

    await act(async () => { result.current.handleStartEdit(transaction('tx-a')) })
    await act(async () => { result.current.handleCloseForm() })

    act(() => result.current.applyPrefill({ ...share }))

    expect(result.current.state.mode).toBe('create')
    expect(result.current.state.editingId).toBeNull()
  })
})

describe('picking a remembered description', () => {
  const accounts = [
    { id: 'bank', name: 'Bank', bucket: 'Essentials', isArchived: false } as any,
    { id: 'card', name: 'Card', bucket: 'Essentials', isArchived: false } as any,
  ]
  const history: Transaction[] = [{ ...transaction('earlier'), description: 'Grab', accountId: 'card' }]
  const suggestion = { description: 'Grab', category: 'Food', ledgerCategory: 'Essentials', txType: 'outflow' as const }

  it('selects the account last used for that description in a multi-account bucket', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, transactions: history })))
    await act(async () => result.current.openFresh())
    act(() => result.current.handleSelectSuggestion(suggestion))
    expect(result.current.state.ledgerCategory).toBe('Essentials')
    expect(result.current.state.accountId).toBe('card')
  })

  it('keeps an account the user already chose in that bucket', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, transactions: history })))
    await act(async () => result.current.openFresh())
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Essentials' }))
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'accountId', value: 'bank' }))
    act(() => result.current.handleSelectSuggestion(suggestion))
    expect(result.current.state.accountId).toBe('bank')
  })

  it('leaves the account empty when the description has no history', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, transactions: [] })))
    await act(async () => result.current.openFresh())
    act(() => result.current.handleSelectSuggestion(suggestion))
    expect(result.current.state.accountId).toBeFalsy()
  })
})

describe('saving and adding another', () => {
  const accounts = [{ id: 'bank', name: 'Bank', bucket: 'Essentials', isArchived: false } as any]
  const fill = (result: { current: ReturnType<typeof useTransactionForm> }) => {
    const set = (field: string, value: unknown) => result.current.dispatch({ type: 'SET_FIELD', field: field as any, value })
    act(() => {
      set('description', 'Lunch')
      set('amount', '12.50')
      set('date', '2026-11-20')
      set('ledgerCategory', 'Essentials')
      set('category', 'Food')
      set('accountId', 'bank')
    })
  }
  const submitEvent = (addAnother: boolean) => {
    const submitter = document.createElement('button')
    if (addAnother) submitter.setAttribute('data-add-another', 'true')
    const form = document.createElement('form')
    return { preventDefault: vi.fn(), currentTarget: form, nativeEvent: { submitter } } as any
  }

  it('keeps the sheet open on a blank entry that keeps only the date', async () => {
    const onAddTransaction = vi.fn()
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, onAddTransaction })))
    await act(async () => result.current.openFresh())
    fill(result)
    await act(async () => result.current.handleSubmit(submitEvent(true)))
    expect(onAddTransaction).toHaveBeenCalledTimes(1)
    expect(onAddTransaction.mock.calls[0][0]).toMatchObject({ description: 'Lunch', amount: -12.5, accountId: 'bank' })
    expect(onAddTransaction.mock.calls[0][2]).toEqual({ addAnother: true })
    expect(result.current.state.showAddForm).toBe(true)
    expect(result.current.state.mode).toBe('create')
    expect(result.current.state.date).toBe('2026-11-20')
    expect(result.current.state.description).toBe('')
    expect(result.current.state.amount).toBe('')
    expect(result.current.state.ledgerCategory).toBe('')
    expect(result.current.state.category).toBe('')
  })

  it('closes after an ordinary save', async () => {
    const onAddTransaction = vi.fn()
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, onAddTransaction })))
    await act(async () => result.current.openFresh())
    fill(result)
    await act(async () => result.current.handleSubmit(submitEvent(false)))
    expect(onAddTransaction).toHaveBeenCalledTimes(1)
    expect(result.current.state.showAddForm).toBe(false)
  })

  it('stays open with the entry intact when the save fails', async () => {
    const onAddTransaction = vi.fn().mockRejectedValue(new Error('offline'))
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, onAddTransaction })))
    await act(async () => result.current.openFresh())
    fill(result)
    await act(async () => result.current.handleSubmit(submitEvent(true)))
    expect(result.current.state.showAddForm).toBe(true)
    expect(result.current.state.description).toBe('Lunch')
    expect(result.current.state.errors.submit).toBeTruthy()
  })

  it('honors dismissal while a Save & new request is still running', async () => {
    let finishSave: (() => void) | undefined
    const onAddTransaction = vi.fn(() => new Promise<void>(resolve => { finishSave = resolve }))
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts, onAddTransaction })))
    await act(async () => result.current.openFresh())
    fill(result)

    let save: Promise<void>
    act(() => { save = result.current.handleSubmit(submitEvent(true)) })
    await act(async () => result.current.handleCloseForm())
    await act(async () => {
      finishSave?.()
      await save
    })

    expect(onAddTransaction).toHaveBeenCalledTimes(1)
    expect(result.current.state.showAddForm).toBe(false)
  })
})

describe('captured notification type switches and direct discard', () => {
  const accounts = [
    { id: 'acc-a', name: 'Bank A', bucket: 'Essentials', isArchived: false } as any,
    { id: 'acc-b', name: 'Bank B', bucket: 'Essentials', isArchived: false } as any,
    { id: 'acc-r', name: 'Rewards Vault', bucket: 'Rewards', isArchived: false } as any,
  ]
  const submitEvent = { preventDefault: vi.fn(), currentTarget: document.createElement('form'), nativeEvent: {} } as any
  const wrapWithCapture = (actions: PurchaseCaptureActions) => ({ children }: { children: ReactNode }) =>
    createElement(PurchaseCaptureContext.Provider, { value: actions }, children)

  it('completes a detected notification via capture.save when switched from outflow to an Account A -> Account B transfer', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const edit = vi.fn().mockResolvedValue(undefined)
    const discard = vi.fn().mockResolvedValue(true)
    const onAddTransaction = vi.fn()

    const { result } = renderHook(
      () => useTransactionForm(createOptions({
        accounts,
        onAddTransaction,
        autoOpenPrefill: {
          captureId: 'cap-transfer-1',
          captureSource: 'Example bank',
          captureNotices: ['Date taken from alert'],
          captureExcerpt: 'Transfer RM 88.50',
          description: 'Internal transfer',
          amount: '88.50',
          date: '2026-08-22',
          transactionType: 'outflow',
        },
      })),
      { wrapper: wrapWithCapture({ save, edit, discard }) },
    )

    await act(async () => result.current.openFresh())
    expect(result.current.state.captureId).toBe('cap-transfer-1')

    act(() => result.current.changeTransactionType('transfer'))
    expect(result.current.state.captureId).toBe('cap-transfer-1')
    expect(result.current.state.description).toBe('Internal transfer')
    expect(result.current.state.amount).toBe('88.50')
    expect(result.current.state.date).toBe('2026-08-22')
    expect(result.current.state.transferSource).toBe('')
    expect(result.current.state.transferTarget).toBe('')

    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferSource', value: 'Essentials' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Essentials' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'accountId', value: 'acc-a' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'counterAccountId', value: 'acc-b' })
    })

    await act(async () => result.current.handleSubmit(submitEvent))

    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('cap-transfer-1', expect.objectContaining({
      description: 'Internal transfer',
      amount: 88.5,
      date: '2026-08-22',
      category: 'Transfer',
      ledgerCategory: 'AccountMove',
      accountId: 'acc-a',
      counterAccountId: 'acc-b',
    }))
    expect(onAddTransaction).not.toHaveBeenCalled()
    expect(result.current.state.showAddForm).toBe(false)
  })

  it('discards a detected notification directly from the review form without saving stale edits', async () => {
    const save = vi.fn().mockResolvedValue(undefined)
    const edit = vi.fn().mockResolvedValue(undefined)
    const discard = vi.fn().mockResolvedValue(true)

    const { result } = renderHook(
      () => useTransactionForm(createOptions({
        accounts,
        autoOpenPrefill: {
          captureId: 'cap-discard-1',
          description: 'Duplicate alert',
          transactionType: 'outflow',
        },
      })),
      { wrapper: wrapWithCapture({ save, edit, discard }) },
    )

    await act(async () => result.current.openFresh())
    expect(result.current.canDiscardCapture).toBe(true)

    await act(async () => result.current.handleDiscardCapture())

    expect(discard).toHaveBeenCalledWith('cap-discard-1')
    expect(edit).not.toHaveBeenCalled()
    expect(result.current.state.showAddForm).toBe(false)
  })

  it('keeps entered fields across create type switches while clearing untouched generated transfer descriptions', async () => {
    const { result } = renderHook(() => useTransactionForm(createOptions({ accounts })))

    await act(async () => result.current.openFresh())
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '42.00' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'date', value: '2026-08-15' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Airport shuttle' })
    })

    // Re-clicking active Outflow does not wipe the form.
    act(() => result.current.changeTransactionType('outflow'))
    expect(result.current.state.amount).toBe('42.00')
    expect(result.current.state.description).toBe('Airport shuttle')

    // Switching Outflow -> Transfer keeps typed amount, date, and description.
    act(() => result.current.changeTransactionType('transfer'))
    expect(result.current.state.amount).toBe('42.00')
    expect(result.current.state.date).toBe('2026-08-15')
    expect(result.current.state.description).toBe('Airport shuttle')

    // Starting blank Transfer -> generates description -> switching to Outflow clears only the generated description.
    await act(async () => result.current.openFresh('transfer'))
    expect(result.current.state.description).toBe('Transfer from Essentials to Rewards')
    act(() => result.current.changeTransactionType('outflow'))
    expect(result.current.state.description).toBe('')
  })
})
