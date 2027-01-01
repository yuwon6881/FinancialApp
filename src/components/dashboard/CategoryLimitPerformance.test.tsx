import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CategoryLimitProgress } from '../../types'
import { CategoryLimitPerformance } from './CategoryLimitPerformance'

const prefs = vi.hoisted(() => ({ hideSensitive: true }))
vi.mock('../../contexts/AppContext', () => ({ useAppPrefs: () => prefs }))

const item = {
  category: 'Food', limit: 400, spent: 300, remaining: 100, percentUsed: 0.75,
  projectedSpend: 380, pendingCommitted: 0, status: 'OnTrack',
} as unknown as CategoryLimitProgress

describe('CategoryLimitPerformance', () => {
  it('keeps the exact share out of the meter label while amounts are masked', () => {
    prefs.hideSensitive = true
    render(<CategoryLimitPerformance items={[item]} formatSensitive={() => '••••'} />)

    expect(screen.queryByLabelText(/75%/)).toBeNull()
    expect(screen.getByLabelText('Food: share of limit used')).toBeTruthy()
  })

  it('draws the same empty bar for every category while amounts are masked', () => {
    prefs.hideSensitive = true
    const overspent = { ...item, category: 'Travel', spent: 500, remaining: -100, percentUsed: 1.25, status: 'Exceeded' } as CategoryLimitProgress
    render(<CategoryLimitPerformance items={[item, overspent]} formatSensitive={() => '••••'} />)

    const food = screen.getByLabelText('Food: share of limit used')
    const travel = screen.getByLabelText('Travel: share of limit used')
    expect(food.innerHTML).toBe(travel.innerHTML)
    expect(screen.queryByText(/Projected end-of-cycle total/)).toBeNull()
  })

  it('announces the share when amounts are visible', () => {
    prefs.hideSensitive = false
    render(<CategoryLimitPerformance items={[item]} formatSensitive={value => String(value)} />)

    expect(screen.getByLabelText('Food: 75% of limit used')).toBeTruthy()
  })

  it('labels watch categories by pacing instead of raw Watch status', () => {
    prefs.hideSensitive = false
    const pacingItem = {
      category: 'Food', limit: 400, spent: 20, remaining: 380, percentUsed: 0.05,
      projectedSpend: 600, pendingCommitted: 0, status: 'Watch',
    } as unknown as CategoryLimitProgress
    render(<CategoryLimitPerformance items={[pacingItem]} formatSensitive={value => `RM ${value.toFixed(2)}`} />)

    expect(screen.getByText('Pacing over')).toBeTruthy()
    expect(screen.queryByText('Watch')).toBeNull()
    expect(screen.getByText(/projects RM 600\.00/)).toBeTruthy()
  })
})
