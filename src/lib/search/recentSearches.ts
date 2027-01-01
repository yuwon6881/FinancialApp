/**
 * The last few things an account searched for on this device. Kept per account, so a second person
 * signing in here never sees the first one's, and removed by "Clear local data" with the rest. The
 * caller neither reads nor writes these in sensitive mode: a query can hold an amount or a name.
 */
// clearLocalFinancialData removes everything stored under this name, whoever it belongs to.
const KEY_PREFIX = 'recent_searches:'
const MAX_RECENT = 5
const MAX_LENGTH = 80

const keyFor = (account: string): string => KEY_PREFIX + account.trim().toLowerCase()

export function readRecentSearches(account: string): string[] {
  if (!account.trim()) return []
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(keyFor(account)) ?? '[]')
    return Array.isArray(stored)
      ? stored.filter((item): item is string => typeof item === 'string' && item.trim() !== '').slice(0, MAX_RECENT)
      : []
  } catch {
    return []
  }
}

/** Puts a query that led somewhere at the top of the list. */
export function rememberSearch(account: string, query: string): void {
  const text = query.trim()
  // One letter was on its way to being something else, and a pasted page is not worth a row.
  if (!account.trim() || text.length < 2 || text.length > MAX_LENGTH) return
  const earlier = readRecentSearches(account).filter(item => item.toLowerCase() !== text.toLowerCase())
  try {
    localStorage.setItem(keyFor(account), JSON.stringify([text, ...earlier].slice(0, MAX_RECENT)))
  } catch {
    // Remembering is a convenience; without storage the list stays as it was.
  }
}
