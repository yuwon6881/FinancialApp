import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useTransactionForm, type UseTransactionFormOptions } from './useTransactionForm'
import type { ActiveRecurringPayment, CategorySummary, SavingsGoal } from '../../../types'
import { financialDate } from '../../../lib/financialDate'

vi.mock('../../../lib/api', () => ({
  startReceiptScan: vi.fn(),
  suggestTransactionCategories: vi.fn(),
  suggestTransactionNotes: vi.fn(),
}))

function cat(name: string, remaining: number): CategorySummary {
  return {
    name,
    allocation: 0.5,
    budget: remaining,
    spent: 0,
    remaining,
    target: remaining,
    incomeAllocated: 0,
    netChange: remaining,
  }
}

function goal(overrides: Partial<SavingsGoal> = {}): SavingsGoal {
  return {
    id: 1,
    name: 'Goal',
    targetAmount: 500,
    earmarkedAmount: 300,
    targetDate: '2026-12-31',
    priority: 'Medium',
    status: 'active',
    isRecurring: false,
    recurrenceMonths: 12,
    cycleFundedAmount: 0,
    createdAt: '2026-01-01',
    fundingBucket: 'Rewards',
    ...overrides,
  }
}

function bill(ledgerCategory: string, amount: number): ActiveRecurringPayment {
  return {
    id: 'rec-1',
    recurringPaymentId: 'rec-1',
    name: 'Bill',
    amount,
    category: 'Bills',
    ledgerCategory,
    dueDate: '2026-08-15',
    status: 'Pending',
    isPaid: false,
    isDiscarded: false,
  }
}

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

