import { forwardRef, lazy, Suspense, useCallback, useEffect, useImperativeHandle, useState } from 'react'
import { useAppContext } from '../../contexts/AppContext'
import type { LedgerAddPrefill } from '../../app/useCycleNavigation'
import { BottomSheet } from '../ui/BottomSheet'
import { ReceiptScanPicker } from './transaction-form/ReceiptScanPicker'
import { ReceiptScanStatus } from './transaction-form/ReceiptScanStatus'
import { TransactionTypeFields } from './transaction-form/TransactionTypeFields'
import { TransactionFormFields } from './transaction-form/TransactionFormFields'
import { useTransactionForm } from './transaction-form/useTransactionForm'
import { TransactionDocumentsField } from './transaction-form/TransactionDocumentsField'
import { useReceiptSplitScan } from './transaction-form/useReceiptSplitScan'
import type { TransactionType } from './transaction-form/transactionFormReducer'
import type {
  ActiveRecurringPayment,
  CategorySummary,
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
import { useSessionSafeDraftIds } from '../../lib/sessionSafeDrafts'
import { Button } from '../ui/Button'
import { ModalActions } from '../ui/ModalActions'
import { cn } from '../../lib/utils'
import { ADD_ANOTHER_ATTRIBUTE } from './transaction-form/useTransactionFormSubmit'
import { CapturedAlertNotice } from './transaction-form/CapturedAlertNotice'
import { BucketImpactLine } from './transaction-form/BucketImpactLine'
import type { StabilityTopUpContext, UseTransactionFormOptions } from './transaction-form/useTransactionFormOptions'
import { financialCalendarDate } from '../../lib/financialDate'

const ReceiptSplitSheet = lazy(() =>
  import('./ReceiptSplitSheet').then(module => ({ default: module.ReceiptSplitSheet })))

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
  handleStartDraft: (t: Transaction) => Promise<void>
  handleCloseForm: () => void
}

