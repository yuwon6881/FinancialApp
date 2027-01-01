import { useEffect, useMemo, useRef } from 'react'
import type { InvestmentAllocationOverview, Transaction } from '../types'
import type { QuickAddAction } from '../components/nav/QuickAddSheet'
import { GlobalSearchHost } from '../components/search/GlobalSearchHost'
import { getCurrentCycleYearAndMonth, MONTH_NAMES } from '../lib/cycle'
import { financialCalendarDate } from '../lib/financialDate'
import { applyOpsToList } from '../lib/outbox'
import { openLedgerTransaction } from '../lib/openLedgerTransaction'
import { canOpenBlankMutationForm } from '../lib/quickAddAvailability'
import { readCachedInvestmentPortfolio } from '../lib/api/investments'
import { openSearchResult } from '../lib/search/openSearchResult'
import { readRecentSearches, rememberSearch } from '../lib/search/recentSearches'
import { availableSearchActions, type SearchActionId } from '../lib/search/searchActions'
import { searchableInvestments } from '../lib/search/searchInvestments'
import type { SearchResult, SearchSourceData } from '../lib/search/searchSources'
import type { useAppDialogs } from './useAppDialogs'
import type { useAppPreferences } from './useAppPreferences'
import type { useCycleNavigation } from './useCycleNavigation'
import type { useFinancialData } from './useFinancialData'
import { useSearchDocuments } from './useSearchDocuments'

const NO_DATA: SearchSourceData = {}
const NO_RECENT_SEARCHES: readonly string[] = []
/** A transaction fetched sooner than this opens before a word about it could be read. */
const SAY_SO_AFTER_MS = 400

/** What search can do that is neither Quick add's nor search's own. */
export interface SearchCommands {
  toggleTheme: () => void
  toggleSensitive: () => void
  exportLedger: () => void
}

interface SearchOverlayProps {
  dialogs: ReturnType<typeof useAppDialogs>
  financial: ReturnType<typeof useFinancialData>
  prefs: ReturnType<typeof useAppPreferences>
  nav: ReturnType<typeof useCycleNavigation>
  username: string
  investmentAllocation: InvestmentAllocationOverview | null
  /** Absent while the current cycle is the one on screen. */
  currentCycleTransactions?: readonly Transaction[]
  pendingBillCount: number
  onQuickAdd: (action: QuickAddAction) => void
  commands: SearchCommands
  apiClient: Pick<typeof import('../lib/api'), 'fetchTransactionById'>
}

/**
 * Search's side of the app: what it looks through, and where each result leads. Mounted for as long
 * as someone is signed in and the app is unlocked, so leaving either drops all of it at once.
 */
