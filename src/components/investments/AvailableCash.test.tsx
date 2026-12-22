// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { InvestmentPortfolio } from '../../types'
import { AvailableCash } from './AvailableCash'

const cash = (accountId: string, accountName: string, currency: string, amount: number, amountApp?: number) =>
  ({ accountId, accountName, currency, amount, amountApp })

const portfolio = (cashBalances: InvestmentPortfolio['cashBalances'], summary: Partial<InvestmentPortfolio['summary']>, accounts = 2) => ({
  appCurrency: 'MYR',
  summary: { growthLedgerBalance: 0, ...summary },
  accounts: Array.from({ length: accounts }, (_, index) => ({ id: `a${index}`, name: `Broker ${index}` })),
  cashBalances,
}) as InvestmentPortfolio

const rows = () => within(screen.getByRole('list', { name: 'Available cash by currency' }))
const text = (element: HTMLElement) => element.textContent?.replace(/\s+/g, ' ')

describe('AvailableCash', () => {
  afterEach(cleanup)

  it('shows the converted total, then each currency with where it sits', () => {
    render(<AvailableCash masked={false} portfolio={portfolio([
      cash('a0', 'Moomoo', 'USD', 1000, 4000), cash('a1', 'Interactive', 'USD', 200, 800), cash('a0', 'Moomoo', 'MYR', 200, 200),
    ], { cashValue: 5000, totalValue: 20000 })} />)

    expect(text(screen.getByTestId('available-cash-total'))).toMatch(/RM ?5,000\.00/)
    expect(screen.getByText('25% of portfolio')).toBeTruthy()
    expect(rows().getByText('US Dollar')).toBeTruthy()
    expect(rows().getByText('$1,200.00')).toBeTruthy()
    expect(rows().getByText(/≈ RM\s?4,800\.00/)).toBeTruthy()
    const split = screen.getByRole('list', { name: 'Accounts holding USD' })
    expect(within(split).getAllByRole('listitem').map(text)).toEqual(['Moomoo$1,000.00', 'Interactive$200.00'])
    // The app's own currency needs no conversion.
    expect(rows().getAllByText(/≈/)).toHaveLength(1)
  })

  it('does not repeat a single pot that is already the total', () => {
    render(<AvailableCash masked={false} portfolio={portfolio([cash('a0', 'Moomoo', 'MYR', 90, 90)], { cashValue: 90 }, 1)} />)
    expect(screen.queryByRole('list', { name: 'Available cash by currency' })).toBeNull()
  })

  it('says a rate is missing instead of guessing a total', () => {
    render(<AvailableCash masked={false} portfolio={portfolio([cash('a0', 'Moomoo', 'USD', 20)], {}, 1)} />)
    expect(screen.getByTestId('available-cash-total').textContent).toBe('Total waiting on today’s exchange rate')
    expect(rows().getByText('No MYR rate today')).toBeTruthy()
  })

  it('marks overdrawn cash', () => {
    render(<AvailableCash masked={false} portfolio={portfolio([cash('a0', 'Moomoo', 'USD', -20, -80)], { cashValue: -80, totalValue: 900 }, 1)} />)
    expect(rows().getByText('Overdrawn')).toBeTruthy()
    expect(screen.queryByText(/of portfolio/)).toBeNull()
  })

  it('hides every amount, the share and the overdrawn note when amounts are hidden', () => {
    const { container } = render(<AvailableCash masked portfolio={portfolio([
      cash('a0', 'Moomoo', 'USD', -1234, -5678), cash('a1', 'Interactive', 'USD', 300, 1200),
    ], { cashValue: 5000, totalValue: 20000 })} />)
    expect(container.textContent).not.toMatch(/\d{3}|%|≈|Overdrawn/)
    expect(rows().getByText('US Dollar')).toBeTruthy()
  })
})