export const TransactionFormSheet = forwardRef<TransactionFormSheetRef, TransactionFormSheetProps>((props, ref) => {
  const app = useAppContext()
  const form = useTransactionForm(props)
  const accountsLoading = props.accountsLoading ?? props.accounts === undefined
  const securityPending = props.sensitivePreferenceStatus === 'pending'
  const sessionSafeDraftIds = useSessionSafeDraftIds()
  const isEdit = form.state.mode === 'edit'
  const isRestrictedDraft = form.state.mode === 'draft' && (!form.state.editingId || !sessionSafeDraftIds.has(form.state.editingId))
  const saveDisabled = (isEdit && (props.hideSensitive || securityPending))
    || (isRestrictedDraft && props.hideSensitive)
    || accountsLoading
    || form.isSubmitting
  const [isReceiptSplitOpen, setIsReceiptSplitOpen] = useState(false)
  const setReceiptSplitOpen = useCallback((open: boolean) => {
    setIsReceiptSplitOpen(open)
    props.onReceiptSplitOpenChange?.(open)
  }, [props.onReceiptSplitOpenChange])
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

  // Only a typed new entry can chain into the next one; edits, drafts and detected purchases each
  // belong to one row.
  const offersAddAnother = form.state.mode === 'create' && !form.state.captureId
  const hasSecondaryActionRow = offersAddAnother || form.canDiscardCapture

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
      <form noValidate onSubmit={form.handleSubmit} className="space-y-5">
        {form.state.captureId && !props.hideSensitive && (
          <CapturedAlertNotice source={form.state.captureSource} notices={form.state.captureNotices} excerpt={form.state.captureExcerpt} />
        )}
        {isEdit && securityPending && (
          <p className="rounded-control inset-group px-3.5 py-2.5 text-body text-muted-foreground" role="status">
            Finishing security check… You can fill this form in, but saving is temporarily disabled.
          </p>
        )}
        {accountsLoading && !props.hideSensitive && (
          <p className="rounded-control inset-group px-3.5 py-2.5 text-body text-muted-foreground" role="status">
            Loading accounts… This form will be ready to save when account data arrives.
          </p>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <TransactionTypeFields
            txType={form.state.ledgerCategory === 'AccountMove' ? 'transfer' : form.state.transactionType}
            onChangeTxType={(type: TransactionType) => form.changeTransactionType(type)}
            disabled={form.state.mode === 'edit'}
          />

          <TransactionFormFields
            state={form.state}
            firstInputRef={form.firstInputRef}
            descriptionRef={form.descriptionRef}
            autocompletedDescriptionRef={form.autocompletedDescriptionRef}
            currency={props.currency}
            categories={props.categories}
            accounts={props.accounts}
            errors={form.state.errors}
            onSetField={(field: any, val: any) => form.dispatch({ type: 'SET_FIELD', field, value: val })}
            onSetSplitAccountId={(bucket, accountId) => form.dispatch({ type: 'SET_SPLIT_ACCOUNT', bucket, accountId })}
            onSwapTransfer={() => form.dispatch({ type: 'SWAP_TRANSFER' })}
            onSelectSuggestion={form.handleSelectSuggestion}
            onSuggestNotes={options => form.suggestions.requestNoteSuggestions(form.state.description.trim(), options)}
            onSuggestCategory={async () => {
              await form.suggestions.requestCategorySuggestions(
                form.descriptionRef.current,
                form.autocompletedDescriptionRef.current,
              )
            }}
            filteredSuggestions={form.filteredSuggestions}
            quickSuggestionEntries={form.quickSuggestionEntries}
            suggestions={form.suggestions}
            topUpOffer={form.topUpOffer}
            incomeSplitPlan={form.incomeSplitPlan}
            stabilityTopUpError={form.stabilityTopUpError}
            bucketOutflowWarning={form.bucketOutflowWarning}
            hideSensitive={props.hideSensitive}
            selectedMonth={props.selectedMonth}
            selectedYear={props.selectedYear}
            cycleDay={props.cycleDay}
            amountAccessory={(
              <>
                {!form.state.captureId && !(form.state.mode === 'edit' && form.state.transactionType === 'transfer') && <ReceiptScanPicker
              isScanning={form.scanner.isScanning}
              showScanPicker={form.scanner.showScanPicker}
              setShowScanPicker={form.scanner.setShowScanPicker}
              scanFileInputRef={form.scanner.scanFileInputRef}
              scanGalleryInputRef={form.scanner.scanGalleryInputRef}
              handleScanReceipt={form.scanner.handleScanReceipt}
              setScanError={form.scanner.setScanError}
              handleSplitScan={splitScan.handleScan}
              isSplitScanning={splitScan.isScanning}
              showSplitPicker={splitScan.showPicker}
              setShowSplitPicker={splitScan.setShowPicker}
              splitCameraInputRef={splitScan.cameraInputRef}
              splitGalleryInputRef={splitScan.galleryInputRef}
            />}
                <ReceiptScanStatus
              showScanBanner={form.scanner.showScanBanner}
              setShowScanBanner={form.scanner.setShowScanBanner}
              scanError={form.scanner.scanError}
              setScanError={form.scanner.setScanError}
            />
              </>
            )}
          />

          {form.state.transactionType === 'outflow' && !form.state.captureId && (
            <div className="sm:col-span-2">
              <TransactionDocumentsField
                key={form.documentFieldRevision}
                ref={form.documentsFieldRef}
                existingDocuments={form.existingDocuments}
                initialChanges={form.initialDocumentChanges}
                defaultTaxYear={Number(form.state.date.slice(0, 4)) || financialCalendarDate().getFullYear()}
                transactionAmount={form.state.amount}
                currency={props.currency}
                disabled={app?.isOffline || !navigator.onLine}
              />
            </div>
          )}
        </div>

        {form.bucketImpact && (
          <BucketImpactLine impact={form.bucketImpact} currency={props.currency} masked={Boolean(props.hideSensitive)} />
        )}
        {!props.ledgerSummaries && props.ledgerSummariesLoading && !props.hideSensitive &&
          form.state.transactionType !== 'inflow' && Number(form.state.amount) > 0 && (
            <p role="status" className="text-caption text-muted-foreground">Loading current-cycle balances…</p>
          )}

        {/* Pinned to the sheet's visible bottom edge so Save stays reachable while attachments,
            Stability options or bucket warnings grow the form past the viewport. */}
        <ModalActions className={cn(
          // Sticky offsets count from inside the sheet's padding, so the negative bottom and margin
          // match that padding and the bar meets the sheet's edge with nothing scrolling beneath it.
          // The compact sheet pads 1.25rem plus the home-indicator inset (index.css .sheet-panel);
          // the bar takes that inset back as its own padding so its buttons stay clear of it.
          'sticky z-10 border-t border-border/60 bg-popover -mx-4 px-4 pt-4',
          'bottom-[calc(-1.25rem-env(safe-area-inset-bottom,0px))] mb-[calc(-1.25rem-env(safe-area-inset-bottom,0px))] pb-[calc(1rem+env(safe-area-inset-bottom,0px))]',
          'sm:-bottom-6 sm:-mb-6 sm:-mx-6 sm:px-6 sm:py-5',
          // Three stacked full-width buttons would pin a third of a phone screen; Cancel and
          // the secondary action share a row under the primary action instead.
          hasSecondaryActionRow ? 'max-sm:flex-row max-sm:flex-wrap' : 'max-sm:flex-col',
        )}>
          {form.state.errors.submit && (
            <p className="basis-full text-body text-destructive" role="alert">{form.state.errors.submit}</p>
          )}
          {/* The first submit button is the browser's default when Enter is pressed in a field. */}
          <Button
            type="submit"
            className={cn('sm:order-last', hasSecondaryActionRow && 'max-sm:basis-full')}
            disabled={saveDisabled || form.isDiscarding}
            title={isEdit && securityPending
              ? 'Finishing security check…'
              : (isEdit || isRestrictedDraft) && props.hideSensitive ? 'Reveal sensitive data before saving'
                : accountsLoading ? 'Loading accounts…' : undefined}
          >
            {form.isSubmitting
              ? 'Saving…'
              : form.state.mode === 'edit' ? 'Save Changes' : form.state.mode === 'draft' ? 'Save Draft' : 'Add Transaction'}
          </Button>
          {form.canDiscardCapture && (
            <Button
              variant="tertiary"
              type="button"
              onClick={form.handleDiscardCapture}
              disabled={form.isSubmitting || form.isDiscarding}
              className="max-sm:flex-1 sm:mr-auto"
            >
              {form.isDiscarding ? 'Discarding…' : 'Discard'}
            </Button>
          )}
          <Button
            variant="secondary"
            type="button"
            onClick={form.handleCloseForm}
            className={hasSecondaryActionRow ? 'max-sm:flex-1' : undefined}
          >
            Cancel
          </Button>
          {offersAddAnother && (
            <Button
              variant="secondary"
              type="submit"
              {...{ [ADD_ANOTHER_ATTRIBUTE]: 'true' }}
              disabled={saveDisabled}
              title={accountsLoading ? 'Loading accounts…' : 'Save this entry and start the next one'}
              className="max-sm:flex-1"
            >
              Save &amp; new
            </Button>
          )}
        </ModalActions>
      </form>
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
