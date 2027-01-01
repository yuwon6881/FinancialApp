import { memo, type ComponentProps } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Transaction } from '../types'
import { LedgerView } from './LedgerView'

const draws = vi.hoisted(() => new Map<string, number>())
vi.mock('./ledger/LedgerRows', async importOriginal => {
  const original = await importOriginal<typeof import('./ledger/LedgerRows')>()
  // Memoized like the real ones, so a count goes up only when one of the props has changed.
  const Row = memo(({ transaction, isSelecting, onToggleSelected }: { transaction: Transaction; isSelecting: boolean; onToggleSelected: (transaction: Transaction) => void }) => {
    draws.set(transaction.id, (draws.get(transaction.id) ?? 0) + 1)
    return <tr><td>{transaction.description}{isSelecting && <button type="button" onClick={() => onToggleSelected(transaction)}>Tick {transaction.description}</button>}</td></tr>
  })
  return { ...original, DesktopLedgerRow: Row, MobileLedgerRow: Row }
})

const entry = (id: string, description: string): Transaction => ({
  id, date: '2026-08-10', description, category: 'Food', ledgerCategory: 'Essentials', amount: -5,
})
// The rent is the oldest: the row at the top also carries the swipe hint, so a new first row is redrawn.
const transactions = [entry('a', 'Coffee beans'), entry('b', 'Coffee filters'), { ...entry('c', 'Rent'), date: '2026-08-02' }]
const props = {
  transactions, categories: [], accounts: [], selectedMonth: 'Aug', selectedYear: 2026, cycleDay: 1,
  showAllCycles: false, cyclesRange: 'monthly', isCurrentCycle: true, hideSensitive: false,
  onShowAllCyclesChange: vi.fn(), onDeleteTransaction: vi.fn(), onAddTransaction: vi.fn(), onUpdateTransaction: vi.fn(),
} as unknown as ComponentProps<typeof LedgerView>

describe('LedgerView rows', () => {
  const originalUrl = window.location.href
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-08-15T04:00:00Z') })
    window.history.replaceState(null, '', '/activity')
    draws.clear()
  })
  afterEach(() => {
    window.history.replaceState(null, '', originalUrl)
    vi.useRealTimers()
  })

  it('leaves the rows that stay alone while a search is typed', () => {
    render(<LedgerView {...props} />)
    expect([...draws.keys()].sort()).toEqual(['a', 'b', 'c'])
    draws.clear()

    const search = screen.getAllByPlaceholderText(/search/i)[0]
    fireEvent.change(search, { target: { value: 'co' } })
    fireEvent.change(search, { target: { value: 'coffee' } })
    act(() => { vi.advanceTimersByTime(1_000) })

    expect(screen.queryByText('Rent')).toBeNull()
    expect(screen.getByText('Coffee beans')).toBeTruthy()
    expect([...draws.entries()]).toEqual([])
  })
})
