import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ActiveRecurringPayment } from '../../types'
import { CycleBillsLine } from './CycleBillsLine'

const bill = (id: string, overrides: Partial<ActiveRecurringPayment> = {}) => ({
  id, recurringPaymentId: `rp-${id}`, name: id, category: 'Utilities', ledgerCategory: 'Essentials',
  amount: 20, dueDate: '2026-08-14', dueDay: 14, isPaid: false, isDiscarded: false, status: 'Pending',
  ...overrides,
} as ActiveRecurringPayment)
const paid = { isPaid: true, status: 'Paid' } as const

describe('CycleBillsLine', () => {
  it('counts the cycle in one line that opens Bills', () => {
    const onOpen = vi.fn()
    render(<CycleBillsLine bills={[bill('a', paid), bill('b', paid), bill('c')]} onOpen={onOpen} />)
    fireEvent.click(screen.getByRole('button', { name: 'Bills 2 of 3 paid' }))
    expect(onOpen).toHaveBeenCalledOnce()
  })

  it('does not count a skipped bill', () => {
    render(<CycleBillsLine bills={[bill('a', paid), bill('b', { isDiscarded: true, status: 'Discarded' })]} onOpen={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Bills Paid' })).toBeTruthy()
  })

  it('says when a payment’s bill is no longer on record', () => {
    render(<CycleBillsLine bills={[bill('a', paid), bill('b', { ...paid, reconstructed: true })]} onOpen={vi.fn()} />)
    expect(screen.getByRole('button', { name: /1 of 2 paid.*Some payment statuses are unknown/ })).toBeTruthy()
  })

  it('still opens Bills when the cycle has none', () => {
    render(<CycleBillsLine bills={[]} onOpen={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Bills No bills due' })).toBeTruthy()
  })
})
