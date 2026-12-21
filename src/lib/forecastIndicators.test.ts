import { describe, expect, it } from 'vitest'
import type { ForecastCycle } from '../types'
import { forecastIndicator } from './forecastIndicators'

const amounts = (overrides: Partial<ForecastCycle['closing']> = {}) => ({ Essentials: 0, Growth: 0, Stability: 0, Rewards: 0, ...overrides })

function cycle(overrides: Partial<ForecastCycle> = {}): ForecastCycle {
  return {
    start: '2026-12-28', end: '2027-01-27', label: 'Cycle', isCurrent: false,
    opening: amounts(), moneyIn: amounts(), moneyOut: amounts(), closing: amounts(),
    lines: [], shortBuckets: [], stabilityTargetReached: false, ...overrides,
  }
}

describe('forecastIndicator', () => {
  it('separates a bucket that ends below zero from one that only dips', () => {
    const c = cycle({ shortBuckets: ['Essentials', 'Growth'], closing: amounts({ Essentials: -50, Growth: 10 }) })
    expect(forecastIndicator(c, 'Essentials', null)?.kind).toBe('overdrawn')
    expect(forecastIndicator(c, 'Growth', null)?.kind).toBe('dips')
    expect(forecastIndicator(c, 'Rewards', null)).toBeNull()
  })

  it('marks Stability only in the cycle that first reaches its target', () => {
    const c = cycle({ stabilityTargetReached: true })
    expect(forecastIndicator(c, 'Stability', '2027-01-05')?.kind).toBe('target')
    expect(forecastIndicator(c, 'Stability', '2026-12-01')).toBeNull()
    expect(forecastIndicator(c, 'Stability', null)).toBeNull()
    expect(forecastIndicator(c, 'Essentials', '2027-01-05')).toBeNull()
  })

  it('lets a shortfall outrank a target reached in the same cycle', () => {
    const c = cycle({ shortBuckets: ['Stability'], closing: amounts({ Stability: -1 }) })
    expect(forecastIndicator(c, 'Stability', '2027-01-05')?.kind).toBe('overdrawn')
  })
})
