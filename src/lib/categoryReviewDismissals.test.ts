import { describe, expect, it } from 'vitest'
import type { CategoryCleanupSuggestion } from './api'
import { dismissReviewSuggestion, visibleReviewSuggestions } from './categoryReviewDismissals'

const suggestion = (id: string, category: string): CategoryCleanupSuggestion => ({
  id, type: 'consolidate', title: id, summary: '', categories: [category], affectedTransactionCount: 1, confidence: 0.9,
})

describe('category review dismissals', () => {
  it('lets a dismissed suggestion make room for the next one, even when its id changes', () => {
    const list = Array.from({ length: 7 }, (_, index) => suggestion(`cleanup-${index}`, `Category ${index}`))
    expect(visibleReviewSuggestions(list).map(item => item.id)).toHaveLength(5)

    dismissReviewSuggestion(list[0])
    // A later review numbers its AI suggestions afresh; the dismissal still holds.
    const next = visibleReviewSuggestions([{ ...list[0], id: 'cleanup-9' }, ...list.slice(1)])

    expect(next.map(item => item.categories[0])).toEqual(['Category 1', 'Category 2', 'Category 3', 'Category 4', 'Category 5'])
  })
})
