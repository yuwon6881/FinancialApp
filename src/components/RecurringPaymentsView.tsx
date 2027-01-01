import React, { Suspense } from 'react'
import type { LedgerAccount, Loan, LoanRepaymentPreviewCycle, RecurringPayment, RecurringReminderSettings, SkippedBill, TransactionCategory, ActiveRecurringPayment, StabilityReloadAnswer, Transaction } from '../types'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { LoansSectionSkeleton } from './ui/skeletons/FeatureSkeletons'
import { useAppContext } from '../contexts/AppContext'
import { RecurringPaymentsHeader } from './recurring/RecurringPaymentsHeader'
import { BillsPanel } from './recurring/BillsPanel'
import { RecurringPaymentFormSheet } from './recurring/RecurringPaymentFormSheet'
import { useRecurringPaymentsView } from './recurring/useRecurringPaymentsView'
import { APP_LOCATION_CHANGED_EVENT, isLoansLocation } from '../lib/appLocation'
import type { LoanLoadStatus } from '../app/financialData/useLoanData'
import { formatSensitiveAmount } from './recurring/formatters'
import type { PaymentBucketContext } from '../lib/transactionBucketWarnings'
import { occurrencePaidSoFar, occurrenceRemaining } from '../lib/recurringPayments'
import { lazyScreen } from '../lib/lazyScreen'

const LoansSection = lazyScreen(() => import('./recurring/loans/LoansSection').then(module => ({ default: module.LoansSection })))
import { PayEarlySheet } from './recurring/PayEarlySheet'

/** Bills and Loans share this view; Plan's section row chooses between them by address. */
type RecurringTabId = 'recurring' | 'loans'

function parseInitialRecurringTab(highlightedLoanId: string | null | undefined): RecurringTabId {
  if (highlightedLoanId) return 'loans'
  if (typeof window !== 'undefined') {
    if (isLoansLocation(window.location.pathname, window.location.search) || window.location.hash.includes('loan')) return 'loans'
  }
  return 'recurring'
}

interface RecurringPaymentsViewProps {
  payments: RecurringPayment[]
  accounts: LedgerAccount[]
  activeRecurringPayments: ActiveRecurringPayment[]
  transactions?: Transaction[]
  selectedMonth: string
  selectedYear: number
  cycleDay: number
  /** Today's bucket balances, bills and commitments, so paying early or repaying a loan warns when it reaches money set aside. */
  bucketContext?: PaymentBucketContext
  onAddPayment: (payment: Omit<RecurringPayment, 'id'>) => void
  onToggleActive: (id: string) => void
  onDeletePayment: (id: string) => void
  onUpdatePayment: (id: string, payment: RecurringPayment, opened?: RecurringPayment) => void
  hideSensitive?: boolean
  categories: TransactionCategory[]
  currency?: string
  autoOpenAddForm?: boolean
  onResetAutoOpen?: () => void
  isSwitchingCycle?: boolean
  highlightedRecurringId?: string | null
  onClearHighlightedRecurring?: () => void
  highlightedLoanId?: string | null
  onClearHighlightedLoan?: () => void
  activeSyncId?: string | null
  activeSyncIds?: string[]
  deletingId?: string | null
  aiDraft?: { nonce: number; fields: Record<string, unknown> } | null
  aiEditDraft?: { nonce: number; id: string; changes: Record<string, unknown> } | null
  onAiDraftConsumed?: () => void
  onAiEditDraftConsumed?: () => void
  globalPushEnabled?: boolean
  thisDevicePushEnabled?: boolean
  onUpdateReminder?: (id: string, settings: RecurringReminderSettings) => void
  onUndoSkip?: (bill: SkippedBill) => void
  onPayEarly?: (id: string, amount?: number, accountId?: string, settlesOccurrence?: boolean, previousPaid?: number, reload?: StabilityReloadAnswer) => Promise<void> | void
  loans?: Loan[]
  onNavigateToLoan?: (loanId: string) => void
  onAddLoan?: (loan: Partial<Loan>) => void
  onUpdateLoan?: (id: string, loan: Loan, opened?: Loan) => void
  onRequestDeleteLoan?: (id: string) => void
  loanLoadStatus?: LoanLoadStatus
  hasLoadedLoans?: boolean
  onLoadLoans?: () => Promise<Loan[]>
  onExplainLoan?: (loan: Loan) => void
  onAdvanceRepayment?: (id: string, cycles: number, accountId?: string, previewFingerprint?: string, previewOccurrences?: LoanRepaymentPreviewCycle[], reload?: StabilityReloadAnswer) => Promise<void>
  onFullSettlement?: (id: string, quoteAmount: number, accountId?: string, reload?: StabilityReloadAnswer) => Promise<void>
  onUndoRepayment?: (actionId: string, loanId?: string) => Promise<void>
}

