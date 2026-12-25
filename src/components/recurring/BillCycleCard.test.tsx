import type React from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildBillTimelineModel } from '../../lib/billTimeline'
import type { ActiveRecurringPayment, RecurringPayment } from '../../types'
import { BillCycleCard } from './BillCycleCard'

const payment = (id: string, name: string, overrides: Partial<RecurringPayment> = {}): RecurringPayment => ({
  id, name, amount: -100, frequency: 'Monthly', category: 'Bills', ledgerCategory: 'Essentials', accountId: 'acct',
  nextDueDate: '2026-08-10', dueDate: 10, startDate: '2026-01-10', active: true, paymentMode: 'Manual', ...overrides,
})
const occurrence = (id: string, name: string, overrides: Partial<ActiveRecurringPayment> = {}): ActiveRecurringPayment => ({
  id: `occ-${id}`, recurringPaymentId: id, name, amount: 100, category: 'Bills', ledgerCategory: 'Essentials',
  dueDate: '2026-08-10', isPaid: false, isDiscarded: false, status: 'Pending', ...overrides,
})
const paid = { status: 'Paid', isPaid: true } as const

function renderCard(
  payments: RecurringPayment[],
  occurrences: ActiveRecurringPayment[],
  overrides: Partial<React.ComponentProps<typeof BillCycleCard>> = {},
) {
  const model = buildBillTimelineModel({
    activeRecurringPayments: occurrences, allPayments: payments, selectedMonth: 'Jul', selectedYear: 2026, cycleDay: 28,
  })
  const props = { onSelectDay: vi.fn(), onOpenBill: vi.fn(), onOpenAverages: vi.fn() }
  render(<BillCycleCard model={model} payments={payments} currency="MYR" isMasked={false} selectedDay={null} {...props} {...overrides} />)
  return { ...props, card: screen.getByRole('region', { name: 'Bills this cycle' }) }
}

describe('BillCycleCard', () => {
  beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-08-08T04:00:00Z') }) })
  afterEach(() => { vi.useRealTimers() })

  const bills = [payment('power', 'Electricity'), payment('net', 'Internet'), payment('gym', 'Gym')]
  const cycle = [
    occurrence('net', 'Internet', { amount: 120.5, dueDate: '2026-08-20' }),
    occurrence('power', 'Electricity', { amount: 200 }),
    occurrence('gym', 'Gym', { ...paid, dueDate: '2026-08-02' }),
  ]

  it('leads with what is left to pay, how many are paid, and the bill due next', () => {
    const { card, onOpenBill } = renderCard(bills, cycle)

    expect(within(card).getByRole('heading', { name: 'Left to pay' })).toBeTruthy()
    expect(card.querySelector('[data-figure="left-to-pay"]')?.textContent).toMatch(/320\.50$/)
    expect(within(card).getByText('1 of 3 paid')).toBeTruthy()
    expect(within(card).getByRole('progressbar', { name: '1 of 3 bills paid' }).getAttribute('aria-valuenow')).toBe('33')

    fireEvent.click(within(card).getByRole('button', { name: /Next.*Electricity.*Due in 2 days/ }))
    expect(onOpenBill).toHaveBeenCalledWith('power')
  })

  it('says a bill is late instead of only naming it', () => {
    const { card } = renderCard(bills, [occurrence('power', 'Electricity', { dueDate: '2026-08-05' })])
    expect(within(card).getByRole('button', { name: /Electricity.*3 days overdue/ })).toBeTruthy()
  })

  it('finishes quietly once everything is paid', () => {
    const { card } = renderCard(bills, cycle.map(bill => ({ ...bill, ...paid })))
    expect(card.querySelector('[data-figure="left-to-pay"]')?.textContent).toMatch(/0\.00$/)
    expect(within(card).getByText('All 3 paid')).toBeTruthy()
    expect(within(card).queryByRole('button', { name: /^Next/ })).toBeNull()
  })

  it('says the amount is unavailable rather than leaving an unknown bill out of it', () => {
    const { card } = renderCard(bills, [cycle[0], occurrence('power', 'Electricity', { amount: null })])
    expect(card.querySelector('[data-figure="left-to-pay"]')?.textContent).toBe('Unavailable')
    expect(within(card).getByText(/One or more amounts are not known yet/)).toBeTruthy()
  })

  it('marks an amount that includes an estimate', () => {
    const { card } = renderCard([payment('power', 'Electricity', { amountMode: 'Average' })], [occurrence('power', 'Electricity')])
    expect(within(card).getByText('0 of 1 paid · Includes estimates')).toBeTruthy()
  })

  it('hides the amount, and nothing around it repeats the figure', () => {
    const { card } = renderCard(bills, cycle, { isMasked: true })
    expect(within(card).getByRole('img', { name: 'Sensitive amount hidden' })).toBeTruthy()
    expect(card.outerHTML).not.toMatch(/320|120\.5/)
  })

  it('counts a bill added offline that has no payment record yet', () => {
    const { card } = renderCard([payment('power', 'Electricity')], [])
    expect(card.querySelector('[data-figure="left-to-pay"]')?.textContent).toMatch(/100\.00$/)
    expect(within(card).getByText('0 of 1 paid')).toBeTruthy()
  })

  it('has no figure, progress or days to show for a cycle with no bills, but keeps the averages', () => {
    const { card, onOpenAverages } = renderCard([payment('cover', 'Insurance', { nextDueDate: '2027-01-10' })], [])
    expect(within(card).getByText('No bills due')).toBeTruthy()
    expect(within(card).queryByRole('progressbar')).toBeNull()
    expect(within(card).queryByRole('list')).toBeNull()
    fireEvent.click(within(card).getByRole('button', { name: 'Averages' }))
    expect(onOpenAverages).toHaveBeenCalled()
  })
})
