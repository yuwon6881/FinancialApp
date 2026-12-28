import { beforeEach, describe, expect, it } from 'vitest'
import {
  forgetFreshness, holdsRevision, interruptedSlices, noteBootstrap, noteBootstrapStarted, noteRefresh,
  sharedFreshness, slicesWithoutFreshness, takeUnannouncedSlices,
} from './financialFreshness'
import { REFRESH_SLICES } from './refreshSlices'

const mark = (revision: number, { day = 20260710, market = 500, period = 'Jul2026' } = {}) =>
  `${revision}.${day}.${market}.abcd1234.${period}`

const holdEverythingAt = (freshness: string) => noteRefresh(freshness, REFRESH_SLICES, undefined)

describe('financial freshness', () => {
  beforeEach(forgetFreshness)

  it('has nothing to compare before the first load, or with a server that sends no mark', () => {
    expect(sharedFreshness()).toBeUndefined()
    expect(slicesWithoutFreshness()).toEqual(REFRESH_SLICES)
    expect(holdsRevision('0')).toBe(false)

    noteBootstrap(mark(3))
    noteBootstrap(undefined)
    expect(sharedFreshness()).toBeUndefined()
  })

  it('counts a launch load as holding its revision although some parts load on their own', () => {
    noteBootstrap(mark(12))
    expect(holdsRevision('12')).toBe(true)
    expect(holdsRevision('9')).toBe(true)
    expect(holdsRevision('13')).toBe(false)
    // Those parts still have to come back with the first refresh that compares.
    expect(slicesWithoutFreshness()).toEqual(['loans', 'investments', 'documents'])
  })

  it('moves every part it holds to the newer mark once the server has compared them', () => {
    noteBootstrap(mark(12))
    noteRefresh(mark(14), ['core'], ['core'])
    expect(holdsRevision('14')).toBe(true)
    expect(slicesWithoutFreshness()).toEqual(['loans', 'investments', 'documents'])
    expect(takeUnannouncedSlices()).toEqual(['core'])
    expect(takeUnannouncedSlices()).toEqual([])
  })

  it('trusts only what came back when the server did not compare', () => {
    noteRefresh(mark(5), ['core'], undefined)
    expect(interruptedSlices()).toEqual(['recurring', 'categories', 'wishlist', 'savingsGoals'])
    expect(holdsRevision('5')).toBe(false)
  })

  it('falls behind when a full load leaves out parts that were already held', () => {
    holdEverythingAt(mark(5))
    noteBootstrapStarted()
    noteBootstrap(mark(6))
    // Loans, investments and documents are still at 5, and the change may be theirs.
    expect(holdsRevision('6')).toBe(false)
    expect(sharedFreshness()).toBe(mark(5))
    expect(takeUnannouncedSlices()).toEqual(REFRESH_SLICES)
  })

  it('stays current when only the cycle on screen changes', () => {
    holdEverythingAt(mark(5))
    noteBootstrapStarted()
    expect(holdsRevision('5')).toBe(false)
    noteBootstrap(mark(5, { period: 'Aug2026' }))
    expect(holdsRevision('5')).toBe(true)
    expect(sharedFreshness()).toBe(mark(5, { period: 'Aug2026' }))
    expect(takeUnannouncedSlices()).toEqual([])
  })

  it.each([
    ['day', { day: 20260711 }],
    ['price', { market: 501 }],
  ])('compares from the older %s when the revision is the same', (_, later) => {
    holdEverythingAt(mark(5))
    noteBootstrapStarted()
    noteBootstrap(mark(5, later))
    expect(sharedFreshness()).toBe(mark(5))
  })

  it('asks for the core again when moving to another cycle did not finish', () => {
    holdEverythingAt(mark(5))
    noteBootstrapStarted()
    expect(slicesWithoutFreshness()).toEqual(['core'])
    expect(interruptedSlices()).toEqual(['core'])
  })
})
