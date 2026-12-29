import { DESTINATIONS } from '../../components/nav/navModel'
import type { AppTab } from '../../types'
import { normalizeSearchText } from './searchMatch'

export interface SearchPage {
  id: string
  title: string
  /** Where it sits, as the navigation names it. */
  place: string
  /** What people call the things on it, so "dark mode" and "2fa" find the page they are on. */
  keywords: readonly string[]
  tab: AppTab
  search?: Record<string, string | null>
}

const KEYWORDS: Record<string, readonly string[]> = {
  today: ['dashboard', 'home', 'balance'],
  transactions: ['ledger', 'activity', 'history'],
  review: ['drafts', 'waiting'],
  bills: ['subscriptions', 'recurring', 'upcoming', 'reminders'],
  loans: ['debt', 'repayments'],
  'emergency-fund': ['emergency fund', 'savings'],
  commitments: ['goals', 'savings'],
  rewards: ['wishlist'],
  accounts: ['bank balances', 'wallets'],
  investments: ['portfolio', 'shares', 'forecast'],
  vault: ['documents', 'receipts', 'tax relief', 'files'],
  overview: ['insights', 'reports', 'cycle summary', 'recap', 'wrapped up'],
  spending: ['insights', 'reports', 'categories'],
  trends: ['insights', 'reports'],
}

const page = (id: string, title: string, place: string, tab: AppTab, section: string, keywords: string[]): SearchPage =>
  ({ id, title, place, keywords, tab, search: { section } })

/**
 * Pages answer only to the start of a word. A record is worth finding from its middle; a page
 * turning up because "rent" sits inside "current" is only in the way.
 */
export const pageMatches = (page: SearchPage, tokens: readonly string[]): boolean => {
  const words = ` ${normalizeSearchText([page.title, page.place, ...page.keywords].join(' '))}`
  // One letter opens half the app's words, and would list half its pages.
  return tokens.some(token => token.length > 1) && tokens.every(token => words.includes(` ${token}`))
}

/** The navigation's own pages, then the settings panels, which no menu lists by what they hold. */
export const SEARCH_PAGES: readonly SearchPage[] = [
  ...DESTINATIONS.flatMap(destination => (destination.sections ?? [{ id: destination.id, label: destination.label, tab: destination.tabs[0], search: undefined }])
    // Budget is listed by its two panels below.
    .filter(section => section.id !== 'budget')
    .map(section => ({
      id: section.id,
      title: section.label,
      place: destination.label,
      keywords: KEYWORDS[section.id] ?? [],
      tab: section.tab,
      search: section.search,
    }))),
  page('budget-rules', 'Budget split and rules', 'Plan', 'budget', 'rules',
    ['allocation', 'cycle start day', 'currency', 'stability target', 'income split']),
  page('budget-categories', 'Categories and limits', 'Plan', 'budget', 'categories',
    ['budget', 'planned amounts', 'spending limits']),
  page('settings-preferences', 'Preferences', 'Settings', 'settings', 'preferences',
    ['settings', 'theme', 'dark mode', 'night', 'sensitive mode', 'hide amounts', 'clear local data', 'app permissions']),
  page('settings-notifications', 'Notifications', 'Settings', 'settings', 'notifications',
    ['settings', 'bill reminders', 'spending alerts', 'push', 'transaction detection']),
  page('settings-investment-plan', 'Investment plan', 'Settings', 'settings', 'investment-plan',
    ['settings', 'investment groups', 'portfolio targets', 'drift alerts', 'classification']),
  page('settings-security', 'Security & devices', 'Settings', 'settings', 'security',
    ['settings', 'password', 'two-factor', '2fa', 'recovery codes', 'device unlock', 'fingerprint', 'passkey', 'active devices', 'sign out', 'api tokens']),
]
