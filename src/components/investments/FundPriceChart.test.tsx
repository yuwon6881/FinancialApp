import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { FundPriceChart } from './FundPriceChart'

const history = {
  instrumentId: 'fund-1',
  symbol: 'FUND',
  name: 'Example Fund',
  currency: 'USD',
  points: [
    { date: '2026-01-01', price: 100 },
    { date: '2026-02-01', price: 125 },
  ],
  averageCostNative: 110,
  units: 2,
}

describe('FundPriceChart', () => {
  it('reports the true range extremes and dates the axis on a long range', () => {
    const decade = {
      ...history,
      // Thinned for drawing: the peak and the trough fell between drawn points.
      points: [
        { date: '2016-01-31', price: 100 },
        { date: '2021-06-30', price: 180 },
        { date: '2026-11-30', price: 260 },
      ],
      lowPrice: 42,
      highPrice: 999,
    }
    const { container } = render(<FundPriceChart history={decade} masked={false} />)

    expect(container.textContent).toContain('Lowest $42.00')
    expect(container.textContent).toContain('Highest $999.00')
    expect(container.textContent).toContain('2016')
    expect(container.textContent).toContain('2026')
  })

  it('says no prices were recorded instead of implying the fund is new', () => {
    render(<FundPriceChart history={{ ...history, points: [] }} masked={false} />)
    expect(screen.getByText('No prices were recorded in this period. Try a longer range.')).toBeTruthy()
  })

  it('uses only a generic screen-reader summary while masked', () => {
    const { container } = render(<FundPriceChart history={history} masked />)

    expect(screen.getByText('Fund price history values are hidden.')).toBeTruthy()
    expect(container.textContent).not.toContain('25.0%')
    expect(container.textContent).not.toContain('$100.00')
    expect(container.textContent).not.toContain('$125.00')
    expect(screen.getAllByText('Hidden', { selector: 'td' })).toHaveLength(2)
    expect(container.querySelector('svg')?.getAttribute('aria-label')).toBe('Fund price history values hidden')
  })
})