export const RecurringPaymentsView: React.FC<RecurringPaymentsViewProps> = ({
  payments,
  accounts,
  activeRecurringPayments,
  transactions = [],
  selectedMonth,
  selectedYear,
  cycleDay,
  bucketContext,
  onAddPayment,
  onToggleActive,
  onDeletePayment,
  onUpdatePayment,
  hideSensitive: hideSensitiveProp,
  categories,
  currency: currencyProp,
  autoOpenAddForm,
  onResetAutoOpen,
  isSwitchingCycle = false,
  highlightedRecurringId = null,
  onClearHighlightedRecurring,
  highlightedLoanId: highlightedLoanIdProp = null,
  onClearHighlightedLoan: onClearHighlightedLoanProp,
  activeSyncId: activeSyncIdProp,
  activeSyncIds: activeSyncIdsProp,
  deletingId: deletingIdProp,
  aiDraft = null,
  aiEditDraft = null,
  onAiDraftConsumed,
  onAiEditDraftConsumed,
  globalPushEnabled = false,
  thisDevicePushEnabled = true,
  onUpdateReminder,
  onUndoSkip,
  onPayEarly = () => {},
  loans = [],
  onNavigateToLoan,
  onAddLoan = () => {},
  onUpdateLoan = () => {},
  onRequestDeleteLoan = () => {},
  loanLoadStatus = 'idle',
  hasLoadedLoans = false,
  onLoadLoans = async () => [],
  onExplainLoan,
  onAdvanceRepayment,
  onFullSettlement,
  onUndoRepayment,
}) => {
  const app = useAppContext()
  const hideSensitive = hideSensitiveProp ?? app.hideSensitive
  const currency = currencyProp ?? app.currency
  const passiveMask = hideSensitive || Boolean(app.maskPassiveFinancialFigures)
  const formatPassive = React.useCallback((value: number) => formatSensitiveAmount(value, passiveMask, currency), [currency, passiveMask])
  const activeSyncId = activeSyncIdProp ?? app.activeSyncId
  const activeSyncIds = activeSyncIdsProp
    ?? (activeSyncIdProp !== undefined
      ? (activeSyncIdProp ? [activeSyncIdProp] : [])
      : (app.activeSyncIds?.length ? app.activeSyncIds : (app.activeSyncId ? [app.activeSyncId] : [])))
  const deletingId = deletingIdProp ?? app.deletingId
  const [activeTab, setActiveTab] = React.useState<RecurringTabId>(() => parseInitialRecurringTab(highlightedLoanIdProp))
  const [payEarlyPayment, setPayEarlyPayment] = React.useState<RecurringPayment | null>(null)
  React.useEffect(() => {
    if (hideSensitive) setPayEarlyPayment(null)
  }, [hideSensitive])
  // Pay Early always targets an occurrence that is still in the future, and the pending-due list
  // only ever holds occurrences due today or earlier -- so the lookup below never matched and the
  // sheet fell back to the bill's full price. That is only wrong once the occurrence already has a
  // part payment against it, which is exactly what paying part of it early creates: the second
  // sheet then quoted the whole bill again and posted an optimistic row for it, and the amount
  // visibly dropped to the real remainder after the server answered.
  const payEarlyOccurrence = React.useMemo<ActiveRecurringPayment | null>(() => {
    if (!payEarlyPayment?.nextDueDate) return null
    const dueOccurrence = activeRecurringPayments.find(occurrence =>
      occurrence.recurringPaymentId === payEarlyPayment.id
      && occurrence.dueDate === payEarlyPayment.nextDueDate)
    if (dueOccurrence) return dueOccurrence

    const scheduledAmount = Math.abs(payEarlyPayment.nextScheduledAmount ?? payEarlyPayment.amount)
    // An earlier part payment can sit in a cycle that isn't loaded, so the bill's own figure comes first.
    const paidAmount = payEarlyPayment.nextPaidAmount
      ?? occurrencePaidSoFar(transactions, payEarlyPayment.id, payEarlyPayment.nextDueDate)
    // Nothing recorded yet: leave it to the sheet's own fallback rather than inventing an occurrence
    // the ledger has no rows for.
    if (paidAmount <= 0) return null
    return {
      id: `${payEarlyPayment.id}-${payEarlyPayment.nextDueDate}`,
      recurringPaymentId: payEarlyPayment.id,
      name: payEarlyPayment.name,
      amount: scheduledAmount,
      scheduledAmount,
      paidAmount,
      remainingAmount: occurrenceRemaining(scheduledAmount, paidAmount),
      category: payEarlyPayment.category,
      ledgerCategory: payEarlyPayment.ledgerCategory,
      dueDate: payEarlyPayment.nextDueDate,
      isPaid: false,
      isDiscarded: false,
      status: 'PartiallyPaid',
    }
  }, [activeRecurringPayments, payEarlyPayment, transactions])

  // The sheet keeps the bill as it was when it opened. Paid or changed on another device since, the
  // same press would record the next month's bill, or an amount nobody was shown.
  const handlePayOpenBill: typeof onPayEarly = (id, ...payment) => {
    const current = payments.find(bill => bill.id === id)
    const isAsShown = current?.active && payEarlyPayment
      && current.nextDueDate === payEarlyPayment.nextDueDate
      && current.amount === payEarlyPayment.amount
      && current.nextPaidAmount === payEarlyPayment.nextPaidAmount
    if (!isAsShown) throw new Error('This bill changed while it was open. Close this and check what is due.')
    return onPayEarly(id, ...payment)
  }
  const currentHighlightedLoanId = highlightedLoanIdProp

  const handleClearHighlightedLoan = React.useCallback(() => {
    onClearHighlightedLoanProp?.()
  }, [onClearHighlightedLoanProp])


  React.useEffect(() => {
    const syncFromLocation = () => {
      const search = window.location.search
      if (isLoansLocation(window.location.pathname, search) || window.location.hash.includes('loan')) {
        setActiveTab('loans')
      } else {
        setActiveTab('recurring')
      }
    }
    window.addEventListener(APP_LOCATION_CHANGED_EVENT, syncFromLocation)
    window.addEventListener('popstate', syncFromLocation)
    return () => {
      window.removeEventListener(APP_LOCATION_CHANGED_EVENT, syncFromLocation)
      window.removeEventListener('popstate', syncFromLocation)
    }
  }, [])

  React.useEffect(() => {
    if (highlightedRecurringId) {
      setActiveTab('recurring')
    }
  }, [highlightedRecurringId])

  React.useEffect(() => {
    if (currentHighlightedLoanId) {
      setActiveTab('loans')
    }
  }, [currentHighlightedLoanId])

  const prevActiveTabRef = React.useRef(activeTab)
  React.useEffect(() => {
    if (prevActiveTabRef.current === 'loans' && activeTab !== 'loans' && currentHighlightedLoanId) {
      handleClearHighlightedLoan()
    }
    prevActiveTabRef.current = activeTab
  }, [activeTab, currentHighlightedLoanId, handleClearHighlightedLoan])

  React.useEffect(() => {
    void onLoadLoans().catch(() => undefined)
  }, [onLoadLoans])

  const [isLoanFormOpen, setIsLoanFormOpen] = React.useState(false)
  const isLoansKnown = hasLoadedLoans || loanLoadStatus === 'cached' || loanLoadStatus === 'ready'
  const trackedLoans = loans.filter(loan => !loan.isPendingDelete)
  const loanTotalOutstanding = isLoansKnown && trackedLoans.every(loan => loan.scheduleStatus !== 'Incomplete' && !loan.isRecalculating)
    ? trackedLoans.reduce((total, loan) => total + Math.max(0, loan.snapshot.outstandingBalance), 0)
    : null
  const loanTotalAnnual = isLoansKnown && trackedLoans.every(loan => loan.scheduleStatus !== 'Incomplete' && !loan.isRecalculating)
    ? trackedLoans.reduce((total, loan) => {
        if (loan.snapshot.outstandingBalance <= 0) return total
        const isAnnual = loan.scheduleFrequency === 'Annually'
        const annualAmt = isAnnual ? loan.snapshot.scheduledPayment : loan.snapshot.scheduledPayment * 12
        return total + annualAmt
      }, 0)
    : null

  const view = useRecurringPaymentsView({
    payments,
    loans,
    accounts,
    categories,
    hideSensitive,
    sensitivePreferenceStatus: app.sensitivePreferenceStatus,
    currency,
    activeSyncId,
    activeSyncIds,
    deletingId,
    onAddPayment,
    onUpdatePayment,
    autoOpenAddForm,
    onResetAutoOpen,
    aiDraft,
    aiEditDraft,
    onAiDraftConsumed,
    onAiEditDraftConsumed,
  })

  if (isSwitchingCycle && activeTab === 'recurring') {
    return <CycleSkeleton variant="recurring" />
  }

  return (
    <div className="space-y-6">

      {/* Header section with Stats */}
      <RecurringPaymentsHeader
        activeView={activeTab}
        loanTotalOutstanding={loanTotalOutstanding}
        loanTotalAnnual={loanTotalAnnual}
        loanCount={trackedLoans.length}
        loans={trackedLoans}
        showAddForm={view.showAddForm}
        hideSensitive={passiveMask}
        formatSensitive={formatPassive}
        onToggleForm={view.toggleAddForm}
        onAddLoan={() => setIsLoanFormOpen(true)}
      />

      {activeTab === 'recurring' && (
        <BillsPanel
          view={view}
          payments={payments}
          activeRecurringPayments={activeRecurringPayments}
          transactions={transactions}
          accounts={accounts}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          cycleDay={cycleDay}
          currency={currency}
          hideSensitive={hideSensitive}
          passiveMask={passiveMask}
          formatSensitive={formatPassive}
          highlightedId={highlightedRecurringId}
          onClearHighlight={onClearHighlightedRecurring}
          globalPushEnabled={globalPushEnabled}
          thisDevicePushEnabled={thisDevicePushEnabled}
          onToggleActive={onToggleActive}
          onDeletePayment={onDeletePayment}
          onUpdateReminder={onUpdateReminder}
          onUndoSkip={onUndoSkip}
          onRequestPayEarly={(id) => {
            const payment = payments.find(p => p.id === id)
            if (payment) setPayEarlyPayment(payment)
          }}
          onNavigateToLoan={onNavigateToLoan}
        />
      )}

      {/* The fallback is a real skeleton, not a lone pulsing bar: it is the first thing a user
          sees when the Loans tab opens, so it should have the shape of what is about to arrive. */}
      {activeTab === 'loans' && (
        <section
          id="recurring-panel-loans"
          aria-label="Loans"
          className="space-y-6"
        >
          <Suspense fallback={<LoansSectionSkeleton />}>
            <LoansSection
              loans={loans}
              payments={payments}
              accounts={accounts}
              currency={currency}
              cycleDay={cycleDay}
              bucketContext={bucketContext}
              hideSensitive={hideSensitive}
              formatSensitive={formatPassive}
              activeSyncIds={activeSyncIds}
              onAddLoan={onAddLoan}
              onUpdateLoan={onUpdateLoan}
              onRequestDeleteLoan={onRequestDeleteLoan}
              loadStatus={loanLoadStatus}
              onLoad={onLoadLoans}
              onExplain={onExplainLoan}
              onAdvanceRepayment={onAdvanceRepayment}
              onFullSettlement={onFullSettlement}
              onUndoRepayment={onUndoRepayment}
              highlightedLoanId={currentHighlightedLoanId}
              onClearHighlightedLoan={handleClearHighlightedLoan}
              isAddFormOpen={isLoanFormOpen}
              onOpenAddForm={() => setIsLoanFormOpen(true)}
              onCloseAddForm={() => setIsLoanFormOpen(false)}
            />
          </Suspense>
        </section>
      )}

      {/* Slide-over Form for Adding / Editing a Subscription */}
      <RecurringPaymentFormSheet
        isOpen={view.showAddForm}
        editingPayment={view.editingPayment}
        errors={view.errors}
        name={view.name}
        amount={view.amount}
        category={view.category}
        ledgerCategory={view.ledgerCategory}
        accountId={view.accountId}
        accounts={accounts}
        frequency={view.frequency}
        startDateInput={view.startDateInput}
        endDateInput={view.endDateInput}
        amountMode={view.amountMode} onAmountModeChange={view.setAmountMode}
        paymentMode={view.paymentMode}
        categories={categories}
        currency={currency}
        mutationBlocked={hideSensitive || app.sensitivePreferenceStatus === 'pending'}
        securityPending={app.sensitivePreferenceStatus === 'pending'}
        firstInputRef={view.firstInputRef}
        onNameChange={view.handleNameChange}
        onAmountChange={view.handleAmountFieldChange}
        onCategoryChange={view.setCategory}
        onLedgerCategoryChange={view.setLedgerCategory}
        onAccountIdChange={view.setAccountId}
        onFrequencyChange={view.setFrequency}
        onStartDateChange={view.handleStartDateChange}
        onEndDateChange={view.setEndDateInput}
        onPaymentModeChange={view.handlePaymentModeChange}
        onSubmit={view.handleSubmit}
        onCancel={view.handleCancelForm}
      />

      <Suspense fallback={null}>
        {!hideSensitive && payEarlyPayment && (
          <PayEarlySheet
            isOpen={true}
            onClose={() => setPayEarlyPayment(null)}
            payment={payEarlyPayment}
            occurrence={payEarlyOccurrence}
            accounts={accounts}
            currency={currency}
            cycleDay={cycleDay}
            bucketContext={bucketContext}
            onPayEarly={handlePayOpenBill}
          />
        )}
      </Suspense>
    </div>
  )
}
