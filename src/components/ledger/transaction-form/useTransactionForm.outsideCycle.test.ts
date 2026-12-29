import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTransactionForm, type UseTransactionFormOptions } from './useTransactionForm'
import type { Transaction } from '../../../types'

vi.mock('../../../lib/api', () => ({
  startReceiptScan: vi.fn(),
  suggestTransactionCategories: vi.fn(),
  suggestTransactionNotes: vi.fn(),
}))

vi.mock('../../../lib/api/documents', () => ({
  listAllDocumentsForTransaction: vi.fn().mockResolvedValue([]),
  getTaxReliefCategories: vi.fn().mockResolvedValue([]),
  downloadDocument: vi.fn(),
}))

// December runs from the 28th, so the 20th still belongs to November.
const LAST_CYCLE = '2026-12-20'
const lunch: Transaction = {
  id: 'tx-lunch', date: '2026-12-29', description: 'Lunch', category: 'Food', ledgerCategory: 'Essentials',
  amount: -12, accountId: 'acc-1',
}

const setup = () => {
  const saved = {
    onAddTransaction: vi.fn(),
    onUpdateTransaction: vi.fn(),
    onUpdateDraftTransaction: vi.fn(),
    onOutsideCycleSave: vi.fn(),
  }
  const options: UseTransactionFormOptions = {
    categories: [{ id: 'food', name: 'Food' }],
    accounts: [{ id: 'acc-1', name: 'Main', bucket: 'Essentials', remaining: 1000, isArchived: false }] as UseTransactionFormOptions['accounts'],
    currency: 'MYR', hideSensitive: false, autocompleteSuggestions: [], transactions: [],
    essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1,
    cycleDay: 28, selectedMonth: 'Dec', selectedYear: 2026,
    stabilityBalance: 0, stabilityTarget: 10_000, stabilityOverflowRedirect: 'Rewards',
    onLoadDraftDocumentChanges: vi.fn().mockResolvedValue({ pending: [], unlinkIds: [] }),
    ...saved,
  }
  const { result } = renderHook(() => useTransactionForm(options))
  const set = (field: 'description' | 'amount' | 'category' | 'ledgerCategory' | 'accountId' | 'date', value: string) =>
    act(() => result.current.dispatch({ type: 'SET_FIELD', field, value }))
  const submit = () => act(async () => result.current.handleSubmit({
    preventDefault: vi.fn(),
    currentTarget: document.createElement('form'),
  } as unknown as React.FormEvent<HTMLFormElement>))
  return { result, saved, set, submit }
}

describe('a transaction dated in another cycle', () => {
  it('says nothing was saved elsewhere while a new one only reaches review', async () => {
    const { result, saved, set, submit } = setup()
    await act(async () => result.current.openFresh('outflow'))
    set('description', 'Lunch')
    set('amount', '12')
    set('category', 'Food')
    set('ledgerCategory', 'Essentials')
    set('accountId', 'acc-1')
    set('date', LAST_CYCLE)
    await submit()

    expect(saved.onAddTransaction).toHaveBeenCalledOnce()
    expect(saved.onAddTransaction.mock.calls[0]?.[0]).toMatchObject({ date: LAST_CYCLE })
    expect(saved.onOutsideCycleSave).not.toHaveBeenCalled()
  })

  it('says nothing either while one already in review is changed', async () => {
    const { result, saved, set, submit } = setup()
    await act(async () => result.current.handleStartDraft({ ...lunch, id: 'draft-lunch' }))
    set('date', LAST_CYCLE)
    await submit()

    expect(saved.onUpdateDraftTransaction).toHaveBeenCalledOnce()
    expect(saved.onOutsideCycleSave).not.toHaveBeenCalled()
  })

  it('tells where a recorded one went when an edit moves it', async () => {
    const { result, saved, set, submit } = setup()
    await act(async () => result.current.handleStartEdit(lunch))
    set('date', LAST_CYCLE)
    await submit()

    expect(saved.onUpdateTransaction).toHaveBeenCalledOnce()
    expect(saved.onOutsideCycleSave).toHaveBeenCalledExactlyOnceWith(LAST_CYCLE)
  })

  it('stays quiet when an edit leaves it in the cycle it was already in', async () => {
    const { result, saved, set, submit } = setup()
    await act(async () => result.current.handleStartEdit({ ...lunch, date: '2026-12-10' }))
    set('description', 'Late lunch')
    await submit()

    expect(saved.onUpdateTransaction).toHaveBeenCalledOnce()
    expect(saved.onOutsideCycleSave).not.toHaveBeenCalled()
  })
})
