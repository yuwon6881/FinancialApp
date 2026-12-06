import type { CategoryCleanupSuggestion } from './api'

/** Suggestions the review panel shows at once; the server sends a few more to back-fill dismissals. */
export const VISIBLE_REVIEW_SUGGESTIONS = 5

// AI suggestion ids are positional ("cleanup-1"), so a dismissal is keyed on what the suggestion
// would do. Held for the app session: "Not now" stops the same advice crowding out the rest on the
// next review without hiding it for good.
const dismissed = new Set<string>()

export function reviewSuggestionKey(suggestion: CategoryCleanupSuggestion): string {
  return [
    suggestion.type,
    suggestion.categories.map(name => name.toLowerCase()).sort().join('|'),
    suggestion.targetCategory?.toLowerCase() ?? '',
    suggestion.newCategoryName?.toLowerCase() ?? '',
    suggestion.targetFlow ?? '',
  ].join(':')
}

export function dismissReviewSuggestion(suggestion: CategoryCleanupSuggestion): void {
  dismissed.add(reviewSuggestionKey(suggestion))
}

export function visibleReviewSuggestions(suggestions: readonly CategoryCleanupSuggestion[]): CategoryCleanupSuggestion[] {
  return suggestions.filter(suggestion => !dismissed.has(reviewSuggestionKey(suggestion))).slice(0, VISIBLE_REVIEW_SUGGESTIONS)
}
