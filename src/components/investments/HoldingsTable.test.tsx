import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { InvestmentPortfolio } from '../../types'
import { HoldingsTable } from './InvestmentTables'

const portfolio = {
  appCurrency: 'USD',
  accounts: [{ id: 'account-1', name: 'Broker', baseCurrency: 'USD', isArchived: false, createdAt: '', updatedAt: '' }],
  holdings: [
    { accountId: 'account-1', accountName: 'Broker', instrumentId: 'voo', symbol: 'VOO', name: 'Vanguard S&P 500 ETF', type: 'ETF', currency: 'USD', units: 1, averageCostNative: 90, valueNative: 100, valueApp: 100, fxIncomplete: false },
  ],
  cashBalances: [],
} as unknown as InvestmentPortfolio

describe('HoldingsTable at the expanded tier', () => {
  it('never scrolls sideways: its column widths total 100% in both layouts', () => {
    render(<HoldingsTable portfolio={portfolio} masked={false} onSelectHolding={vi.fn()} />)

    const table = screen.getByRole('table')
    expect(table.className).toContain('table-fixed')
    expect(table.className).not.toContain('min-w-')
    expect(table.parentElement?.className).toContain('overflow-x-hidden')
    // Seven columns on a wide panel, and five on a narrow one, where each still has to hold a
    // currency figure.
    const columns = [...table.querySelectorAll('col')].map(column => column.className)
    expect(columns).toHaveLength(7)
    const total = (names: string[], width: RegExp) =>
      names.reduce((sum, name) => sum + Number((width.exec(name) ?? /w-\[(\d+)%\]/.exec(name))?.[1]), 0)
    expect(total(columns, /@4xl:w-\[(\d+)%\]/)).toBe(100)
    const narrow = columns.filter(name => !name.includes('hidden'))
    expect(narrow).toHaveLength(5)
    expect(total(narrow, /^w-\[(\d+)%\]/)).toBe(100)
  })
})
