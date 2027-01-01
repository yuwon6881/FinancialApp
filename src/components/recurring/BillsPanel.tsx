import React from 'react'
import type { ActiveRecurringPayment, LedgerAccount, RecurringPayment, RecurringReminderSettings, SkippedBill, Transaction } from '../../types'
import { buildBillTimelineModel } from '../../lib/billTimeline'
import { useIsExpanded } from '../../lib/breakpoints'
import { skippedBillFrom } from '../../lib/billGroups'
import { BillAveragesSheet } from './BillAveragesSheet'
import { BillCycleCard } from './BillCycleCard'
import { HistoricalBills } from './HistoricalBills'
import { RecurringBills } from './RecurringBills'
import { RecurringFilterBar } from './RecurringFilterBar'
import type { useRecurringPaymentsView } from './useRecurringPaymentsView'

interface BillsPanelProps {
  view: ReturnType<typeof useRecurringPaymentsView>
  payments: RecurringPayment[]
  activeRecurringPayments: ActiveRecurringPayment[]
  transactions: Transaction[]
  accounts: LedgerAccount[]
  selectedMonth: string
  selectedYear: number
  cycleDay: number
  currency: string
  hideSensitive: boolean
  /** Sensitive mode or the balance toggle: either hides the page's figures. */
  passiveMask: boolean
  formatSensitive: (value: number) => React.ReactNode
  highlightedId: string | null
  onClearHighlight?: () => void
  globalPushEnabled: boolean
  thisDevicePushEnabled: boolean
  onToggleActive: (id: string) => void
  onDeletePayment: (id: string) => void
  onUpdateReminder?: (id: string, settings: RecurringReminderSettings) => void
  onRequestPayEarly: (id: string) => void
  onNavigateToLoan?: (loanId: string) => void
  onUndoSkip?: (bill: SkippedBill) => void
}

const MASKED_SORT_OPTIONS = [
  { value: 'name-asc', label: 'Name, A to Z' },
  { value: 'due-date', label: 'Due day of the month' },
]

/** Bills: what is left to pay this cycle, then the bills themselves with the unpaid ones first. */
export function BillsPanel({
  view, payments, activeRecurringPayments, transactions, accounts, selectedMonth, selectedYear, cycleDay, currency,
  hideSensitive, passiveMask, formatSensitive, highlightedId, onClearHighlight, onUndoSkip, ...billActions
}: BillsPanelProps) {
  const isExpanded = useIsExpanded()
  const [dayFilter, setDayFilter] = React.useState<string | null>(null)
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [billSheetRequested, setBillSheetRequested] = React.useState(false)
  const [averagesOpen, setAveragesOpen] = React.useState(false)

  // Picking a row uses the panel beside the list where there is one, so it drops any sheet request.
  const selectBill = React.useCallback((id: string | null) => {
    setSelectedId(id)
    setBillSheetRequested(false)
  }, [])

  // The cycle's occurrences with their paid state: the summary, the day strip and the list all read
  // this one model.
  const model = React.useMemo(() => buildBillTimelineModel({
    activeRecurringPayments,
    allPayments: payments,
    transactions,
    selectedMonth,
    selectedYear,
    cycleDay,
  }), [activeRecurringPayments, payments, transactions, selectedMonth, selectedYear, cycleDay])

  React.useEffect(() => { setDayFilter(null) }, [selectedMonth, selectedYear])

  const { clearCategoryFilters } = view
  React.useEffect(() => {
    if (!highlightedId) return
    // A global-search destination must win over a page-local filter that would otherwise leave
    // the user on the right page with no matching bill to reveal.
    clearCategoryFilters()
    setDayFilter(null)
  }, [highlightedId, clearCategoryFilters])

  const undoSkip = onUndoSkip && ((occurrence: ActiveRecurringPayment) => {
    const bill = skippedBillFrom(occurrence, cycleDay)
    if (bill) onUndoSkip(bill)
  })

  // One bill has nothing to filter or sort, but a filter left on must stay reachable to turn it off.
  const toolbar = (payments.length > 1 || view.selectedCategories.length > 0) && (
    <RecurringFilterBar
      selectedCategories={view.selectedCategories}
      sortOrder={view.sortOrder}
      sortOptions={hideSensitive ? MASKED_SORT_OPTIONS : undefined}
      onToggleCategoryFilter={view.handleToggleCategoryFilter}
      onClearFilters={view.clearCategoryFilters}
      onSortChange={view.setSortOrder}
    />
  )

  return (
    <section id="recurring-panel-recurring" aria-label="Recurring bills" className="space-y-6">
      {(payments.length > 0 || model.processedPayments.length > 0) && (
        <BillCycleCard
          model={model}
          payments={payments}
          currency={currency}
          isMasked={passiveMask}
          selectedDay={dayFilter}
          onSelectDay={setDayFilter}
          onOpenBill={id => {
            // The bill has to be in the list to be opened from it.
            view.clearCategoryFilters()
            setDayFilter(null)
            setSelectedId(id)
            setBillSheetRequested(true)
          }}
          onOpenAverages={() => setAveragesOpen(true)}
        />
      )}

      <HistoricalBills model={model} day={dayFilter} money={formatSensitive} hideSensitive={hideSensitive} onUndoSkip={undoSkip} />
      {isExpanded && toolbar}

      <RecurringBills
        payments={view.filteredAndSortedPayments}
        occurrences={model.processedPayments}
        totalCount={payments.length}
        toolbar={isExpanded ? undefined : toolbar}
        // Changing what the list shows swaps it at once; only a bill that changes group moves.
        viewKey={[selectedMonth, selectedYear, dayFilter, view.sortOrder, ...view.selectedCategories].join('|')}
        selectedId={selectedId}
        onSelect={selectBill}
        sheetRequested={billSheetRequested}
        onCloseSheet={() => setBillSheetRequested(false)}
        dayFilter={dayFilter}
        onClearDayFilter={() => setDayFilter(null)}
        hideSensitive={hideSensitive}
        formatSensitive={formatSensitive}
        isPaymentSyncing={view.isPaymentSyncing}
        isPaymentDeleting={view.isPaymentDeleting}
        onEditPayment={view.beginEditPayment}
        highlightedId={highlightedId}
        onClearHighlight={onClearHighlight}
        accounts={accounts}
        onUndoSkip={undoSkip}
        {...billActions}
      />

      <BillAveragesSheet
        isOpen={averagesOpen}
        onClose={() => setAveragesOpen(false)}
        recurringYear={view.recurringYear}
        totalCount={payments.filter(payment => !payment.isPendingDelete).length}
        isMasked={passiveMask}
        formatSensitive={formatSensitive}
      />
    </section>
  )
}