describe('useTransactionForm bucket outflow warnings', () => {
  it('provides an advisory warning when Essentials outflow exceeds headroom due to bills', () => {
    const options = createOptions({
      ledgerSummaries: [cat('Essentials', 1000)],
      activeRecurringPayments: [bill('Essentials', 400)],
    })

    const { result } = renderHook(() => useTransactionForm(options))

    act(() => {
      result.current.openFresh('outflow')
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '750' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Essentials' })
    })

    expect(result.current.bucketOutflowWarning).not.toBeNull()
    expect(result.current.bucketOutflowWarning?.shortfall).toBe(150)
    expect(result.current.bucketOutflowWarning?.needs.bills).toBeGreaterThan(0)
  })

  it('provides an advisory warning for cross-bucket transfers dipping into Rewards earmarks', () => {
    const options = createOptions({
      ledgerSummaries: [cat('Rewards', 800)],
      savingsGoals: [goal({ fundingBucket: 'Rewards', earmarkedAmount: 500 })],
    })

    const { result } = renderHook(() => useTransactionForm(options))

    act(() => {
      result.current.openFresh('transfer')
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '450' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferSource', value: 'Rewards' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Essentials' })
    })

    expect(result.current.bucketOutflowWarning).not.toBeNull()
    expect(result.current.bucketOutflowWarning?.shortfall).toBe(150)
    expect(result.current.bucketOutflowWarning?.needs.goals).toBeGreaterThan(0)
  })

  // A transfer is a choice, not a record of money already spent: taking money set aside for
  // commitments waits for a tick, and a new amount asks again.
  it('asks for a tick before a transfer takes money set aside for commitments', async () => {
    const onAddTransaction = vi.fn()
    const options = createOptions({
      onAddTransaction,
      ledgerSummaries: [cat('Rewards', 800)],
      savingsGoals: [goal({ fundingBucket: 'Rewards', earmarkedAmount: 500 })],
      accounts: [
        { id: 'rewards-1', name: 'Fun', bucket: 'Rewards', remaining: 800, isArchived: false },
        { id: 'essentials-1', name: 'Main', bucket: 'Essentials', remaining: 1000, isArchived: false },
      ] as UseTransactionFormOptions['accounts'],
    })
    const { result } = renderHook(() => useTransactionForm(options))
    act(() => {
      result.current.openFresh('transfer')
      result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Move to Essentials' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '450' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferSource', value: 'Rewards' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Essentials' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'accountId', value: 'rewards-1' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'counterAccountId', value: 'essentials-1' })
    })
    expect(result.current.commitmentTransfer).toMatchObject({ required: true, confirmed: false })

    const fakeEvent = { preventDefault: vi.fn(), currentTarget: document.createElement('form') } as unknown as React.FormEvent<HTMLFormElement>
    await act(async () => { await result.current.handleSubmit(fakeEvent) })
    expect(result.current.state.errors.submit).toMatch(/Move it anyway/)
    expect(onAddTransaction).not.toHaveBeenCalled()

    act(() => result.current.commitmentTransfer.setConfirmed(true))
    expect(result.current.commitmentTransfer.confirmed).toBe(true)

    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '460' }))
    expect(result.current.commitmentTransfer.confirmed).toBe(false)
  })

  it('only warns for an expense that crosses commitments, since it already happened', () => {
    const options = createOptions({
      ledgerSummaries: [cat('Rewards', 800)],
      savingsGoals: [goal({ fundingBucket: 'Rewards', earmarkedAmount: 500 })],
    })
    const { result } = renderHook(() => useTransactionForm(options))
    act(() => {
      result.current.openFresh('outflow')
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '450' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Rewards' })
    })

    expect(result.current.bucketOutflowWarning).not.toBeNull()
    expect(result.current.commitmentTransfer.required).toBe(false)
  })

  it.each(['', 'AccountMove'] as const)('omits bucket impact and warnings for a same-bucket move (%s)', ledgerCategory => {
    const options = createOptions({
      ledgerSummaries: [cat('Essentials', -657.25)],
    })

    const { result } = renderHook(() => useTransactionForm(options))

    act(() => {
      result.current.openFresh('transfer')
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '50' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: ledgerCategory })
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Essentials' })
    })

    expect(result.current.bucketOutflowWarning).toBeNull()
    expect(result.current.bucketImpact).toBeNull()
  })

  it('accounts for the original incoming leg when reversing a posted transfer', () => {
    const transaction = {
      id: 'move', description: 'Move funds', amount: 50, category: 'Transfer',
      ledgerCategory: 'Transfer:Essentials->Rewards', date: financialDate(),
    }
    const { result } = renderHook(() => useTransactionForm(createOptions({
      transactions: [transaction], ledgerSummaries: [cat('Rewards', 70)],
    })))
    act(() => result.current.handleStartEdit(transaction))
    act(() => result.current.dispatch({ type: 'SWAP_TRANSFER' }))

    expect(result.current.bucketImpact).toEqual({ bucket: 'Rewards', before: 70, after: -30 })
    expect(result.current.bucketOutflowWarning?.shortfall).toBe(30)
  })

  // 100 of a 250 bill is paid and 50 is left in the bucket besides the 150 still held for it. Paying
  // the rest by raising the first payment spends that reserve, so it is not a shortfall.
  it.each([
    { amount: '250', shortfall: undefined },
    { amount: '300', shortfall: undefined },
    { amount: '330', shortfall: 30 },
  ])('does not hold a bill back twice when its own payment is raised to $amount', ({ amount, shortfall }) => {
    const payment = {
      id: 'part', description: 'Bill', amount: -100, category: 'Bills', ledgerCategory: 'Essentials', date: financialDate(),
      recurringPaymentId: 'rec-1', recurringOccurrenceDate: '2026-08-15',
    }
    const { result } = renderHook(() => useTransactionForm(createOptions({
      transactions: [payment],
      ledgerSummaries: [cat('Essentials', 200)],
      activeRecurringPayments: [{ ...bill('Essentials', 150), status: 'PartiallyPaid', remainingAmount: 150 }],
    })))
    act(() => result.current.handleStartEdit(payment))
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: amount }))

    expect(result.current.bucketOutflowWarning?.shortfall).toBe(shortfall)
  })

  it('includes backdated transfers but omits an incomplete route', () => {
    const options = createOptions({ ledgerSummaries: [cat('Essentials', 40)] })
    const { result } = renderHook(() => useTransactionForm(options))
    act(() => {
      result.current.openFresh('transfer')
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '50' })
    })
    expect(result.current.bucketImpact?.after).toBe(-10)
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: '' }))
    expect(result.current.bucketImpact).toBeNull()
    expect(result.current.bucketOutflowWarning).toBeNull()
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Rewards' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'date', value: '2020-01-01' })
    })
    expect(result.current.bucketImpact?.after).toBe(-10)
    expect(result.current.bucketOutflowWarning?.shortfall).toBe(10)
  })

  it('restores the original source when an all-cycles edit becomes a same-bucket move or a future transfer', () => {
    const transaction = {
      id: 'move', description: 'Move funds', amount: 50, category: 'Transfer',
      ledgerCategory: 'Transfer:Essentials->Rewards', date: financialDate(),
    }
    const { result } = renderHook(() => useTransactionForm(createOptions({
      ledgerSummaries: [cat('Essentials', 40)],
    })))
    act(() => result.current.handleStartEdit(transaction))
    act(() => result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Essentials' }))
    expect(result.current.bucketImpact?.after).toBe(90)
    expect(result.current.bucketOutflowWarning).toBeNull()
    act(() => {
      result.current.dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: 'Rewards' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'date', value: '2099-01-01' })
    })
    expect(result.current.bucketImpact?.after).toBe(90)
    expect(result.current.bucketOutflowWarning).toBeNull()
  })

  it('surfaces document validation error into form submit error state', async () => {
    const onAddTransaction = vi.fn()
    const options = createOptions({
      onAddTransaction,
      accounts: [
        { id: 'acc-1', name: 'Main', bucket: 'Essentials', remaining: 1000, isArchived: false },
      ] as UseTransactionFormOptions['accounts'],
    })

    const { result } = renderHook(() => useTransactionForm(options))

    act(() => {
      result.current.openFresh('outflow')
      result.current.dispatch({ type: 'SET_FIELD', field: 'description', value: 'Grocery' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'amount', value: '50' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'category', value: 'Food' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: 'Essentials' })
      result.current.dispatch({ type: 'SET_FIELD', field: 'accountId', value: 'acc-1' })
    })

    // Mock document field ref returning validation error
    result.current.documentsFieldRef.current = {
      getChanges: () => ({ pending: [], unlinkIds: [] }),
      getValidationError: () => 'Upload a photo or a PDF. Other kinds of file cannot be kept as tax evidence.',
      reset: vi.fn(),
    }

    const fakeEvent = {
      preventDefault: vi.fn(),
      currentTarget: document.createElement('form'),
    } as unknown as React.FormEvent<HTMLFormElement>

    await act(async () => {
      await result.current.handleSubmit(fakeEvent)
    })

    expect(result.current.state.errors.submit).toBe(
      'Upload a photo or a PDF. Other kinds of file cannot be kept as tax evidence.',
    )
    expect(onAddTransaction).not.toHaveBeenCalled()
  })
})
