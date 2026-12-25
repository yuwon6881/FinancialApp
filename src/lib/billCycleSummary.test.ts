import { describe, expect, it } from 'vitest'
import type { ActiveRecurringPayment, RecurringPayment } from '../types'
import { summarizeBillCycle } from './billCycleSummary'

const occ = (overrides: Partial<ActiveRecurringPayment> = {}): ActiveRecurringPayment => ({
  id: 'occ-rent',
  recurringPaymentId: 'rent',
  name: 'Rent',
  amount: 900,
  category: 'Housing',
  ledgerCategory: 'Essentials',
  dueDate: '2026-08-10',
  isPaid: false,
  isDiscarded: false,
  status: 'Pending',
  ...overrides,
})

const paid = (overrides: Partial<ActiveRecurringPayment> = {}) => occ({ status: 'Paid', isPaid: true, ...overrides })

describe('summarizeBillCycle', () => {
  it('adds up what is unpaid, counts what is paid, and names the earliest unpaid bill', () => {
    const summary = summarizeBillCycle([
      occ({ id: 'later', recurringPaymentId: 'net', name: 'Internet', amount: 120, dueDate: '2026-08-20' }),
      occ(),
      paid({ id: 'gym', recurringPaymentId: 'gym', name: 'Gym', amount: 80, dueDate: '2026-08-02' }),
    ])

    expect(summary).toMatchObject({ leftToPay: 1_020, paidCount: 1, billCount: 3, unpaidCount: 2, unknownCount: 0 })
    expect(summary.next?.name).toBe('Rent')
  })

  it('counts only the rest of a part-paid bill, from the server figure or the recorded parts', () => {
    expect(summarizeBillCycle([occ({ status: 'PartiallyPaid', scheduledAmount: 900, paidAmount: 300, remainingAmount: 600 })]).leftToPay).toBe(600)
    expect(summarizeBillCycle([occ({ status: 'PartiallyPaid', scheduledAmount: 900, paidAmount: 300 })]).leftToPay).toBe(600)
  })

  it('uses the scheduled amount over the listed price, whatever sign it is stored with', () => {
    expect(summarizeBillCycle([occ({ amount: -900, scheduledAmount: -950 })]).leftToPay).toBe(950)
  })

  it('adds cents without drifting', () => {
    const cents = [0.1, 0.2, 0.3].map((amount, index) => occ({ id: String(index), recurringPaymentId: String(index), amount }))
    expect(summarizeBillCycle(cents).leftToPay).toBe(0.6)
  })

  it('leaves the total unknown when an unpaid amount is unknown, and still counts the bills', () => {
    const summary = summarizeBillCycle([occ(), occ({ id: 'water', recurringPaymentId: 'water', name: 'Water', amount: null })])
    expect(summary).toMatchObject({ leftToPay: null, unpaidCount: 2, billCount: 2 })
  })

  it('does not let an unknown amount on a paid bill hide what is left', () => {
    expect(summarizeBillCycle([occ(), paid({ id: 'water', recurringPaymentId: 'water', amount: null })]).leftToPay).toBe(900)
  })

  it('leaves out skipped bills and paused ones that reserve no money', () => {
    const summary = summarizeBillCycle([
      occ({ status: 'Discarded', isDiscarded: true }),
      occ({ id: 'paused', recurringPaymentId: 'paused', isActiveSchedule: false }),
      paid({ id: 'gym', recurringPaymentId: 'gym' }),
    ])
    expect(summary).toMatchObject({ leftToPay: 0, billCount: 1, paidCount: 1, unpaidCount: 0, next: null })
  })

  it('treats a bill closed by a loan settlement as paid', () => {
    expect(summarizeBillCycle([occ({ status: 'SettledByLoanPayoff' })])).toMatchObject({ leftToPay: 0, paidCount: 1 })
  })

  it('keeps a payment whose original bill is unavailable apart from the paid ones', () => {
    const summary = summarizeBillCycle([paid({ reconstructed: true }), paid({ id: 'gym', recurringPaymentId: 'gym' })])
    expect(summary).toMatchObject({ billCount: 2, paidCount: 1, unknownCount: 1, leftToPay: 0 })
  })

  it('says when the amount left includes an estimate, but not for one already paid', () => {
    const power = { id: 'power', amountMode: 'Average' } as unknown as RecurringPayment
    const fixed = { id: 'rent', amountMode: 'Fixed' } as RecurringPayment
    const bill = occ({ id: 'power', recurringPaymentId: 'power' })
    expect(summarizeBillCycle([occ(), bill], [fixed, power]).includesEstimates).toBe(true)
    expect(summarizeBillCycle([occ(), { ...bill, status: 'Paid', isPaid: true }], [fixed, power]).includesEstimates).toBe(false)
  })

  it('has nothing to say about a cycle with no bills', () => {
    expect(summarizeBillCycle([])).toEqual({
      leftToPay: 0, paidCount: 0, billCount: 0, unpaidCount: 0, unknownCount: 0, includesEstimates: false, next: null,
    })
  })
})
