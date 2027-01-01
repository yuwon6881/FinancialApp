import { forwardRef, Suspense, useCallback, useEffect, useImperativeHandle, useState } from 'react'
import type { LedgerAddPrefill } from '../../app/useCycleNavigation'
import { BottomSheet } from '../ui/BottomSheet'
import { TransactionFormBody } from './transaction-form/TransactionFormBody'
import { useTransactionForm } from './transaction-form/useTransactionForm'
import { useReceiptSplitScan } from './transaction-form/useReceiptSplitScan'
import type {
  ActiveRecurringPayment,
  CategorySummary,
  DraftTransaction,
  Transaction,
  TransactionCategory,
  AutocompleteSuggestion,
  TransactionDocumentChanges,
  LedgerAccount,
  SavingsGoal,
  SavingsGoalFundingBucket,
} from '../../types'
import type { ReceiptSplitDraft, ReceiptSplitFailure } from '../../lib/useReceiptSplitPolling'
import type { ReceiptScanResult } from '../../lib/api'
import type { SensitivePreferenceStatus } from '../../app/useAppPreferences'
import type { StabilityTopUpContext, UseTransactionFormOptions } from './transaction-form/useTransactionFormOptions'
import { lazyScreen } from '../../lib/lazyScreen'
import { MissingSheet } from '../MissingScreen'

const ReceiptSplitSheet = lazyScreen(() =>
  import('./ReceiptSplitSheet').then(module => ({ default: module.ReceiptSplitSheet })), MissingSheet)

export interface TransactionFormSheetProps {
  categories: TransactionCategory[]
  accounts?: LedgerAccount[]
  accountsLoading?: boolean
  currency: string
  hideSensitive: boolean
  sensitivePreferenceStatus?: SensitivePreferenceStatus
  autocompleteSuggestions: AutocompleteSuggestion[]
  transactions: Transaction[]
  essentialsAlloc: number
  growthAlloc: number
  stabilityAlloc: number
  rewardsAlloc: number
  cycleDay: number
  selectedMonth?: string
  selectedYear?: number
  stabilityBalance: number
  stabilityTarget: number
  stabilityOverflowRedirect: string
  /** Current-cycle balances and recovery state; eligibility follows the transaction posting date. */
  stabilityTopUpContext?: StabilityTopUpContext
  savingsGoals?: SavingsGoal[]
  reservedBills?: Record<SavingsGoalFundingBucket, number>
  activeRecurringPayments?: ActiveRecurringPayment[]
  ledgerSummaries?: CategorySummary[]
  ledgerSummariesLoading?: boolean
  onAddTransaction: UseTransactionFormOptions['onAddTransaction']
  onUpdateTransaction?: (
    id: string,
    transaction: Omit<Transaction, 'id'>,
    documentChanges?: TransactionDocumentChanges,
    original?: Transaction,
  ) => Promise<void> | void
  onUpdateDraftTransaction?: (
    id: string,
    transaction: Omit<Transaction, 'id'>,
    documentChanges: TransactionDocumentChanges,
  ) => Promise<void> | void
  onLoadDraftDocumentChanges?: (id: string) => Promise<TransactionDocumentChanges>
  onLoadStagedDocumentChanges?: (id: string) => Promise<TransactionDocumentChanges>
  onStartEditPending?: (id: string | null) => void
  onAddFormOpenChange?: (open: boolean) => void
  autoOpenAddForm?: boolean
  autoOpenTxType?: 'inflow' | 'outflow' | 'transfer' | null
  autoOpenPrefill?: LedgerAddPrefill | null
  onResetAutoOpen?: () => void
  receiptScanDraft?: { jobId: string; result: ReceiptScanResult } | null
  onReceiptScanStarted?: (scanId: string) => void
  onReceiptScanCleared?: (scanId: string) => void | Promise<void>
  activeScanJobIds?: string[]
  failedScanJob?: { jobId: string; errorMessage: string } | null
  aiEditDraft?: { nonce: number; id: string; changes: Record<string, unknown> } | null
  onAiEditDraftConsumed?: () => void
  onFetchTransactionById?: (id: string) => Promise<Transaction>
  onShowAlert?: (message: string, title?: string) => void
  onOutsideCycleSave?: (date: string) => void
  receiptSplitDraft?: ReceiptSplitDraft | null
  failedReceiptSplitJob?: ReceiptSplitFailure | null
  onReceiptSplitStarted?: (scanId: string) => void
  onReceiptSplitCleared?: (scanId: string) => void | Promise<void>
  /** Hands a still-running split scan back to the completion toast when this form goes away. */
  onReceiptSplitReviewReleased?: (scanId: string) => void
  autoOpenReceiptSplit?: boolean
  onResetAutoOpenReceiptSplit?: () => void
  onReceiptSplitOpenChange?: (open: boolean) => void
}

