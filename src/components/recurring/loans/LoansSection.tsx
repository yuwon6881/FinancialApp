import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { Landmark, Plus } from 'lucide-react'
import type { LedgerAccount, Loan, LoanRepaymentPreviewCycle, RecurringPayment, StabilityReloadAnswer } from '../../../types'
import type { PaymentBucketContext } from '../../../lib/transactionBucketWarnings'
import { Button } from '../../ui/Button'
import { CustomConfirmModal } from '../../ui/CustomConfirmModal'
import { LoanCard } from './LoanCard'
import { LoanFormSheet } from './LoanFormSheet'
import { LoanRepaymentSheet } from '../LoanRepaymentSheet'
import { useLoansView } from './view/useLoansView'
import { useIsExpanded } from '../../../lib/breakpoints'
import { RecurringFilterBar } from '../RecurringFilterBar'
import { InfoHint } from '../../ui/InfoHint'
import type { LoanLoadStatus } from '../../../app/financialData/useLoanData'
import { useHighlightedElement } from '../../ui/useHighlightedElement'
import { LoanCardsSkeleton } from '../../ui/skeletons/FeatureSkeletons'
import { DataTablePagination } from '../../ui/DataTable'
import { useClientPagination } from '../../ui/useClientPagination'
import { EmptyState } from '../../ui/EmptyState'

