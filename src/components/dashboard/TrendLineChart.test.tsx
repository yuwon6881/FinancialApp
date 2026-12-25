import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { AppPrefsContext } from '../../contexts/AppContext'
import { TrendLineChart } from './TrendLineChart'

describe('TrendLineChart sensitive accessibility', () => {
  it('removes exact trend values and the chart from the accessibility tree while masked', () => {
    const dashboardData = {
      setting: { selectedYear: 2026 },
      trendPoints: [
        { month: 'Jan', cycleKey: '2026-01', balance: 1_000 },
        { month: 'Feb', cycleKey: '2026-02', balance: 1_250 },
      ],
      last3TrendPoints: [],
      last6TrendPoints: [],
    } as any

    const { container } = render(
      <AppPrefsContext.Provider value={{
        hideSensitive: true,
        currency: 'USD',
        darkMode: false,
        formatSensitive: () => '••••',
      }}>
        <TrendLineChart dashboardData={dashboardData} growthBalance={1_250} />
      </AppPrefsContext.Provider>,
    )

    expect(screen.getByText('Growth balance trend values are hidden.')).toBeTruthy()
    expect(container.querySelector('svg')?.closest('[aria-hidden="true"]')).toBeTruthy()
    expect(container.querySelector('table')?.textContent).not.toMatch(/\$|[+−]|250/)
    expect(container.textContent).not.toContain('$1,000')
    expect(container.textContent).not.toContain('$1,250')
  })
})

describe('TrendLineChart ranges', () => {
  const renderChart = (dashboardData: unknown) => render(
    <AppPrefsContext.Provider value={{
      hideSensitive: false,
      currency: 'USD',
      darkMode: false,
      formatSensitive: (value: number) => `USD ${value}`,
    }}>
      <TrendLineChart dashboardData={dashboardData as never} growthBalance={0} />
    </AppPrefsContext.Provider>,
  )

  it('lists every point under the chart with what it changed by', () => {
    renderChart({
      setting: { selectedYear: 2026 },
      trendPoints: [
        { month: 'Jan', cycleKey: '2026-01', balance: 1_000 },
        { month: 'Feb', cycleKey: '2026-02', balance: 1_250 },
        { month: 'Mar', cycleKey: '2026-03', balance: 1_200 },
      ],
      last3TrendPoints: [],
      last6TrendPoints: [],
    })
    const table = within(screen.getByRole('region', { name: 'Month by month' }))
    expect(table.getAllByRole('row').slice(1).map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ['Mar 2026', '$1,200.00', '−$50.00'],
      ['Feb 2026', '$1,250.00', '+$250.00'],
      ['Jan 2026', '$1,000.00', '—'],
    ])
  })

  it('offers an all-time range drawn from the year-end series', () => {
    renderChart({
      setting: { selectedYear: 2026 },
      trendPoints: [{ month: 'Jan', cycleKey: '2026-01', balance: 1_000 }],
      last3TrendPoints: [],
      last6TrendPoints: [],
      allTimeTrendPoints: [
        { month: 'Dec', cycleKey: '2016-12', balance: 100 },
        { month: 'Dec', cycleKey: '2017-12', balance: 200 },
        { month: 'Dec', cycleKey: '2018-12', balance: 300 },
        { month: 'Jan', cycleKey: '2026-01', balance: 1_000 },
      ],
    })
    fireEvent.click(screen.getByRole('button', { name: 'All time' }))
    expect(screen.getByText('Since Dec 2016, one point per year-end')).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Year by year' })).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('over all time, from Dec 2016 at USD 100 to Jan 2026 at USD 1000')
  })

  it('says there is no history instead of claiming to calculate forever', () => {
    renderChart({ setting: { selectedYear: 2027 }, trendPoints: [], last3TrendPoints: [], last6TrendPoints: [] })
    expect(screen.getByText('No Growth history in this range yet.')).toBeTruthy()
    expect(screen.queryByText(/Calculating/)).toBeNull()
  })
})
