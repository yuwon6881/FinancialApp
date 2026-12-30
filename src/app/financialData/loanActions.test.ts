import { describe, expect, it, vi } from 'vitest'
import type { Loan, RecurringPayment } from '../../types'
import { enqueue, type QueuedOp } from '../../lib/outbox'
import { createLoanActions } from './loanActions'

const bill = (id: string, endDate?: string) => ({
  id, name: id, amount: -100, frequency: 'Monthly', category: 'Bills', ledgerCategory: 'Essentials', accountId: 'main',
  dueDate: 1, startDate: '2026-01-01', nextDueDate: '2026-09-01', endDate, active: true, paymentMode: 'Manual',
}) as RecurringPayment

const loan = {
  id: 'loan-1', name: 'Car loan', recurringPaymentId: 'open', openingPrincipal: 1000, trackingStartDate: '2026-01-01',
  annualRatePercent: 5, rateBasis: 'Yearly', termPeriods: 12, interestMethod: 'ReducingBalance', recurringPaymentExists: true,
  scheduleFrequency: 'Monthly', scheduleDueDay: 1, scheduleStartDate: '2026-01-01', scheduleStatus: 'Complete',
  snapshot: { outstandingBalance: 900, scheduledPayment: 100, totalScheduledInterest: 0, totalInterestPaid: 0, payments: [], futureSchedule: [] },
} as Loan

function harness(loans: Loan[] = [loan]) {
  let queue: QueuedOp[] = []
  const actions = createLoanActions({
    loans,
    recurringPayments: [bill('open'), bill('ends', '2027-01-01')],
    guardSensitive: () => true,
    enqueue,
    mutateQueue: update => { queue = typeof update === 'function' ? update(queue) : update },
    snapshotForUndo: vi.fn(),
    setConfirmModalData: vi.fn(),
    showToast: vi.fn(),
  })
  return { actions, queued: () => queue }
}

describe('adding and editing a loan', () => {
  it('notes that the bill had no end of its own, for an Undo to take the loan\'s end off again', () => {
    const { actions, queued } = harness([])
    actions.handleAddLoan({ name: 'Car', recurringPaymentId: 'open' })
    actions.handleAddLoan({ name: 'Bike', recurringPaymentId: 'ends' })
    expect(queued().map(op => op.payload?.billHadNoEnd)).toEqual([true, false])
  })

  it('keeps what a refresh brought in while the form was open', () => {
    const refinanced = { ...loan, annualRatePercent: 4.2, termPeriods: 24 }
    const { actions, queued } = harness([refinanced])
    actions.handleUpdateLoan('loan-1', { ...loan, name: 'Family car' }, loan)
    expect(queued()[0].payload).toMatchObject({ name: 'Family car', annualRatePercent: 4.2, termPeriods: 24, undoSnapshot: refinanced })
  })

  it('still knows about an open-ended bill after another edit joins the one waiting', () => {
    const { actions, queued } = harness()
    actions.handleUpdateLoan('loan-1', { ...loan, recurringPaymentId: 'ends' })
    expect(queued()[0].payload?.billHadNoEnd).toBe(false)
    const back = harness([{ ...loan, recurringPaymentId: 'ends' }])
    back.actions.handleUpdateLoan('loan-1', loan)
    back.actions.handleUpdateLoan('loan-1', { ...loan, recurringPaymentId: 'ends', name: 'Car' })
    expect(back.queued()).toHaveLength(1)
    expect(back.queued()[0].payload?.billHadNoEnd).toBe(true)
  })
})
