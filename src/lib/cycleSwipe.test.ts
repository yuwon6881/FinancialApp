import { describe, expect, it } from 'vitest'
import { cycleDirection, followDistance, resolveCycleSwipe, startsAtScreenEdge, swipeAxis } from './cycleSwipe'

describe('swiping the cycle picker', () => {
  it('waits for a clear direction before taking the touch', () => {
    expect(swipeAxis(5, 2)).toBeNull()
    expect(swipeAxis(-12, 4)).toBe('x')
    expect(swipeAxis(12, 14)).toBe('y')
    // A diagonal belongs to the page: scrolling is the commoner intent.
    expect(swipeAxis(12, 12)).toBe('y')
  })

  it('moves forward to the left and back to the right', () => {
    expect(resolveCycleSwipe(-60, 400)).toBe(1)
    expect(resolveCycleSwipe(60, 400)).toBe(-1)
  })

  it('takes a short quick flick but not a short slow drag', () => {
    expect(resolveCycleSwipe(-26, 50)).toBe(1)
    expect(resolveCycleSwipe(-26, 600)).toBe(0)
    expect(resolveCycleSwipe(-12, 10)).toBe(0)
  })

  it('leaves the edges of the screen to the browser’s back gesture', () => {
    expect(startsAtScreenEdge(20, 390)).toBe(true)
    expect(startsAtScreenEdge(372, 390)).toBe(true)
    expect(startsAtScreenEdge(60, 390)).toBe(false)
  })

  it('follows the finger a little, and less when there is nowhere to go', () => {
    expect(followDistance(-20, false)).toBeLessThan(0)
    expect(Math.abs(followDistance(-400, false))).toBeLessThanOrEqual(16)
    expect(Math.abs(followDistance(-60, true))).toBeLessThan(Math.abs(followDistance(-60, false)))
  })

  it('knows which way a change of cycle went, across a year', () => {
    expect(cycleDirection({ month: 'Dec', year: 2025 }, { month: 'Jan', year: 2026 })).toBe(1)
    expect(cycleDirection({ month: 'Aug', year: 2026 }, { month: 'Jul', year: 2026 })).toBe(-1)
    expect(cycleDirection({ month: 'Aug', year: 2026 }, { month: 'Aug', year: 2026 })).toBe(0)
    // The period is unknown until the first figures arrive; naming it is not a move.
    expect(cycleDirection({ month: '', year: 0 }, { month: 'Aug', year: 2026 })).toBe(0)
  })
})
