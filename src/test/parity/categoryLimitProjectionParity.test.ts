import { describe, expect, it } from 'vitest'
import { buildCategorySpend, projectCategoryLimit } from '../../lib/categoryLimitProjection'
import { readFixture } from './runParity'

type CategoryLimitProjectionCase = {
  id: string
  why: string
  input: {
    limit: number
    start: string
    end: string
    today: string
    pending: number
    rows: { date: string; amount: number; recurring: boolean }[]
  }
  expected: { spent: number; committed: number; projected: number; status: string; confidence: string }
}

describe('category limit projection parity fixture', () => {
  for (const testCase of readFixture<CategoryLimitProjectionCase>('category-limit-projection')) {
    it(`${testCase.id}: ${testCase.why}`, () => {
      const { limit, start, end, today, pending, rows } = testCase.input
      const actual = projectCategoryLimit(limit, buildCategorySpend(rows, pending, today), start, end, today)

      expect(actual).toEqual(testCase.expected)
    })
  }
})
