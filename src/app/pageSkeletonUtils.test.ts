import { afterEach, describe, expect, it } from 'vitest'
import { getGoalsSkeletonTab, getPageSkeletonVariant } from './pageSkeletonUtils'

describe('page skeletons follow the address', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it.each([
    ['/plan/commitments', 'commitments'],
    ['/plan/rewards', 'rewards'],
    ['/plan/rewards?reward=7', 'rewards'],
    ['/today', 'commitments'],
  ])('%s loads as %s', (path, expected) => {
    window.history.replaceState(null, '', path)
    expect(getGoalsSkeletonTab()).toBe(expected)
  })

  it('gives Loans its own shape on the shared Recurring tab', () => {
    window.history.replaceState(null, '', '/plan/loans')
    expect(getPageSkeletonVariant('recurring')).toBe('loans')
    window.history.replaceState(null, '', '/plan/bills')
    expect(getPageSkeletonVariant('recurring')).toBe('recurring')
  })
})
