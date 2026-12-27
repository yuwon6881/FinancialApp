import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DashboardData } from '../types'
import { SettingsView } from './SettingsView'

vi.mock('../lib/api', async importOriginal => ({
  ...await importOriginal<typeof import('../lib/api')>(),
  fetchCategoryUsage: vi.fn(() => Promise.resolve([])),
}))

const setting = {
  selectedMonth: 'Mar', selectedYear: 2026, cycleDay: 1, currency: 'MYR',
  essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1,
  targetStabilityFund: 15000, darkMode: false, hideSensitive: false,
}
const cycle = (monthlyIncome: number) =>
  ({ setting, stats: { monthlyIncome }, categories: [], monthlyCategoryBreakdown: [] }) as unknown as DashboardData

const renderBudget = (currentCycleDashboard: DashboardData | null) => render(
  <SettingsView
    scope="budget"
    hideSensitive={false}
    dashboardData={cycle(1000)}
    currentCycleDashboard={currentCycleDashboard}
    categoriesList={[]}
    onUpdateSettings={vi.fn()}
    onAddCategory={vi.fn()}
    onUpdateCategoryCycleLimit={vi.fn()}
    onDeleteCategory={vi.fn()}
  />,
)

const incomeLine = () => screen.getByText((_, element) =>
  element?.tagName === 'P' && /income this cycle$|^How each pay is divided$/.test(element.textContent ?? '')).textContent

describe('SettingsView budget figures', () => {
  beforeEach(() => window.history.replaceState(null, '', '/budget'))

  it('reads "this cycle" from the current cycle while an older one is being viewed', () => {
    renderBudget(cycle(7200))
    expect(incomeLine()).toMatch(/7,200\.00 income this cycle/)
  })

  it('shows no income rather than another cycle\'s while the current one loads', () => {
    renderBudget(null)
    expect(incomeLine()).toBe('How each pay is divided')
  })
})
