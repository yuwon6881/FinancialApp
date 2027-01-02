import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AppPrefsContext } from '../../contexts/AppContext'
import { OutflowCategories } from './OutflowCategories'

const names = ['Food', 'Transport', 'Household', 'Health', 'Haircut', 'Hobbies', 'Entertainment', 'Stationery']
const breakdown = names.map((category, index) => ({ category, amount: category === 'Household' ? 500 : 100 - index * 10 }))

const renderCategories = (hideSensitive = false, onNavigateToLedger = vi.fn()) => ({
  onNavigateToLedger,
  ...render(
    <AppPrefsContext.Provider value={{
      hideSensitive,
      currency: 'USD',
      darkMode: false,
      formatSensitive: (value: number) => hideSensitive ? '••••' : `USD ${value}`,
    }}>
      <OutflowCategories
        dashboardData={{
          monthlyCategoryBreakdown: breakdown,
          last3CategoryBreakdown: [],
          last6CategoryBreakdown: [{ category: 'Food', amount: 40 }],
          yearlyCategoryBreakdown: [],
        } as any}
        selectedYear={2026}
        onNavigateToLedger={onNavigateToLedger}
      />
    </AppPrefsContext.Provider>,
  ),
})

const rowNames = () => screen.getAllByRole('listitem').map(item => item.querySelector('button')!.getAttribute('aria-label'))

describe('OutflowCategories', () => {
  it('ranks categories by amount, each with its amount and share', () => {
    renderCategories()
    expect(rowNames().slice(0, 2)).toEqual(['Household: USD 500, 53%', 'Food: USD 100, 11%'])
    expect(screen.getByText('USD 940')).toBeTruthy()
  })

  it('keeps the smaller categories one tap away', () => {
    renderCategories()
    expect(rowNames()).toHaveLength(5)
    fireEvent.click(screen.getByRole('button', { name: 'Show 3 more' }))
    expect(rowNames()).toHaveLength(8)
    expect(screen.queryByRole('button', { name: /^Show/ })).toBeNull()
  })

  it('opens a category in the ledger over the range on screen', () => {
    const { onNavigateToLedger } = renderCategories()
    fireEvent.click(screen.getByRole('button', { name: 'Last 6 cycles' }))
    fireEvent.click(screen.getByRole('button', { name: /^Food:/ }))
    expect(onNavigateToLedger).toHaveBeenCalledWith({ category: 'Food', range: '6month', txType: 'outflow' })
  })

  it('says so when a range has no spending', () => {
    renderCategories()
    fireEvent.click(screen.getByRole('button', { name: 'Last 3 cycles' }))
    expect(screen.getByText('No outflows logged.')).toBeTruthy()
  })

  it('exposes no amount, share or bar length while amounts are hidden', () => {
    const { container } = renderCategories(true)
    expect(screen.getByRole('button', { name: 'Household: hidden' })).toBeTruthy()
    expect(container.textContent).not.toMatch(/\d+%|USD/)
    expect([...container.querySelectorAll<HTMLElement>('[data-bar]')].every(bar => bar.style.width === '')).toBe(true)
  })
})
