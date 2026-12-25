import { describe, expect, it } from 'vitest'
import { pageBarState } from './pageBar'

const shape = (...args: Parameters<typeof pageBarState>) => {
  const { sectionId, showSections, showPages, showCyclePicker } = pageBarState(...args)
  return { sectionId, showSections, showPages, showCyclePicker }
}

describe('the bar above a page', () => {
  it.each([
    ['dashboard', '/today', { sectionId: null, showSections: false, showPages: false, showCyclePicker: false }],
    ['budget', '/plan/budget', { sectionId: 'budget', showSections: true, showPages: false, showCyclePicker: false }],
    ['recurring', '/plan/bills', { sectionId: 'bills', showSections: true, showPages: true, showCyclePicker: true }],
    ['recurring', '/plan/loans', { sectionId: 'loans', showSections: true, showPages: true, showCyclePicker: false }],
    ['wishlist', '/plan/rewards?reward=7', { sectionId: 'rewards', showSections: true, showPages: true, showCyclePicker: false }],
    ['reports', '/insights?section=trends', { sectionId: 'trends', showSections: true, showPages: false, showCyclePicker: true }],
    ['settings', '/settings', { sectionId: null, showSections: false, showPages: false, showCyclePicker: false }],
  ] as const)('%s at %s', (tab, location, expected) => {
    expect(shape(tab, location, 0)).toEqual(expected)
  })

  it('shows Activity’s sections only while a draft waits', () => {
    expect(shape('ledger', '/activity', 0)).toEqual({ sectionId: 'transactions', showSections: false, showPages: false, showCyclePicker: true })
    expect(shape('ledger', '/activity', 2).showSections).toBe(true)
  })
})
