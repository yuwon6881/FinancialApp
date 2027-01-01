import { useState, useEffect } from 'react'
import type { LedgerAccount, Transaction } from '../../../types'
import type { PagedTransactionResult } from '../../../lib/api'
import { downloadCsvBlob, downloadCsvRows, toFilename } from '../../../lib/csvExport'
import { getCycleRangeDates, MONTH_NAMES } from '../../../lib/cycle'
import { getCycleLabelForDropdown } from '../../../lib/cycleLabels'
import { getErrorMessage } from '../../../lib/errors'
import type { TransactionSort } from '../../../lib/transactionOrdering'
import {
  parseTxTypes,
  type TransactionLinkFilter,
  type TransactionSearchMode,
  type TransactionTypeFilterOption,
} from '../../../lib/transactionFilters'

const TX_TYPE_LABELS = (type: TransactionTypeFilterOption): string =>
  type === 'inflow' ? 'Inflows' : type === 'outflow' ? 'Outflows' : 'Transfers'
import {
  splitFilterSelections,
  parseAmountFilter,
  laterDate,
  earlierDate,
  type LedgerTxType,
} from './ledgerViewTypes'

export interface UseLedgerExportOptions {
  hideSensitive: boolean
  isOffline?: boolean
  showAllCycles: boolean
  cyclesRange?: 'monthly' | '3month' | '6month' | 'yearly' | 'all'
  selectedMonth: string
  selectedYear: number
  cycleDay: number
  accounts?: LedgerAccount[]
  appliedFilters: string[]
  appliedSearch: string
  appliedSearchMode: TransactionSearchMode
  appliedStartDate: string
  appliedEndDate: string
  appliedMinAmount: string
  appliedMaxAmount: string
  appliedRecurringFilter: TransactionLinkFilter
  appliedWishlistFilter: TransactionLinkFilter
  appliedReloadFilter?: import('./ledgerViewTypes').LedgerReloadFilter
  appliedAccountIds: string[]
  appliedTxTypeFilter: LedgerTxType
  sortOrder: TransactionSort
  allCyclesRange: { startDate: string; endDate: string } | null
  waitingForPeriod?: boolean
  serverResult: PagedTransactionResult | null
  serverIsReplacingRows: boolean
  serverError?: string | null
  pageTransactions: Transaction[]
  filteredTransactions: Transaction[]
  filteredPendingTransactions: Transaction[]
  onExportTransactions?: (params: any) => Promise<{ blob: Blob; filename: string }>
  onShowAlert?: (message: string, title?: string) => void
  onAiExportRequestConsumed?: () => void
  aiExportRequest?: any
  currentPage: number
}