export interface TransactionPrefillDraft {
  description: string
  amount: number
  date?: string | null
  category?: string
  ledgerCategory?: string
  txType: 'inflow' | 'outflow'
  accountId?: string | null
}

export interface TransactionFormSheetRef {
  openFresh: () => void
  openWithDraft: (draft: TransactionPrefillDraft) => void
  handleStartEdit: (t: Transaction) => void
  handleStartDraft: (t: DraftTransaction) => Promise<void>
  handleCloseForm: () => void
}

export const TransactionFormSheet = forwardRef<TransactionFormSheetRef, TransactionFormSheetProps>((props, ref) => {
  // Closed, there is nothing here to cache; open, `form` changes with every keystroke.
  'use no memo'
  const form = useTransactionForm(props)
  const accountsLoading = props.accountsLoading ?? props.accounts === undefined
  const securityPending = props.sensitivePreferenceStatus === 'pending'
  const [isReceiptSplitOpen, setIsReceiptSplitOpen] = useState(false)
  const { onReceiptSplitOpenChange } = props
  const setReceiptSplitOpen = useCallback((open: boolean) => {
    setIsReceiptSplitOpen(open)
    onReceiptSplitOpenChange?.(open)
  }, [onReceiptSplitOpenChange])
  const hideSensitive = props.hideSensitive
  const onShowAlert = props.onShowAlert
  // The scan this form is spinning on opens its editor here rather than waiting to be found: the
  // completion toast lasts seconds, and the Ledger's review banner is behind this very sheet.
  const reviewSplitDraft = useCallback(() => {
    if (hideSensitive) {
      onShowAlert?.('Reveal sensitive data to review the scanned receipt.', 'Split Receipt')
      return
    }
    setReceiptSplitOpen(true)
  }, [hideSensitive, onShowAlert, setReceiptSplitOpen])
  const splitScan = useReceiptSplitScan({
    receiptSplitDraft: props.receiptSplitDraft,
    failedReceiptSplitJob: props.failedReceiptSplitJob,
    onReceiptSplitStarted: props.onReceiptSplitStarted,
    onReviewDraft: reviewSplitDraft,
    onReleaseReview: props.onReceiptSplitReviewReleased,
    onError: form.scanner.setScanError,
  })

  useImperativeHandle(ref, () => ({
    openFresh: form.openFresh,
    openWithDraft: form.openWithDraft,
    handleStartEdit: form.handleStartEdit,
    handleStartDraft: form.handleStartDraft,
    handleCloseForm: form.handleCloseForm,
  }))

  useEffect(() => {
    if (!props.autoOpenReceiptSplit) return
    // Consuming the flag while masked used to make Review do nothing at all, with no explanation.
    reviewSplitDraft()
    props.onResetAutoOpenReceiptSplit?.()
  }, [props.autoOpenReceiptSplit, props.onResetAutoOpenReceiptSplit, reviewSplitDraft])

  useEffect(() => {
    if (props.hideSensitive) setReceiptSplitOpen(false)
  }, [props.hideSensitive, setReceiptSplitOpen])

  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    if (query.get('receiptScan') !== '1' || !form.state.showAddForm) return
    query.delete('receiptScan')
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query.size ? `?${query}` : ''}${window.location.hash}`)
    if (form.state.mode === 'create') form.scanner.setShowScanPicker(true)
  }, [form.scanner.setShowScanPicker, form.state.mode, form.state.showAddForm])

  const title = form.state.mode === 'edit'
    ? 'Edit Transaction'
    : form.state.mode === 'draft' ? 'Edit Draft' : form.state.captureId ? 'Review Detected Transaction' : 'Add Transaction'

  return (
    <>
    <BottomSheet
      isOpen={form.state.showAddForm}
      onClose={form.handleCloseForm}
      title={title}
    >
      <TransactionFormBody
        form={form}
        splitScan={splitScan}
        categories={props.categories}
        accounts={props.accounts}
        accountsLoading={accountsLoading}
        currency={props.currency}
        hideSensitive={props.hideSensitive}
        securityPending={securityPending}
        selectedMonth={props.selectedMonth}
        selectedYear={props.selectedYear}
        cycleDay={props.cycleDay}
        isLoadingBalances={!props.ledgerSummaries && Boolean(props.ledgerSummariesLoading)}
      />
    </BottomSheet>
    {isReceiptSplitOpen && props.receiptSplitDraft && (
      <Suspense fallback={null}>
        <ReceiptSplitSheet
          isOpen
          currency={props.currency}
          draft={props.receiptSplitDraft}
          onClear={scanId => props.onReceiptSplitCleared?.(scanId)}
          onClose={() => setReceiptSplitOpen(false)}
          onUseResult={form.applyPrefill}
        />
      </Suspense>
    )}
    </>
  )
})

TransactionFormSheet.displayName = 'TransactionFormSheet'
