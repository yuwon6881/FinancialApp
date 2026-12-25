import { describe, expect, it } from 'vitest'
import type { ActiveRecurringPayment, RecurringPayment, Transaction } from '../types'
import { buildBillTimelineModel, getBillTimelineAmount, parseBillTimelineDate } from './billTimeline'

const pendingPayment: ActiveRecurringPayment = {
  id: 'occurrence-1',
  recurringPaymentId: 'bill-1',
  name: 'Internet',
  amount: 120,
  category: 'Utilities',
  ledgerCategory: 'Essentials',
  dueDate: '2026-08-15',
  dueDay: 15,
  isPaid: false,
  isDiscarded: false,
  status: 'Pending',
}

const baseOptions = {
  activeRecurringPayments: [pendingPayment],
  selectedMonth: 'Aug',
  selectedYear: 2026,
  cycleDay: 1,
  fallbackDate: new Date(2026, 7, 1),
}

describe('buildBillTimelineModel', () => {
  it('keeps separate historical occurrences of one bill', () => {
    const transactions = [{ id: 'old', recurringPaymentId: 'bill-1', recurringOccurrenceDate: '2026-08-02', date: '2026-08-02', amount: -20, description: 'Internet', category: 'Utilities', ledgerCategory: 'Essentials', accountId: 'a' }]
    expect(buildBillTimelineModel({ ...baseOptions, transactions }).processedPayments).toHaveLength(2)
  })

  it('parses ISO-only due dates as local calendar dates', () => {
    const date = parseBillTimelineDate('2026-08-01')

    expect(date.getFullYear()).toBe(2026)
    expect(date.getMonth()).toBe(7)
    expect(date.getDate()).toBe(1)
    expect(date.getHours()).toBe(0)
  })

  it('keeps current-cycle server status authoritative', () => {
    const transaction: Transaction = {
      id: 'tx-1',
      date: '2026-08-15',
      description: 'Internet',
      amount: -120,
      category: 'Utilities',
      ledgerCategory: 'Essentials',
      accountId: 'acct-essentials',
    }

    const result = buildBillTimelineModel({ ...baseOptions, transactions: [transaction] })

    expect(result.processedPayments[0].status).toBe('Pending')
  })

  it('retains the legacy transaction fallback when cached status is absent', () => {
    const legacy = { ...pendingPayment, status: undefined } as unknown as ActiveRecurringPayment
    const transaction: Transaction = {
      id: 'tx-1',
      date: '2026-08-15',
      description: 'Internet',
      amount: -120,
      category: 'Utilities',
      ledgerCategory: 'Essentials',
      accountId: 'acct-essentials',
    }

    const result = buildBillTimelineModel({ ...baseOptions, activeRecurringPayments: [legacy], transactions: [transaction] })

    expect(result.processedPayments[0]).toMatchObject({ status: 'Paid', paidDate: '2026-08-15' })
  })

  it('counts a bill due this cycle before the server has recorded it, and only once', () => {
    const schedule = (id: string, nextDueDate: string | null, active = true) => ({
      id, name: id, amount: 45, frequency: 'Monthly', category: 'Bills', ledgerCategory: 'Essentials', accountId: 'acct',
      nextDueDate, dueDate: 10, startDate: '2026-01-10', active, paymentMode: 'Manual',
    }) as RecurringPayment
    const inCycle = pendingPayment.dueDate
    const moved = { ...pendingPayment, id: 'occurrence-moved', recurringPaymentId: 'moved' }

    const result = buildBillTimelineModel({
      ...baseOptions,
      activeRecurringPayments: [pendingPayment, moved],
      allPayments: [
        schedule(pendingPayment.recurringPaymentId, inCycle),
        schedule('moved', '2026-08-28'),
        schedule('just-added', inCycle),
        schedule('paused', inCycle, false),
        schedule('next-year', '2031-01-10'),
        schedule('no-date', null),
      ],
    })

    expect(result.processedPayments.map(bill => [bill.recurringPaymentId, bill.dueDate, bill.status])).toEqual([
      [pendingPayment.recurringPaymentId, inCycle, 'Pending'],
      ['moved', inCycle, 'Pending'],
      ['just-added', inCycle, 'Pending'],
    ])
  })

  it('groups bills sharing a due date', () => {
    const second = { ...pendingPayment, id: 'occurrence-2', recurringPaymentId: 'bill-2', amount: 80 }

    const result = buildBillTimelineModel({ ...baseOptions, activeRecurringPayments: [pendingPayment, second] })

    expect(result.timelineNodes).toHaveLength(1)
    expect(result.timelineNodes[0].bills).toHaveLength(2)
  })

  it('uses the frozen recurring amount instead of a partial occurrence remaining amount', () => {
    const partial = {
      ...pendingPayment,
      amount: 30,
      scheduledAmount: 120,
      paidAmount: 90,
      remainingAmount: 30,
      status: 'PartiallyPaid' as const,
    }

    const result = buildBillTimelineModel({ ...baseOptions, activeRecurringPayments: [partial] })

    expect(getBillTimelineAmount(result.processedPayments[0])).toBe(120)
  })

  it('does not turn an unknown recurring amount into zero', () => {
    const unknown = { ...pendingPayment, amount: null, scheduledAmount: null }

    const result = buildBillTimelineModel({ ...baseOptions, activeRecurringPayments: [unknown] })

    expect(getBillTimelineAmount(result.processedPayments[0])).toBeNull()
  })

  it('reconstructs historical paid and discarded rows from their occurrence cycle', () => {
    const transactions: Transaction[] = [
      {
        id: 'paid-history',
        date: '2026-07-20',
        description: 'Internet',
        amount: -120,
        category: 'Utilities',
        ledgerCategory: 'Essentials',
        recurringPaymentId: 'bill-1',
        recurringOccurrenceDate: '2026-08-15',
        accountId: 'acct-essentials',
      },
      {
        id: 'discarded-history',
        date: '2026-08-18',
        description: 'Gym',
        amount: 0,
        category: 'Health',
        ledgerCategory: 'Discarded',
        recurringPaymentId: 'bill-2',
        recurringOccurrenceDate: '2026-08-18',
      },
    ]

    const result = buildBillTimelineModel({
      ...baseOptions,
      activeRecurringPayments: [],
      transactions,
    })

    expect(result.processedPayments).toEqual(expect.arrayContaining([
      expect.objectContaining({ recurringPaymentId: 'bill-1', dueDate: '2026-08-15', status: 'Paid' }),
      expect.objectContaining({ recurringPaymentId: 'bill-2', dueDate: '2026-08-18', status: 'Discarded' }),
    ]))
  })
})
