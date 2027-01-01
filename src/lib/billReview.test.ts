import { describe, expect, it } from 'vitest'
import type { PendingNotification, RecurringPayment } from '../types'
import { describeDueDistance, groupBillsByCycle, planBillPayment, skipConfirmation, upcomingBills } from './billReview'

const notification: PendingNotification = {
  id: 'rent-7', recurringPaymentId: 'rent', name: 'Rent', amount: 870, category: 'Home', ledgerCategory: 'Essentials',
  billingDate: '2026-07-28', year: 2026, month: 7, cycleLabel: 'Jul 28th ~ Aug 27th, 2026',
}
const bill: RecurringPayment = {
  id: 'rent', name: 'Rent', amount: 870, frequency: 'Monthly', category: 'Home', ledgerCategory: 'Essentials', accountId: 'main',
  nextDueDate: '2026-08-28', dueDate: 28, startDate: '2026-01-28', active: true, paymentMode: 'Manual', amountMode: 'Fixed',
}
const plan = (draft: Parameters<typeof planBillPayment>[2], over: Partial<PendingNotification> = {}, of: RecurringPayment | undefined = bill) =>
  planBillPayment({ ...notification, ...over }, of, draft, { currency: 'MYR' })

describe('planBillPayment', () => {
  it('settles a fixed bill in full on its due date without naming an amount', () => {
    expect(plan({})).toEqual({ paidDate: '2026-07-28', confirmVariable: false, paying: 870, remaining: 0, error: null })
    expect(plan({}).amount).toBeUndefined()
  })

  it('prefers the date picked for one bill over the date picked for all of them', () => {
    const options = { currency: 'MYR', defaultPaidDate: '2026-07-30' }
    expect(planBillPayment(notification, bill, {}, options).paidDate).toBe('2026-07-30')
    expect(planBillPayment(notification, bill, { paidDate: '2026-07-29' }, options).paidDate).toBe('2026-07-29')
  })

  it('records part of a bill to the cent', () => {
    expect(plan({ partial: true, amount: '0.10' }, { amount: 0.3 })).toMatchObject({ amount: 0.1, paying: 0.1, remaining: 0.2, error: null })
  })

  it.each(['', '0', 'abc', '10.005', '870', '900'])('refuses %j as a part payment', amount => {
    expect(plan({ partial: true, amount })).toMatchObject({ paying: 0, remaining: 870, error: expect.any(String) })
  })

  it('waits for the put-back answer of a bill paid from the fund, and carries it', () => {
    const fund = { ledgerCategory: 'Stability' }
    expect(plan({}, fund)).toMatchObject({ paying: 870, error: expect.any(String), errorField: 'reload' })
    expect(plan({ reloadIntent: 'Required' }, fund))
      .toMatchObject({ error: null, reload: { stabilityReloadIntent: 'Required', stabilityRepaymentCycles: 3 } })
    expect(plan({ reloadIntent: 'Required', repaymentCycles: 6 }, fund).reload?.stabilityRepaymentCycles).toBe(6)
    expect(plan({ reloadIntent: 'NotRequired', repaymentCycles: 6 }, fund).reload).toEqual({ stabilityReloadIntent: 'NotRequired' })
    // The amount comes first: without one there is nothing to put back.
    expect(plan({ partial: true, amount: '' }, fund).errorField).toBe('amount')
    expect(plan({ reloadIntent: 'Required' }).reload).toBeUndefined()
  })

  it('never part-pays an automatic deduction, which the server refuses', () => {
    expect(plan({ partial: true, amount: '100' }, { paymentMode: 'AutoDeduct' })).toMatchObject({ paying: 870, error: null })
  })

  it('confirms the actual amount of a varying bill, starting from the estimate', () => {
    const power = { ...bill, amountMode: 'Average' as const }
    expect(plan({}, { amount: 95 }, power)).toMatchObject({ amount: 95, confirmVariable: true, paying: 95 })
    expect(plan({ amount: '101.40' }, { amount: 95 }, power)).toMatchObject({ amount: 101.4, confirmVariable: true, paying: 101.4 })
    expect(plan({ amount: '' }, { amount: 95 }, power).error).toBeTruthy()
  })
})

describe('skipConfirmation', () => {
  const named = (name: string) => ({ name, billingDate: '2026-08-04' })

  it('names what is skipped, and says where to take it back', () => {
    const one = skipConfirmation([named('Gym')])
    expect(one.title).toBe('Skip this bill?')
    expect(one.message).toMatch(/^Gym due .*4.* will not be recorded as paid\. You can undo this under Skipped/)
    expect(one.confirmText).toBe('Skip bill')

    const many = skipConfirmation([named('Gym'), named('Netflix'), named('Rent')])
    expect(many.title).toBe('Skip 3 bills?')
    expect(many.message).toMatch(/^Gym, Netflix, and Rent will not be recorded as paid/)
    expect(many.confirmText).toBe('Skip 3 bills')
  })
})

describe('groupBillsByCycle', () => {
  const at = (id: string, billingDate: string, cycleLabel = 'This cycle') => ({ ...notification, id, billingDate, cycleLabel })

  it('lists the oldest first with no heading while one cycle covers them all', () => {
    const groups = groupBillsByCycle([at('b', '2026-08-02'), at('a', '2026-07-29')])
    expect(groups).toEqual([{ label: null, bills: [expect.objectContaining({ id: 'a' }), expect.objectContaining({ id: 'b' })] }])
  })

  it('names each cycle once bills from an earlier one are still waiting', () => {
    const groups = groupBillsByCycle([at('b', '2026-08-02'), at('a', '2026-07-01', 'Last cycle')])
    expect(groups.map(group => [group.label, group.bills.map(item => item.id)])).toEqual([['Last cycle', ['a']], ['This cycle', ['b']]])
  })
})

describe('upcomingBills', () => {
  it('takes the soonest active bills after today', () => {
    const due = (id: string, nextDueDate: string | null, over: Partial<RecurringPayment> = {}) => ({ ...bill, id, name: id, nextDueDate, ...over })
    const upcoming = upcomingBills([
      due('later', '2026-09-01'), due('today', '2026-08-01'), due('soon', '2026-08-03'), due('paused', '2026-08-02', { active: false }),
      due('none', null), due('ended', '2026-08-05', { endDate: '2026-08-04' }), due('next', '2026-08-20'), due('last', '2026-12-01'),
    ], '2026-08-01')
    expect(upcoming.map(item => item.id)).toEqual(['soon', 'next', 'later'])
  })
})

it('says how far a bill is from today in plain words', () => {
  const from = (iso: string) => describeDueDistance(iso, '2026-08-01')
  expect(['2026-07-28', '2026-07-31', '2026-08-01', '2026-08-02', '2026-08-09'].map(from))
    .toEqual(['4 days overdue', 'Due yesterday', 'Due today', 'Due tomorrow', 'Due in 8 days'])
})
