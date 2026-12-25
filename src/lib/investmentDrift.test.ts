import { describe, expect, it } from 'vitest'
import type { InvestmentPlan } from '../types'
import { changeDrift, driftScaleMax, nearestDriftKey } from './investmentDrift'

const plan = (watchDrift: number, alertDrift: number): InvestmentPlan =>
  ({ groups: [], groupingEnabled: true, targetsEnabled: true, watchDrift, alertDrift })

describe('drift boundaries', () => {
  it('stops one boundary a point short of the other and never moves the one left alone', () => {
    expect(changeDrift(plan(3, 5), 'watchDrift', 20, 30)).toMatchObject({ watchDrift: 4, alertDrift: 5 })
    expect(changeDrift(plan(3, 5), 'alertDrift', 1, 30)).toMatchObject({ watchDrift: 3, alertDrift: 4 })
    expect(changeDrift(plan(3, 5), 'alertDrift', 99, 30)).toMatchObject({ watchDrift: 3, alertDrift: 30 })
    expect(changeDrift(plan(3, 5), 'watchDrift', 0, 30)).toMatchObject({ watchDrift: 1, alertDrift: 5 })
  })

  it('leaves a saved plan with fractions exactly as it was until a boundary really moves', () => {
    const saved = plan(2.25, 2.75)
    expect(changeDrift(saved, 'watchDrift', 2.25, 30)).toMatchObject({ watchDrift: 2, alertDrift: 2.75 })
    expect(changeDrift(saved, 'alertDrift', 1, 30)).toMatchObject({ watchDrift: 2.25, alertDrift: 3 })
    expect(changeDrift(plan(0.4, 0.8), 'watchDrift', 5, 30)).toEqual(plan(0.4, 0.8))
    expect(changeDrift(saved, 'watchDrift', Number.NaN, 30)).toBe(saved)
  })

  it('reaches thirty points, or a saved boundary beyond that', () => {
    expect(driftScaleMax()).toBe(30)
    expect(driftScaleMax(plan(5, 42.5))).toBe(43)
  })

  it('takes a press to the nearer handle, and beyond the pair to the one on that side', () => {
    expect(nearestDriftKey(1, 3, 5)).toBe('watchDrift')
    expect(nearestDriftKey(9, 3, 5)).toBe('alertDrift')
    expect(nearestDriftKey(5, 3, 10)).toBe('watchDrift')
    expect(nearestDriftKey(8, 3, 10)).toBe('alertDrift')
    // Side by side at the far end, each handle can still be taken from its own side.
    expect(nearestDriftKey(28, 29, 30)).toBe('watchDrift')
  })
})