export function useLedgerExport(options: UseLedgerExportOptions) {
  const {
    hideSensitive,
    isOffline = false,
    showAllCycles,
    cyclesRange,
    selectedMonth,
    selectedYear,
    cycleDay,
    accounts,
    appliedFilters,
    appliedSearch,
    appliedSearchMode,
    appliedStartDate,
    appliedEndDate,
    appliedMinAmount,
    appliedMaxAmount,
    appliedRecurringFilter,
    appliedWishlistFilter,
    appliedAccountIds,
    appliedTxTypeFilter,
    sortOrder,
    allCyclesRange,
    waitingForPeriod = false,
    serverResult,
    serverIsReplacingRows,
    serverError,
    pageTransactions,
    filteredTransactions,
    filteredPendingTransactions,
    onExportTransactions,
    onShowAlert,
    onAiExportRequestConsumed,
    aiExportRequest,
    currentPage,
  } = options

  const [showExportModal, setShowExportModal] = useState(false)
  const [exportIsFetching, setExportIsFetching] = useState(false)

  useEffect(() => {
    if (hideSensitive) setShowExportModal(false)
  }, [hideSensitive])

  // Synchronize AI export requests
  useEffect(() => {
    if (!aiExportRequest) return
    if (!hideSensitive) setShowExportModal(true)
    onAiExportRequestConsumed?.()
  }, [aiExportRequest?.nonce, hideSensitive, onAiExportRequestConsumed])

  const getCycleRangeLabel = () => {
    if (cyclesRange === '3month') return 'Last 3 Cycles'
    if (cyclesRange === '6month') return 'Last 6 Cycles'
    if (cyclesRange === 'yearly') return `Full Year ${selectedYear}`
    return ''
  }

  const getCycleExportLabel = () => {
    const cycleLabel = getCycleLabelForDropdown(selectedMonth, selectedYear, cycleDay)
    const monthIndex = MONTH_NAMES.indexOf(selectedMonth) + 1
    if (monthIndex <= 0 || !selectedYear) return cycleLabel
    const endYear = getCycleRangeDates(selectedYear, monthIndex, cycleDay).end.getFullYear()
    return endYear === selectedYear
      ? `${cycleLabel} ${selectedYear}`
      : `${cycleLabel.replace(' ~ ', ` ${selectedYear} ~ `)} ${endYear}`
  }

  const buildFilterLabel = () => {
    const { buckets, categories: cats } = splitFilterSelections(appliedFilters)
    const categoryFilters = [...buckets, ...cats]
    const parts: string[] = []
    if (categoryFilters.length > 0) {
      const label = categoryFilters.join(' + ')
      parts.push(`${label} ${categoryFilters.length > 1 ? 'Categories' : 'Category'}`)
    }
    // Through the canonical parser, not a scalar comparison: this filter is a list of selected
    // types. An empty list is truthy, and never equals 'inflow' or 'outflow', so comparing it
    // directly stamped "Transfers" on the filename of every unfiltered export.
    const activeTxTypes = parseTxTypes(appliedTxTypeFilter)
    if (activeTxTypes.length > 0) {
      parts.push(activeTxTypes.map(TX_TYPE_LABELS).join(' + '))
    }
    if (appliedStartDate || appliedEndDate) {
      parts.push(`Dates ${appliedStartDate || 'Any'} to ${appliedEndDate || 'Any'}`)
    }
    // Only stamp usable bounds that actually narrow the query, matching LedgerActiveFilterSummary.
    const usableMinAmount = parseAmountFilter(appliedMinAmount)
    const usableMaxAmount = parseAmountFilter(appliedMaxAmount)
    if (usableMinAmount !== undefined || usableMaxAmount !== undefined) {
      parts.push(`Amounts ${usableMinAmount ?? '0'} to ${usableMaxAmount ?? 'Any'}`)
    }
    if (appliedRecurringFilter === 'only') parts.push('Recurring')
    else if (appliedRecurringFilter === 'exclude') parts.push('Without Recurring')
    if (appliedWishlistFilter === 'only') parts.push('Reward Purchases')
    else if (appliedWishlistFilter === 'exclude') parts.push('Without Reward Purchases')
    const reload = options.appliedReloadFilter
    if (reload && reload !== 'all') {
      const labels = {
        'put-back': 'Put Back', 'needs-put-back': 'Needs Put Back', outstanding: 'Outstanding',
        'partly-repaid': 'Partly Repaid', complete: 'Complete', 'not-required': 'No Put Back Required',
      }
      parts.push(`Stability ${labels[reload]}`)
    }
    if (appliedAccountIds.length === 1) {
      const matched = accounts?.find(account => account.id === appliedAccountIds[0])
      parts.push(matched?.name ? `Account ${matched.name}` : '1 Account')
    } else if (appliedAccountIds.length > 1) {
      parts.push(`${appliedAccountIds.length} Accounts`)
    }
    if (appliedSearch) {
      parts.push(`Search ${appliedSearch}`)
    }
    return parts.join(' ')
  }

  const getExportAllFilename = () => {
    const filterLabel = buildFilterLabel()
    if (!showAllCycles) {
      const cycleLabel = getCycleExportLabel()
      const stem = toFilename([cycleLabel, filterLabel].filter(Boolean).join(' ')) || 'Ledger_Export'
      return `${stem}.csv`
    }

    const rangeLabel = getCycleRangeLabel()
    const title = rangeLabel
      ? (filterLabel ? `${rangeLabel} ${filterLabel} Records` : `${rangeLabel} Records`)
      : (filterLabel ? `All ${filterLabel} Records` : 'All Records')
    return `${toFilename(title) || 'Ledger_Export'}.csv`
  }

  const getPageExportFilename = (rows: Transaction[]) => {
    if (rows.length === 0) {
      return `Ledger_Page_${currentPage}.csv`
    }
    const dates = rows.map(r => (r.date || '').slice(0, 10))
    let minDate = dates[0]
    let maxDate = dates[0]
    for (const d of dates) {
      if (d < minDate) minDate = d
      if (d > maxDate) maxDate = d
    }
    const label = minDate === maxDate ? minDate : `${minDate}_to_${maxDate}`
    const stem = toFilename([label, buildFilterLabel()].filter(Boolean).join(' ')) || `Ledger_Page_${currentPage}`
    return `${stem}.csv`
  }

  const handleExportPage = async () => {
    if (hideSensitive) return
    if (showAllCycles && (!serverResult || serverIsReplacingRows || Boolean(serverError))) {
      onShowAlert?.('Load the saved transactions before exporting this page.', 'Export Not Ready')
      return
    }
    const rows = pageTransactions.filter(transaction => !transaction.isPendingDelete)
    try {
      await downloadCsvRows(rows, getPageExportFilename(rows), accounts)
      setShowExportModal(false)
    } catch {
      onShowAlert?.('The export could not be saved or shared.', 'Export Error')
    }
  }

  const handleExportAll = async () => {
    if (hideSensitive) return
    if (showAllCycles && waitingForPeriod) {
      onShowAlert?.('Wait for the selected period to finish loading before exporting.', 'Export Not Ready')
      return
    }
    if (showAllCycles && isOffline) {
      onShowAlert?.('Reconnect to export all matching transactions.', 'Export Unavailable Offline')
      return
    }
    if (showAllCycles && filteredPendingTransactions.length > 0) {
      onShowAlert?.('Wait for the matching transactions to finish syncing before exporting the entire result.', 'Export Not Ready')
      return
    }
    if (showAllCycles && onExportTransactions) {
      setExportIsFetching(true)
      try {
        const { buckets, categories: cats } = splitFilterSelections(appliedFilters)
        const result = await onExportTransactions({
          search: appliedSearch || undefined,
          searchMode: appliedSearchMode,
          ledgerCategories: buckets.length > 0 ? buckets : undefined,
          categories: cats.length > 0 ? cats : undefined,
          txType: appliedTxTypeFilter || null,
          reloadFilter: options.appliedReloadFilter && options.appliedReloadFilter !== 'all' ? options.appliedReloadFilter : undefined,
          accountIds: appliedAccountIds,
          startDate: laterDate(allCyclesRange?.startDate, appliedStartDate),
          endDate: earlierDate(allCyclesRange?.endDate, appliedEndDate),
          minAmount: parseAmountFilter(appliedMinAmount),
          maxAmount: parseAmountFilter(appliedMaxAmount),
          recurringFilter: appliedRecurringFilter,
          wishlistFilter: appliedWishlistFilter,
          sort: sortOrder,
        })
        await downloadCsvBlob(result.blob, getExportAllFilename())
        setShowExportModal(false)
      } catch (error) {
        onShowAlert?.(getErrorMessage(error, 'Failed to export transactions.'), 'Export Error')
      } finally {
        setExportIsFetching(false)
      }
      return
    }
    try {
      const rows = filteredTransactions.filter(transaction => !transaction.isPendingDelete)
      await downloadCsvRows(rows, getExportAllFilename(), accounts)
      setShowExportModal(false)
    } catch {
      onShowAlert?.('The export could not be saved or shared.', 'Export Error')
    }
  }

  return {
    showExportModal,
    setShowExportModal,
    exportIsFetching,
    handleExportPage,
    handleExportAll,
  }
}
