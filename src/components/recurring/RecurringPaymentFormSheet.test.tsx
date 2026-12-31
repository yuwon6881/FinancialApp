// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RecurringPayment } from '../../types'
import { formatBillDate } from './formatters'
import { RecurringPaymentFormSheet } from './RecurringPaymentFormSheet'

const bill: RecurringPayment = {
  id: 'rec-1', name: 'Internet', amount: -100, frequency: 'Monthly', category: 'Bills', ledgerCategory: 'Essentials',
  accountId: 'daily', nextDueDate: '2026-08-20', trackedFrom: '2026-01-20', dueDate: 20, startDate: '2026-01-20',
  active: true, paymentMode: 'Manual',
}

function open(startDateInput: string, editingPayment: RecurringPayment | null = bill) {
  const nothing = vi.fn()
  render(<RecurringPaymentFormSheet
    isOpen editingPayment={editingPayment} errors={{}} name="Internet" amountMode="Fixed" amount="100.00" category="Bills"
    ledgerCategory="Essentials" accountId="daily" accounts={[]} frequency="Monthly" startDateInput={startDateInput}
    endDateInput="" paymentMode="Manual" categories={[]} currency="MYR" firstInputRef={createRef()}
    onAmountModeChange={nothing} onNameChange={nothing} onAmountChange={nothing} onCategoryChange={nothing}
    onLedgerCategoryChange={nothing} onAccountIdChange={nothing} onFrequencyChange={nothing} onStartDateChange={nothing}
    onEndDateChange={nothing} onPaymentModeChange={nothing} onSubmit={nothing} onCancel={nothing}
  />)
}

describe('the bill form', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime('2026-08-10T04:00:00Z')
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('says when this month’s bill stays on its old day', () => {
    open('2026-01-05')
    expect(screen.getByText(`Still due ${formatBillDate('2026-08-20')}. The new day starts after that.`)).toBeTruthy()
  })

  it.each([
    ['its new day is still to come', '2026-01-25', bill],
    ['its day is the same', '2026-01-20', bill],
    ['it is new', '2026-08-05', null],
    ['no date is chosen yet', '', bill],
  ])('says nothing when %s', (_when, start, editing) => {
    open(start, editing)
    expect(screen.queryByText(/Still due/)).toBeNull()
  })
})
