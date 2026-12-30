import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LedgerAccount, RecurringPayment } from '../../types'
import { useRecurringPaymentsView } from './useRecurringPaymentsView'

const payment = (overrides: Partial<RecurringPayment> = {}): RecurringPayment => ({
  id: 'rp-1',
  name: 'Internet',
  amount: -60,
  frequency: 'Monthly',
  category: 'Bills',
  ledgerCategory: 'Essentials',
  accountId: 'acct-1',
  nextDueDate: '2099-08-20',
  dueDate: 20,
  startDate: '2026-01-20',
  active: true,
  paymentMode: 'Manual',
  ...overrides,
})

describe('useRecurringPaymentsView', () => {
  it('leaves an ended payment out of the bills in the year ahead', () => {
    const { result } = renderHook(() => useRecurringPaymentsView({
      payments: [
        payment({ id: 'current' }),
        payment({ id: 'ended', endDate: '2000-01-01' }),
      ],
      accounts: [],
      categories: [],
      hideSensitive: false,
      currency: 'MYR',
      activeSyncId: null,
      deletingId: null,
      onAddPayment: () => {},
      onUpdatePayment: () => {},
    }))

    expect(result.current.recurringYear.bills.map(bill => bill.id)).toEqual(['current'])
  })
})

describe('useRecurringPaymentsView category default', () => {
  it('defaults a new bill to the first category a bill can use, skipping inflow-only ones', () => {
    const { result } = renderHook(() => useRecurringPaymentsView({
      payments: [],
      accounts: [],
      categories: [
        { id: 'c-salary', name: 'Salary', type: 'inflow' },
        { id: 'c-bills', name: 'Bills', type: 'outflow' },
      ],
      hideSensitive: false,
      currency: 'MYR',
      activeSyncId: null,
      deletingId: null,
      onAddPayment: () => {},
      onUpdatePayment: () => {},
    }))

    expect(result.current.category).toBe('Bills')
  })
})

describe('useRecurringPaymentsView form', () => {
  const account = (id: string, bucket: LedgerAccount['bucket'], isArchived = false) => ({ id, name: id, bucket, isArchived }) as LedgerAccount
  type Options = Parameters<typeof useRecurringPaymentsView>[0]

  function open(overrides: Partial<Options> = {}) {
    const onAddPayment = vi.fn()
    const onUpdatePayment = vi.fn()
    const options: Options = {
      payments: [], accounts: [account('daily', 'Essentials'), account('second', 'Essentials'), account('fun', 'Rewards')],
      categories: [{ id: 'c-bills', name: 'Bills', type: 'outflow' }, { id: 'c-fun', name: 'Streaming', type: 'outflow' }],
      hideSensitive: false, currency: 'MYR', activeSyncId: null, deletingId: null, onAddPayment, onUpdatePayment, ...overrides,
    }
    const { result } = renderHook(() => useRecurringPaymentsView(options))
    const submit = () => act(() => result.current.handleSubmit({
      preventDefault: () => {}, currentTarget: document.createElement('form'),
    } as unknown as React.FormEvent<HTMLFormElement>))
    return { form: result, submit, onAddPayment, onUpdatePayment }
  }

  it('picks the only open account of a bucket, and asks when there are more', () => {
    const { form } = open()
    act(() => form.current.toggleAddForm())
    expect(form.current.accountId).toBe('')
    act(() => form.current.setLedgerCategory('Rewards'))
    expect(form.current.accountId).toBe('fun')
  })

  it('asks for another account when the bill’s own was closed', () => {
    const bill = payment({ accountId: 'old' })
    const { form, submit, onUpdatePayment } = open({
      payments: [bill], accounts: [account('old', 'Essentials', true), account('daily', 'Essentials'), account('second', 'Essentials')],
    })
    act(() => form.current.beginEditPayment(bill))
    expect(form.current.accountId).toBe('')
    submit()
    expect(form.current.errors.accountId).toBeTruthy()
    act(() => form.current.setAccountId('second'))
    expect(form.current.errors.accountId).toBeFalsy()
    submit()
    expect(onUpdatePayment).toHaveBeenCalledWith('rp-1', expect.objectContaining({ accountId: 'second' }), expect.objectContaining({ id: 'rp-1' }))
  })

  it('keeps the next due date of a bill paid ahead unless its schedule changes', () => {
    // Due on the 20th, and paid far ahead of today.
    const bill = payment({ accountId: 'daily', category: 'Bills' })
    const { form, submit, onUpdatePayment } = open({ payments: [bill] })
    act(() => form.current.beginEditPayment(bill))
    act(() => form.current.handleNameChange({ target: { value: ' Fibre ' } } as React.ChangeEvent<HTMLInputElement>))
    submit()
    expect(onUpdatePayment).toHaveBeenLastCalledWith('rp-1', expect.objectContaining({ name: 'Fibre', nextDueDate: '2099-08-20' }), bill)

    act(() => form.current.beginEditPayment(bill))
    act(() => form.current.handleStartDateChange('2026-01-25'))
    submit()
    const moved = onUpdatePayment.mock.calls.at(-1)?.[1] as RecurringPayment
    expect(moved.dueDate).toBe(25)
    expect(moved.nextDueDate! < '2099').toBe(true)
  })

  it('matches Ask AI’s category to the list, and refuses one that isn’t there or a day that isn’t', () => {
    const fields = { name: 'Netflix', amount: 55, category: 'streaming', startDate: '2026-02-30', paymentMode: 'AutoDeduct', ledgerCategory: 'Rewards' }
    const known = open({ aiDraft: { nonce: 1, fields } })
    expect(known.form.current).toMatchObject({ category: 'Streaming', accountId: 'fun' })
    known.submit()
    expect(known.form.current.errors.startDate).toBeTruthy()
    act(() => known.form.current.handleStartDateChange('2026-02-28'))
    known.submit()
    expect(known.onAddPayment).toHaveBeenCalledWith(expect.objectContaining({ category: 'Streaming', accountId: 'fun', dueDate: 28 }))

    const unknown = open({ aiDraft: { nonce: 1, fields: { ...fields, category: 'Movies', startDate: '2026-02-28' } } })
    unknown.submit()
    expect(unknown.form.current.errors.category).toBeTruthy()
    expect(unknown.onAddPayment).not.toHaveBeenCalled()
  })
})
