import { describe, expect, it } from 'vitest'
import { splitRatioIssue, splitRatioLabel } from './investmentSplit'

describe('investmentSplit', () => {
  it('names a split the way a broker does, new units first', () => {
    expect(splitRatioLabel(1, 2)).toBe('2-for-1 split')
    expect(splitRatioLabel(2, 3)).toBe('3-for-2 split')
    expect(splitRatioLabel(10, 1)).toBe('1-for-10 reverse split')
    expect(splitRatioLabel(undefined, 2)).toBe('Split')
  })

  it('accepts only a positive ratio that changes the units, as the server does', () => {
    expect(splitRatioIssue(1, 4)).toBeNull()
    expect(splitRatioIssue(undefined, 4)).toMatch(/how many/)
    expect(splitRatioIssue(0, 4)).toMatch(/how many/)
    expect(splitRatioIssue(3, 3)).toMatch(/change the number/)
    expect(splitRatioIssue(1, 2_000_000)).toMatch(/larger/)
  })
})
