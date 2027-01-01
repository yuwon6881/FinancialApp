import { DESTINATIONS } from '../../components/nav/navModel'
import type { AppTab } from '../../types'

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
  investments: ['portfolio', 'shares', 'stocks', 'funds', 'holdings', 'portfolio forecast'],
  vault: ['documents', 'receipts', 'tax relief', 'files'],
  overview: ['insights', 'reports', 'cycle summary', 'recap', 'wrapped up'],
  spending: ['insights', 'reports', 'categories'],
  trends: ['insights', 'reports'],
}

const page = (id: string, title: string, place: string, tab: AppTab, section: string | null, keywords: string[]): SearchPage =>
  ({ id, title, place, keywords, tab, ...(section && { search: { section } }) })

/**
 * The navigation's own pages, then Forecast, which the menus list beside the destinations rather
 * than in one, then the settings panels, which no menu lists by what they hold.
 */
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
  page('forecast', 'Forecast', 'Coming cycles', 'forecast', null,
    ['projection', 'what if', 'scenario', 'future balance', 'cash flow']),
  page('budget-rules', 'Budget split and rules', 'Plan', 'budget', 'rules',
    ['allocation', 'cycle start day', 'currency', 'stability target', 'income split']),
  page('budget-categories', 'Categories and limits', 'Plan', 'budget', 'categories',
    ['budget', 'planned amounts', 'spending limits', 'spending guides']),
  page('settings-preferences', 'Preferences', 'Settings', 'settings', 'preferences',
    ['settings', 'theme', 'dark mode', 'night', 'sensitive mode', 'hide amounts', 'clear local data', 'app permissions']),
  page('settings-notifications', 'Notifications', 'Settings', 'settings', 'notifications',
    ['settings', 'bill reminders', 'spending alerts', 'push', 'transaction detection']),
  page('settings-investment-plan', 'Investment plan', 'Settings', 'settings', 'investment-plan',
    ['settings', 'investment groups', 'portfolio targets', 'drift alerts', 'classification']),
  page('settings-security', 'Security & devices', 'Settings', 'settings', 'security',
    ['settings', 'password', 'two-factor', '2fa', 'recovery codes', 'device unlock', 'fingerprint', 'passkey', 'active devices', 'sign out', 'api tokens']),
]

/** Where an empty search offers to go. Review and the rest still answer to their names. */
const START_PAGE_IDS = ['today', 'transactions', 'bills', 'accounts', 'forecast', 'budget-categories']
export const START_PAGES: readonly SearchPage[] = SEARCH_PAGES.filter(item => START_PAGE_IDS.includes(item.id))
