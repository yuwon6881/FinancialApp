import { describe, expect, it } from 'vitest'
import { clampRepaymentCycles, planStabilityRepayment, repaymentTermLabel, STABILITY_REPAYMENT_PRESETS } from './stabilityRepaymentTerms'

describe('stability repayment terms', () => {
  it('offers the usual lengths and keeps any other between one and twenty-four', () => {
    expect(STABILITY_REPAYMENT_PRESETS).toEqual([1, 3, 6, 12, 24])
    expect([0, 1, 7, 25].map(clampRepaymentCycles)).toEqual([1, 1, 7, 24])
    expect([1, 7].map(repaymentTermLabel)).toEqual(['1 cycle', '7 cycles'])
  })

  it('splits the amount across the cycles after the money left', () => {
    expect(planStabilityRepayment(240, 3, '2026-11')).toEqual({ share: 80, isApproximate: false, first: 'Dec 2026', last: 'Feb 2027', onlyCycle: undefined })
    expect(planStabilityRepayment(240, 1, '2026-08')).toMatchObject({ share: 240, onlyCycle: 'Sep 2026 cycle' })
  })

  it('rounds each payment up to the cent, and says so, when it does not divide evenly', () => {
    expect(planStabilityRepayment(100, 3, '2026-08')).toMatchObject({ share: 33.34, isApproximate: true })
  })

  it('names no amount or month it does not know', () => {
    expect(planStabilityRepayment(Number.NaN, 3, undefined)).toMatchObject({ share: null, first: undefined, last: undefined })
  })
})