interface LoansSectionProps {
  loans: Loan[]
  payments: RecurringPayment[]
  accounts?: LedgerAccount[]
  currency: string
  /** Day the financial cycle starts, for a repayment that comes out of the Stability fund. */
  cycleDay?: number
  /** Today's bucket balances, bills and commitments, for the repayment sheet's bucket warning. */
  bucketContext?: PaymentBucketContext
  hideSensitive: boolean
  formatSensitive: (value: number) => ReactNode
  activeSyncIds: string[]
  onAddLoan: (loan: Partial<Loan>) => void
  onUpdateLoan: (id: string, loan: Loan, opened?: Loan) => void
  onRequestDeleteLoan: (id: string) => void
  loadStatus: LoanLoadStatus
  onLoad: () => Promise<Loan[]>
  onExplain?: (loan: Loan) => void
  onAdvanceRepayment?: (id: string, cycles: number, accountId?: string, previewFingerprint?: string, previewOccurrences?: LoanRepaymentPreviewCycle[], reload?: StabilityReloadAnswer) => Promise<void>
  onFullSettlement?: (id: string, quoteAmount: number, accountId?: string, reload?: StabilityReloadAnswer) => Promise<void>
  onUndoRepayment?: (actionId: string, loanId?: string) => Promise<void>
  highlightedLoanId?: string | null
  onClearHighlightedLoan?: () => void
  /** Owned by the parent so the summary card's New Loan button can open this section's form. */
  isAddFormOpen: boolean
  onOpenAddForm: () => void
  onCloseAddForm: () => void
}
export function LoansSection({
  loans,
  payments,
  accounts = [],
  currency,
  cycleDay,
  bucketContext,
  hideSensitive,
  formatSensitive,
  activeSyncIds,
  onAddLoan,
  onUpdateLoan,
  onRequestDeleteLoan,
  loadStatus,
  onLoad,
  onExplain,
  onAdvanceRepayment,
  onFullSettlement,
  onUndoRepayment,
  highlightedLoanId = null,
  onClearHighlightedLoan,
  isAddFormOpen,
  onOpenAddForm,
  onCloseAddForm,
}: LoansSectionProps) {
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null)
  const [repayingLoan, setRepayingLoan] = useState<Loan | null>(null)
  const [advanceUndo, setAdvanceUndo] = useState<{ actionId: string; loanId: string; kind: 'advance' | 'settlement' } | null>(null)

  const openAdd = () => {
    setEditingLoan(null)
    onOpenAddForm()
  }
  const openEdit = (loan: Loan) => {
    setEditingLoan(loan)
    onOpenAddForm()
  }
  const closeForm = () => {
    setEditingLoan(null)
    onCloseAddForm()
  }
  const handleSave = (loan: Partial<Loan>) => {
    if (editingLoan) {
      onUpdateLoan(editingLoan.id, { ...editingLoan, ...loan } as Loan, editingLoan)
    } else {
      onAddLoan(loan)
    }
  }

  useEffect(() => {
    if (!hideSensitive) return
    setEditingLoan(null)
    setRepayingLoan(null)
    setAdvanceUndo(null)
    if (isAddFormOpen) onCloseAddForm()
  }, [hideSensitive, isAddFormOpen, onCloseAddForm])

  const view = useLoansView(loans, payments, activeSyncIds, hideSensitive)
  const isExpanded = useIsExpanded()
  const highlightedIndex = highlightedLoanId
    ? view.filteredAndSortedLoans.findIndex(loan => loan.id === highlightedLoanId)
    : -1
  const pagination = useClientPagination(view.filteredAndSortedLoans.length, 9, highlightedIndex)
  const visibleLoans = view.filteredAndSortedLoans.slice(pagination.start, pagination.end)

  useHighlightedElement(highlightedLoanId ? `loan-card-${highlightedLoanId}` : null, onClearHighlightedLoan)

  useEffect(() => {
    if (highlightedLoanId && view.selectedCategories.length > 0) {
      view.clearCategories()
    }
  }, [highlightedLoanId, view])

  useEffect(() => {
    void onLoad().catch(() => undefined)
  }, [onLoad])

  // One loan has nothing to filter or sort, and two controls above a single card is most of what
  // makes this screen feel busy.
  const filterBar = loans.length > 1 && (
    <RecurringFilterBar
      selectedCategories={view.selectedCategories}
      sortOrder={view.sortOrder}
      onToggleCategoryFilter={view.toggleCategory}
      onClearFilters={view.clearCategories}
      onSortChange={view.setSortOrder}
      filterAriaLabel="Filter loans by linked bill category"
      sortAriaLabel="Sort loans"
      sortOptions={[
        { value: 'amount-desc', label: 'Owed, high to low' },
        { value: 'amount-asc', label: 'Owed, low to high' },
        { value: 'name-asc', label: 'Name, A to Z' },
        { value: 'payoff-date', label: 'Expected payoff' },
      ].filter(option => !hideSensitive || !option.value.startsWith('amount-'))}
    />
  )

  return (
    <section className="space-y-4" aria-label="Loans list">
      {/* Adding a loan is the summary card's New Loan button, matching where New Subscription sits
          on the bills tab. Only the empty state repeats the action, where there is nothing else to do. */}
      <div className="flex items-center justify-between gap-3">
        <h3 className="flex items-center gap-1 px-1 text-label font-medium text-muted-foreground">
          Tracked loans
          <InfoHint
            label="tracked loans"
            text="Follow repayments, interest splits, and estimated payoff dates."
          />
        </h3>
        {!isExpanded && filterBar}
      </div>

      {isExpanded && filterBar}

      {(loadStatus === 'idle' || loadStatus === 'loading') && loans.length === 0 ? (
        <LoanCardsSkeleton />
      ) : loadStatus === 'error' && loans.length === 0 ? (
        <div className="rounded-2xl border border-destructive/30 bg-destructive/10 p-5 text-center text-xs text-destructive">
          <p className="font-semibold">{navigator.onLine === false ? 'Loans are not available offline until loaded once.' : 'Could not load loans.'}</p>
          <Button variant="tertiary" size="sm" className="mt-3" onClick={() => void onLoad()}>Retry</Button>
        </div>
      ) : loans.length === 0 ? (
        <EmptyState
          className="bg-card/40 sm:p-8"
          icon={<Landmark className="size-5" aria-hidden="true" />}
          title="No loans tracked yet"
          description="Link a recurring bill to track repayment."
          actions={(
            <Button variant="primary" size="sm" onClick={openAdd} disabled={hideSensitive} title={hideSensitive ? 'Unhide balances to add a loan' : undefined}>
              <Plus className="size-3.5" aria-hidden="true" />
              Add your first loan
            </Button>
          )}
        />
      ) : view.filteredAndSortedLoans.length === 0 ? (
        <EmptyState density="compact" className="rounded-2xl p-6" title="No loans match the selected filters." />
      ) : (
        <div className="space-y-4 w-full min-w-0 max-w-full">
        <div className="grid w-full min-w-0 grid-cols-1 gap-4 2xl:grid-cols-2">
          {visibleLoans.map(loan => (
            <div key={loan.id} className="w-full min-w-0">
              <LoanCard
                loan={loan}
                hideSensitive={hideSensitive}
                formatSensitive={formatSensitive}
                isSyncing={view.activeSyncIdSet.has(loan.id)}
                onEdit={() => openEdit(loan)}
                onDelete={() => onRequestDeleteLoan(loan.id)}
                onExplain={onExplain ? () => onExplain(loan) : undefined}
                onRepay={() => setRepayingLoan(loan)}
                onUndoAdvanceRepayment={onUndoRepayment
                  ? actionId => setAdvanceUndo({ actionId, loanId: loan.id, kind: 'advance' })
                  : undefined}
                onUndoSettlement={loan.settlementActionId && onUndoRepayment
                  ? () => setAdvanceUndo({ actionId: loan.settlementActionId!, loanId: loan.id, kind: 'settlement' })
                  : undefined}
              />
            </div>
          ))}
        </div>
        {view.filteredAndSortedLoans.length > pagination.pageSize && (
          <DataTablePagination
            centerOnMobile
            currentPage={pagination.page}
            pageSize={pagination.pageSize}
            totalItems={view.filteredAndSortedLoans.length}
            totalPages={pagination.totalPages}
            showPageSize={false}
            onPageChange={pagination.setPage}
            onPageSizeChange={() => undefined}
          />
        )}
        </div>
      )}

      {!hideSensitive && <LoanFormSheet
        currency={currency}
        isOpen={isAddFormOpen}
        editingLoan={editingLoan}
        payments={payments}
        linkedPaymentIds={view.linkedPaymentIds}
        onClose={closeForm}
        onSave={handleSave}
      />}

      <CustomConfirmModal
        isOpen={Boolean(advanceUndo) && !hideSensitive}
        title={advanceUndo?.kind === 'settlement' ? 'Undo full settlement?' : 'Undo advance repayment?'}
        message={advanceUndo?.kind === 'settlement'
          ? 'This removes the settlement transaction, reopens the loan, and resumes its recurring bill schedule.'
          : 'This removes the repayment entries and recalculates the loan balance and bill statuses.'}
        confirmText={advanceUndo?.kind === 'settlement' ? 'Undo settlement' : 'Undo repayment'}
        onCancel={() => setAdvanceUndo(null)}
        onConfirm={() => {
          if (advanceUndo && !hideSensitive) void onUndoRepayment?.(advanceUndo.actionId, advanceUndo.loanId)
          setAdvanceUndo(null)
        }}
      />

      {!hideSensitive && <LoanRepaymentSheet
        isOpen={Boolean(repayingLoan)}
        loan={repayingLoan}
        payment={repayingLoan ? payments.find(p => p.id === repayingLoan.recurringPaymentId) : null}
        accounts={accounts}
        currency={currency}
        cycleDay={cycleDay}
        bucketContext={bucketContext}
        onClose={() => setRepayingLoan(null)}
        onAdvanceRepayment={onAdvanceRepayment ?? (async () => {})}
        onFullSettlement={onFullSettlement ?? (async () => {})}
      />}
    </section>
  )
}
