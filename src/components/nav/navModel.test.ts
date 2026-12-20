import { afterEach, describe, expect, it } from 'vitest'
import { activeSectionId, destinationForTab, landingSection, rememberSection } from './navModel'

const plan = destinationForTab('wishlist')!

describe('Plan sections', () => {
  afterEach(() => sessionStorage.clear())

  it('lists Commitments and Rewards as their own sections, each addressed by section', () => {
    const wishlistSections = plan.sections!.filter(section => section.tab === 'wishlist')
    expect(wishlistSections.map(section => [section.id, section.label, section.search?.section])).toEqual([
      ['commitments', 'Commitments', 'commitments'],
      ['rewards', 'Rewards', 'rewards'],
    ])
    // Moving to one list drops the other's highlight, so a stale target is not carried across.
    expect(wishlistSections[0].search).toEqual(expect.objectContaining({ reward: null }))
    expect(wishlistSections[1].search).toEqual(expect.objectContaining({ commitment: null }))
  })

  it.each([
    ['/plan/commitments', '', 'commitments'],
    ['/plan/rewards', '', 'rewards'],
    ['/plan/commitments', '?commitment=goal-1', 'commitments'],
    ['/plan/rewards', '?reward=7', 'rewards'],
    ['/plan/commitments', '?commitment=goal-1&reward=7', 'commitments'],
  ])('marks %s%s as %s', (pathname, search, expected) => {
    expect(activeSectionId(plan, 'wishlist', pathname, search)).toBe(expected)
  })

  it('keeps Bills and Loans apart on the shared Recurring tab', () => {
    expect(activeSectionId(plan, 'recurring', '/plan/bills', '')).toBe('bills')
    expect(activeSectionId(plan, 'recurring', '/plan/loans', '')).toBe('loans')
  })

  // A session that remembered the old single Goals section must still land somewhere real.
  it('falls back to the first section when the remembered one no longer exists', () => {
    rememberSection('plan', 'goals')
    expect(landingSection(plan)?.id).toBe(plan.sections![0].id)
    rememberSection('plan', 'rewards')
    expect(landingSection(plan)?.id).toBe('rewards')
  })
})
