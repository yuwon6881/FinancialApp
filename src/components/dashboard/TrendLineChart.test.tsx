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
        <TrendLineChart dashboardData={dashboardData} categories={[{ name: 'Growth', remaining: 1_250 }]} />
      </AppPrefsContext.Provider>,
    )

    expect(screen.getByText('Growth balances are hidden.')).toBeTruthy()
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
      <TrendLineChart dashboardData={dashboardData as never} categories={[{ name: 'Growth', remaining: 1_200 }, { name: 'Essentials', remaining: -50 }]} />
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

  const balances = (Essentials: number, Growth: number, Stability: number, Rewards: number) => ({ Essentials, Growth, Stability, Rewards })
  const allBuckets = {
    setting: { selectedYear: 2026 },
    trendPoints: [
      { month: 'Jan', cycleKey: '2026-01', balance: 1_000, balances: balances(300, 1_000, 5_000, 40) },
      { month: 'Feb', cycleKey: '2026-02', balance: 1_200, balances: balances(-50, 1_200, 5_100, 40) },
    ],
    last3TrendPoints: [{ month: 'Feb', cycleKey: '2026-02', balance: 1_200, balances: balances(-50, 1_200, 5_100, 40) }],
    last6TrendPoints: [],
  }

  it('starts on Growth and shows whichever bucket is picked, in the chart and month by month', () => {
    renderChart(allBuckets)
    const picker = within(screen.getByRole('group', { name: 'Bucket' }))
    expect(picker.getAllByRole('button').map(button => button.textContent)).toEqual(['Essentials', 'Growth', 'Stability', 'Rewards'])
    expect(picker.getByRole('button', { name: 'Growth' }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(picker.getByRole('button', { name: 'Essentials' }))
    const chart = within(screen.getByRole('region', { name: 'Essentials over time' }))
    expect(chart.getByRole('img').getAttribute('aria-label')).toBe('Essentials balance from Jan 2026 at USD 300 to Feb 2026 at USD -50.')
    expect(chart.getByText('Balance · Feb 2026').parentElement?.textContent).toMatch(/−\$50\.00/)
    expect(chart.getByText(/^Jan 2026 to Feb 2026/).textContent).toBe('Jan 2026 to Feb 2026 · −$350.00')
    const table = within(screen.getByRole('region', { name: 'Month by month' }))
    expect(table.getAllByRole('row').slice(1).map(row => [...row.children].map(cell => cell.textContent))).toEqual([
      ['Feb 2026', '−$50.00', '−$350.00'],
      ['Jan 2026', '$300.00', '—'],
    ])

    // Changing the range keeps the bucket.
    fireEvent.click(screen.getByRole('button', { name: 'Last 3 cycles' }))
    expect(screen.getByRole('region', { name: 'Essentials over time' })).toBeTruthy()
  })

  // Figures saved before the server sent every bucket hold Growth alone; the others are unknown, not zero.
  it('offers no choice of bucket while only Growth is known', () => {
    renderChart({ ...allBuckets, trendPoints: allBuckets.trendPoints.map(({ balances: _balances, ...point }) => point), last3TrendPoints: [] })
    expect(screen.queryByRole('group', { name: 'Bucket' })).toBeNull()
    expect(screen.getByRole('region', { name: 'Growth over time' })).toBeTruthy()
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
    expect(screen.getByText(/^Dec 2016 to Jan 2026/).textContent).toBe('Dec 2016 to Jan 2026, one point per year-end · +$900.00')
    expect(screen.getByRole('region', { name: 'Year by year' })).toBeTruthy()
    expect(screen.getByRole('img').getAttribute('aria-label')).toContain('from Dec 2016 at USD 100 to Jan 2026 at USD 1000')
  })

  it('names the cycle its balance is for, which the year can run on past', () => {
    renderChart({ ...allBuckets, last3TrendPoints: [allBuckets.trendPoints[0]] })
    const chart = within(screen.getByRole('region', { name: 'Growth over time' }))
    expect(chart.getByText('Balance · Jan 2026').nextElementSibling?.textContent).toBe('$1,000.00')
    expect(chart.getByText(/^Jan 2026 to Feb 2026/)).toBeTruthy()
  })

  it('says there is no history instead of claiming to calculate forever', () => {
    renderChart({ setting: { selectedYear: 2027 }, trendPoints: [], last3TrendPoints: [], last6TrendPoints: [] })
    expect(screen.getByText('No Growth history in this range yet.')).toBeTruthy()
    expect(screen.queryByText(/Calculating/)).toBeNull()
  })
})
