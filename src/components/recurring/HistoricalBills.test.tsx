import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ActiveRecurringPayment } from '../../types'
import type { BillTimelineModel } from '../../lib/billTimeline'
import { HistoricalBills } from './HistoricalBills'

const bill = (overrides: Partial<ActiveRecurringPayment>): ActiveRecurringPayment => ({
  id: 'occ', recurringPaymentId: 'bill', name: 'Electricity', amount: 120, category: 'Utilities',
  ledgerCategory: 'Essentials', dueDate: '2016-01-05', isPaid: false, status: 'Pending',
  ...overrides,
} as ActiveRecurringPayment)

const model = (endTime: number, bills: ActiveRecurringPayment[]): BillTimelineModel => ({
  startTime: endTime - 1, endTime, durationMs: 1,
  processedPayments: bills,
  timelineNodes: bills.map(row => ({ dueDate: row.dueDate, percent: 0, bills: [row] })),
})

const money = (amount: number) => `RM ${amount.toFixed(2)}`

describe('HistoricalBills', () => {
  it('lists a past cycle from its occurrences and marks a reconstructed one as unknown', () => {
    const rows = [
      bill({ id: 'a', status: 'PartiallyPaid', scheduledAmount: 500, paidAmount: 200 }),
      bill({ id: 'b', name: 'Water', reconstructed: true, isPaid: true, status: 'Paid', paidAmount: 40, amount: 40 }),
    ]
    render(<HistoricalBills model={model(new Date(2016, 0, 31).getTime(), rows)} day={null} money={money} />)

    // A partial stays partial at its scheduled amount; a transaction-only row never claims "Paid".
    expect(screen.getByText(/Part paid/)).toBeTruthy()
    expect(screen.getByText('RM 500.00')).toBeTruthy()
    expect(screen.getByText(/Original bill and settlement status unavailable/)).toBeTruthy()
    expect(screen.getByText(/Recorded/).textContent).toContain('RM 40.00')
  })

  it('offers to undo a skip, unless the bill is no longer asked for', () => {
    const onUndoSkip = vi.fn()
    const skipped = bill({ id: 'a', status: 'Discarded', isDiscarded: true, skipTransactionId: 'skip-1' })
    const stopped = { ...skipped, id: 'b', name: 'Water', isActiveSchedule: false }
    render(<HistoricalBills model={model(new Date(2016, 0, 31).getTime(), [skipped, stopped])} day={null} money={money} onUndoSkip={onUndoSkip} />)

    fireEvent.click(screen.getByRole('button', { name: /^Undo skip of/ }))
    expect(onUndoSkip).toHaveBeenCalledExactlyOnceWith(skipped)
  })

  it('stays out of the way for the current cycle', () => {
    const { container } = render(<HistoricalBills model={model(Date.now() + 86_400_000, [bill({})])} day={null} money={money} />)
    expect(container.textContent).toBe('')
  })
})
