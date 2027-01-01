/**
 * What search can do besides find: the things people open the app to start, by the words they would
 * type for them. Which of these are on offer depends on the session (sensitive mode closes some of
 * the forms, and Ask AI may not be set up), so the overlay picks them and passes them in.
 */
export type SearchActionId =
  | 'expense'
  | 'income'
  | 'transfer'
  | 'scan-receipt'
  | 'ask-ai'
  | 'review-bills'
  | 'bill'
  | 'reward'
  | 'investment'
  | 'export-ledger'
  | 'toggle-theme'
  | 'toggle-sensitive'

export interface SearchAction {
  id: SearchActionId
  title: string
  hint: string
  keywords: readonly string[]
  /** Offered before anything is typed. The rest wait to be looked for. */
  isQuick?: boolean
}

export interface SearchActionContext {
  darkMode: boolean
  hideSensitive: boolean
  /** False until the privacy setting has loaded, when it cannot be changed either. */
  canToggleSensitive: boolean
  /** Blank bill, reward, investment and scan forms are closed while sensitive mode is on. */
  canOpenForms: boolean
  aiConfigured: boolean
  pendingBillCount: number
}

export function availableSearchActions(context: SearchActionContext): SearchAction[] {
  const { darkMode, hideSensitive, canToggleSensitive, canOpenForms, aiConfigured, pendingBillCount } = context
  const offered: Array<SearchAction | false> = [
    { id: 'expense', title: 'New expense', hint: 'Money out', keywords: ['add', 'new transaction', 'record', 'spend', 'spending', 'purchase'], isQuick: true },
    { id: 'income', title: 'New income', hint: 'Money in', keywords: ['add', 'new transaction', 'record', 'salary', 'deposit'] },
    { id: 'transfer', title: 'New transfer', hint: 'Between buckets or accounts', keywords: ['add', 'new transaction', 'record', 'move money'] },
    canOpenForms && { id: 'scan-receipt', title: 'Scan receipt', hint: 'Read it for me', keywords: ['add', 'photo', 'camera', 'capture'], isQuick: true },
    aiConfigured && { id: 'ask-ai', title: 'Ask AI', hint: 'Questions and drafts', keywords: ['assistant', 'chat', 'help', 'explain'], isQuick: true },
    {
      id: 'review-bills',
      title: 'Bills to review',
      hint: pendingBillCount === 0 ? 'All caught up' : `${pendingBillCount} waiting`,
      keywords: ['notifications', 'pending', 'due', 'confirm', 'skip', 'overdue'],
      isQuick: true,
    },
    canOpenForms && { id: 'bill', title: 'New bill', hint: 'Recurring payment', keywords: ['add', 'subscription', 'recurring'] },
    canOpenForms && { id: 'reward', title: 'New reward', hint: 'Something to save for', keywords: ['add', 'wishlist', 'wish'] },
    canOpenForms && { id: 'investment', title: 'New investment activity', hint: 'Buy, sell or dividend', keywords: ['add', 'trade', 'shares', 'stock'] },
    !hideSensitive && { id: 'export-ledger', title: 'Export Ledger', hint: 'Save transactions as CSV', keywords: ['csv', 'download', 'spreadsheet', 'excel', 'transactions'] },
    {
      id: 'toggle-theme',
      title: darkMode ? 'Light theme' : 'Dark theme',
      hint: darkMode ? 'Switch to Day' : 'Switch to Night',
      keywords: ['dark mode', 'light mode', 'day', 'night', 'appearance'],
    },
    canToggleSensitive && {
      id: 'toggle-sensitive',
      title: hideSensitive ? 'Show sensitive amounts' : 'Hide sensitive amounts',
      hint: 'Sensitive mode',
      keywords: ['privacy', 'mask', 'reveal', 'balances', 'private'],
    },
  ]
  return offered.filter((action): action is SearchAction => action !== false)
}
