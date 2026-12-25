import { afterEach, describe, expect, it } from 'vitest'
import { activeSectionId, destinationForTab, hubEntries, landingInEntry, landingSection, rememberSection } from './navModel'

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

  it('shows three entries, with every section still inside one of them', () => {
    const entries = hubEntries(plan)
    expect(entries.map(entry => [entry.label, entry.sections.map(section => section.label)])).toEqual([
      ['Budget', ['Budget']],
      ['Bills', ['Bills', 'Loans']],
      ['Savings', ['Stability fund', 'Commitments', 'Rewards']],
    ])
    expect(entries.flatMap(entry => entry.sections)).toEqual(plan.sections)
  })

  it('opens each entry on the page last visited in it, whatever was visited since', () => {
    const [, bills, savings] = hubEntries(plan)
    expect(landingInEntry('plan', savings).id).toBe('emergency-fund')
    rememberSection('plan', 'rewards')
    rememberSection('plan', 'loans')
    expect(landingInEntry('plan', savings).id).toBe('rewards')
    expect(landingInEntry('plan', bills).id).toBe('loans')
  })

  it('addresses the three Insights sections on the one Insights page', () => {
    const insights = destinationForTab('reports')!
    expect(insights.sections!.map(section => [section.label, section.search?.section ?? null])).toEqual([
      ['Overview', null], ['Spending', 'spending'], ['Trends', 'trends'],
    ])
    // Choosing a section drops a link's highlight, which would otherwise keep naming its own section.
    expect(insights.sections!.every(section => section.search?.focus === null && section.search.focusCategory === null)).toBe(true)
    expect(activeSectionId(insights, 'reports', '/insights', '')).toBe('overview')
    expect(activeSectionId(insights, 'reports', '/insights', '?section=trends')).toBe('trends')
    expect(activeSectionId(insights, 'reports', '/insights', '?focus=category-limits')).toBe('spending')
  })

  it('leaves destinations without groups as they were, minus hidden sections', () => {
    const activity = destinationForTab('ledger')!
    expect(hubEntries(activity).map(entry => entry.id)).toEqual(['transactions', 'review'])
    expect(hubEntries(activity, ['review']).map(entry => entry.id)).toEqual(['transactions'])
  })
})
