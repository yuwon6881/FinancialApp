import { describe, expect, it } from 'vitest'
import { cycleMonthLabel, cyclePaymentPercent, cyclesLabel, overflowRedirectLabel, withdrawalPercent } from './stabilityIouLabels'

describe('stabilityIouLabels', () => {
  it('names the overflow redirect in words', () => {
    expect(overflowRedirectLabel('Growth 100%')).toBe('Growth')
    expect(overflowRedirectLabel('Split: Essentials 50%, Rewards 50%')).toBe('Essentials and Rewards')
  })

  it('caps payment progress at the payment and has none when nothing is asked', () => {
    expect(cyclePaymentPercent(300, 120)).toBe(40)
    expect(cyclePaymentPercent(300, 450)).toBe(100)
    expect(cyclePaymentPercent(0, 50)).toBeNull()
  })

  it('measures a withdrawal by what is back', () => {
    expect(withdrawalPercent(900, 600)).toBe(33)
    expect(withdrawalPercent(900, 0)).toBe(100)
    expect(withdrawalPercent(0, 0)).toBe(0)
  })

  it('never rounds up to complete', () => {
    expect(cyclePaymentPercent(333.34, 333)).toBe(99)
    expect(withdrawalPercent(900, 1)).toBe(99)
    expect(withdrawalPercent(900, 0)).toBe(100)
  })

  it('labels cycles and months', () => {
    expect(cyclesLabel(1)).toBe('1 cycle')
    expect(cyclesLabel(4)).toBe('about 4 cycles')
    expect(cycleMonthLabel('2026-12', 1)).toBe('Jan 2027')
    expect(cycleMonthLabel(undefined)).toBeUndefined()
  })
})