export function SearchOverlay({
  dialogs, financial, prefs, nav, username, investmentAllocation, currentCycleTransactions, pendingBillCount,
  onQuickAdd, commands, apiClient,
}: SearchOverlayProps) {
  const isOpen = dialogs.showSearch
  const isMasked = prefs.maskPassiveFinancialFigures
  const setting = financial.optimisticDashboardData?.setting
  const cycleDay = setting?.cycleDay || 28
  const selectedMonth = setting?.selectedMonth
  const selectedYear = setting?.selectedYear

  // Only the newest pick may move the page: a slow transaction must not arrive over a later one.
  const selectionRef = useRef(0)
  useEffect(() => () => { selectionRef.current += 1 }, [])

  const { allLoans, hasLoadedLoans, loanLoadStatus, loadLoans } = financial
  const hasTriedLoansRef = useRef(false)
  useEffect(() => {
    if (!isOpen) {
      hasTriedLoansRef.current = false
      return
    }
    if (hasTriedLoansRef.current || hasLoadedLoans || loanLoadStatus === 'loading') return
    // Loans are still lazy for normal startup, but search must be complete even when the Loans tab
    // has not been opened first. Reuse the existing loader and let its request dedupe with the
    // Loans section if the user opens that tab while search is visible.
    hasTriedLoansRef.current = true
    void loadLoans().catch(() => undefined)
  }, [isOpen, hasLoadedLoans, loadLoans, loanLoadStatus])
  const vault = useSearchDocuments(isOpen, financial.activeOps)

  // Read from this device's copy, and only while search is open to use it.
  const investments = useMemo(() => {
    if (!isOpen) return null
    const saved = readCachedInvestmentPortfolio()
    return searchableInvestments(
      investmentAllocation ?? saved?.allocation,
      saved && {
        ...saved,
        accounts: applyOpsToList(saved.accounts, financial.activeOps, 'investmentAccount'),
        instruments: applyOpsToList(saved.instruments, financial.activeOps, 'investmentInstrument'),
      },
      setting?.currency,
    )
  }, [isOpen, investmentAllocation, financial.activeOps, setting?.currency])

  const actions = useMemo(() => availableSearchActions({
    darkMode: prefs.darkMode,
    hideSensitive: prefs.hideSensitive,
    canToggleSensitive: prefs.sensitivePreferenceStatus === 'resolved',
    canOpenForms: canOpenBlankMutationForm(prefs.hideSensitive, prefs.sensitivePreferenceStatus),
    aiConfigured: Boolean(financial.aiConfigured),
    pendingBillCount,
  }), [prefs.darkMode, prefs.hideSensitive, prefs.sensitivePreferenceStatus, financial.aiConfigured, pendingBillCount])

  // One object for as long as what it holds is the same: search prepares every record again when it
  // changes, and the app renders far more often than its records do.
  const data = useMemo<SearchSourceData>(() => isOpen ? {
    // The optimistic projection, like every other source here. Reading the raw cycle array meant a
    // transaction added offline was invisible to search while the Ledger showed it, and one queued
    // for deletion was still offered and clickable.
    transactions: financial.allTransactions,
    currentCycleTransactions,
    draftTransactions: financial.draftTransactions,
    accounts: financial.allAccounts,
    categories: financial.allCategories,
    recurringPayments: financial.allRecurringPayments,
    loans: allLoans,
    savingsGoals: financial.allSavingsGoals,
    wishlist: financial.allWishlist,
    investments,
    documents: vault.documents,
    actions,
  } : NO_DATA, [
    isOpen, financial.allTransactions, currentCycleTransactions, financial.draftTransactions, financial.allAccounts,
    financial.allCategories, financial.allRecurringPayments, allLoans, financial.allSavingsGoals, financial.allWishlist,
    investments, vault.documents, actions,
  ])

  const isCurrentCycleElsewhere = currentCycleTransactions !== undefined
  const cycles = useMemo(() => {
    const today = isCurrentCycleElsewhere ? getCurrentCycleYearAndMonth(cycleDay, financialCalendarDate()) : null
    return {
      selected: selectedMonth && selectedYear ? `${selectedMonth} ${selectedYear}` : undefined,
      current: today ? `${MONTH_NAMES[today.monthIndex - 1]} ${today.year}` : undefined,
    }
  }, [isCurrentCycleElsewhere, cycleDay, selectedMonth, selectedYear])

  // Neither shown nor kept in sensitive mode: an earlier search can hold an amount or a name.
  const recentSearches = useMemo(
    () => isOpen && !isMasked ? readRecentSearches(username) : NO_RECENT_SEARCHES,
    [isOpen, isMasked, username],
  )

  const openTransaction = async (transactionId: string, transactionDate: string | undefined, linkedPurchase: boolean) => {
    const selection = ++selectionRef.current
    const isLatest = () => selection === selectionRef.current
    let notice: string | undefined
    const slow = window.setTimeout(() => {
      if (isLatest()) notice = dialogs.showToast('It is in another cycle, so it takes a moment.', 'Opening the transaction', 'info')
    }, SAY_SO_AFTER_MS)
    const opened = await openLedgerTransaction({
      transactionId,
      transactionDate,
      transactions: financial.allTransactions,
      cycleDay,
      // Today's cycle is held as well while another is on screen, so nothing has to be fetched for it.
      fetchTransactionById: async id => currentCycleTransactions?.find(transaction => String(transaction.id) === String(id))
        ?? apiClient.fetchTransactionById(id),
      navigate: options => { if (isLatest()) nav.handleNavigateToLedger(options) },
    })
    window.clearTimeout(slow)
    if (notice) dialogs.dismissToast(notice)
    if (!opened && isLatest()) {
      dialogs.showToast(
        linkedPurchase
          ? 'The linked purchase transaction could not be opened. It may have been deleted or may not be available offline.'
          : 'The transaction could not be opened. It may have been deleted or may not be available offline.',
        'Transaction unavailable',
        'warning',
      )
    }
  }

  const runAction = (action: SearchActionId) => {
    switch (action) {
      case 'review-bills': dialogs.setShowLoginModal(true); break
      case 'export-ledger': commands.exportLedger(); break
      case 'toggle-theme': commands.toggleTheme(); break
      case 'toggle-sensitive': commands.toggleSensitive(); break
      default: onQuickAdd(action)
    }
  }

  const openResult = (result: SearchResult) => {
    selectionRef.current += 1
    openSearchResult(result, {
      transaction: (id, date) => { void openTransaction(id, date, result.kind === 'reward') },
      draft: nav.handleNavigateToDraft,
      account: nav.handleNavigateToAccounts,
      category: category => nav.handleNavigateToLedger({ category }),
      bill: nav.handleNavigateToRecurring,
      loan: nav.handleNavigateToLoan,
      commitment: nav.handleNavigateToCommitment,
      reward: nav.handleNavigateToReward,
      holding: holding => prefs.setActiveTab('investments', { search: { holding, brokerage: null } }),
      brokerage: brokerage => prefs.setActiveTab('investments', { search: { brokerage, holding: null } }),
      document: (document, documentYear) => prefs.setActiveTab('documents', { search: { document, documentYear } }),
      page: (tab, search) => prefs.setActiveTab(tab, search ? { search } : undefined),
      action: runAction,
    })
  }

  const loadingSources = [
    loanLoadStatus === 'loading' && allLoans.length === 0 && 'loans',
    vault.isLoading && 'vault documents',
  ].filter(name => name !== false)
  const failedSources = [loanLoadStatus === 'error' && 'loans', vault.hasFailed && 'vault documents'].filter(name => name !== false)

  return (
    <GlobalSearchHost
      isOpen={isOpen}
      onClose={() => dialogs.setShowSearch(false)}
      data={data}
      cycles={cycles}
      recentSearches={recentSearches}
      onQueryUsed={query => { if (!isMasked) rememberSearch(username, query) }}
      onOpenResult={openResult}
      onSearchAllCycles={query => {
        selectionRef.current += 1
        nav.handleNavigateToLedger({
          search: query,
          searchMode: isMasked ? 'terms-text' : 'terms',
          showAllCycles: true,
          range: 'all',
        })
      }}
      formatAmount={financial.formatSensitive}
      maskAmounts={isMasked}
      loadingSources={loadingSources}
      failedSources={failedSources}
      onRetrySources={() => {
        if (loanLoadStatus === 'error') {
          hasTriedLoansRef.current = false
          void loadLoans().catch(() => undefined)
        }
        if (vault.hasFailed) void vault.load()
      }}
    />
  )
}
