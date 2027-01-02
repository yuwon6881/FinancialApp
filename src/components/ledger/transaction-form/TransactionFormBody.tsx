import type { LedgerAccount, TransactionCategory } from '../../../types'
import { useIsAppOffline } from '../../../contexts/AppContext'
import { financialCalendarDate } from '../../../lib/financialDate'
import { useSessionSafeDraftIds } from '../../../lib/sessionSafeDrafts'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { ModalActions } from '../../ui/ModalActions'
import { stickySheetFooterClass } from '../../ui/panelStyles'
import { BucketImpactCard } from './BucketImpactCard'
import { CapturedAlertNotice } from './CapturedAlertNotice'
import { ReceiptScanPicker } from './ReceiptScanPicker'
import { ReceiptScanStatus } from './ReceiptScanStatus'
import { TransactionDocumentsField } from './TransactionDocumentsField'
import { TransactionFormFields } from './TransactionFormFields'
import type { TransactionType } from './transactionFormReducer'
import { TransactionTypeFields } from './TransactionTypeFields'
import { UnfinishedEntryOffer } from './UnfinishedEntryOffer'
import type { useReceiptSplitScan } from './useReceiptSplitScan'
import type { useTransactionForm } from './useTransactionForm'
import { ADD_ANOTHER_ATTRIBUTE } from './useTransactionFormSubmit'

interface TransactionFormBodyProps {
  form: ReturnType<typeof useTransactionForm>
  splitScan: ReturnType<typeof useReceiptSplitScan>
  categories: TransactionCategory[]
  accounts?: LedgerAccount[]
  accountsLoading: boolean
  currency: string
  hideSensitive: boolean
  securityPending: boolean
  selectedMonth?: string
  selectedYear?: number
  cycleDay: number
  isLoadingBalances: boolean
}

/**
 * Everything inside the add/edit sheet. A component of its own so that none of it runs while the
 * sheet is closed: the sheet stays mounted on both Ledger pages to listen for scans and requests to
 * open, and used to build this whole form on every one of their renders and throw it away.
 */
export function TransactionFormBody({
  form,
  splitScan,
  categories,
  accounts,
  accountsLoading,
  currency,
  hideSensitive,
  securityPending,
  selectedMonth,
  selectedYear,
  cycleDay,
  isLoadingBalances,
}: TransactionFormBodyProps) {
  // `form` is a new object on every keystroke, so a memo cache here would only ever be refilled.
  'use no memo'
  const { state, firstInputRef, descriptionRef, autocompletedDescriptionRef, documentsFieldRef } = form
  const isOffline = useIsAppOffline()
  const sessionSafeDraftIds = useSessionSafeDraftIds()
  const isEdit = state.mode === 'edit'
  const isRestrictedDraft = state.mode === 'draft' && (!state.editingId || !sessionSafeDraftIds.has(state.editingId))
  const saveDisabled = (isEdit && (hideSensitive || securityPending))
    || (isRestrictedDraft && hideSensitive)
    || accountsLoading
    || form.isSubmitting
  // Only a typed new entry can chain into the next one; edits, drafts and detected purchases each
  // belong to one row.
  const offersAddAnother = state.mode === 'create' && !state.captureId
  const hasSecondaryActionRow = offersAddAnother || form.canDiscardCapture

  return (
    <form noValidate onSubmit={form.handleSubmit} className="space-y-5">
      {state.captureId && !hideSensitive && (
        <CapturedAlertNotice source={state.captureSource} notices={state.captureNotices} excerpt={state.captureExcerpt} />
      )}
      {isEdit && securityPending && (
        <p className="rounded-control inset-group px-3.5 py-2.5 text-body text-muted-foreground" role="status">
          Finishing security check… You can fill this form in, but saving is temporarily disabled.
        </p>
      )}
      {accountsLoading && !hideSensitive && (
        <p className="rounded-control inset-group px-3.5 py-2.5 text-body text-muted-foreground" role="status">
          Loading accounts… This form will be ready to save when account data arrives.
        </p>
      )}
      {form.unfinishedEntry && (
        <UnfinishedEntryOffer entry={form.unfinishedEntry} currency={currency} onResume={form.resumeUnfinishedEntry} />
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <TransactionTypeFields
          txType={state.ledgerCategory === 'AccountMove' ? 'transfer' : state.transactionType}
          onChangeTxType={(type: TransactionType) => form.changeTransactionType(type)}
          disabled={state.mode === 'edit'}
        />

        <TransactionFormFields
          state={state}
          firstInputRef={firstInputRef}
          descriptionRef={descriptionRef}
          autocompletedDescriptionRef={autocompletedDescriptionRef}
          currency={currency}
          categories={categories}
          accounts={accounts}
          errors={state.errors}
          onSetField={(field: any, val: any) => form.dispatch({ type: 'SET_FIELD', field, value: val })}
          onSetSplitAccountId={(bucket, accountId) => form.dispatch({ type: 'SET_SPLIT_ACCOUNT', bucket, accountId })}
          onSwapTransfer={() => form.dispatch({ type: 'SWAP_TRANSFER' })}
          onSelectSuggestion={form.handleSelectSuggestion}
          onSuggestNotes={options => form.suggestions.requestNoteSuggestions(state.description.trim(), options)}
          onSuggestCategory={async () => {
            await form.suggestions.requestCategorySuggestions(
              descriptionRef.current,
              autocompletedDescriptionRef.current,
            )
          }}
          filteredSuggestions={form.filteredSuggestions}
          quickSuggestionEntries={form.quickSuggestionEntries}
          suggestions={form.suggestions}
          topUpOffer={form.topUpOffer}
          incomeSplitPlan={form.incomeSplitPlan}
          stabilityTopUpError={form.stabilityTopUpError}
          hideSensitive={hideSensitive}
          selectedMonth={selectedMonth}
          selectedYear={selectedYear}
          cycleDay={cycleDay}
          amountAccessory={(
            <>
              {!state.captureId && !(isEdit && state.transactionType === 'transfer') && (
                <ReceiptScanPicker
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
                />
              )}
              <ReceiptScanStatus
                showScanBanner={form.scanner.showScanBanner}
                setShowScanBanner={form.scanner.setShowScanBanner}
                scanError={form.scanner.scanError}
                setScanError={form.scanner.setScanError}
                notes={form.receiptScanNotes}
              />
            </>
          )}
        />

        {state.transactionType === 'outflow' && !state.captureId && (
          <div className="sm:col-span-2">
            <TransactionDocumentsField
              key={form.documentFieldRevision}
              ref={documentsFieldRef}
              existingDocuments={form.existingDocuments}
              initialChanges={form.initialDocumentChanges}
              defaultTaxYear={Number(state.date.slice(0, 4)) || financialCalendarDate().getFullYear()}
              transactionAmount={state.amount}
              currency={currency}
              disabled={isOffline || !navigator.onLine}
            />
          </div>
        )}
      </div>

      {form.bucketImpact && (
        <BucketImpactCard impact={form.bucketImpact} warning={form.bucketOutflowWarning} currency={currency} masked={Boolean(hideSensitive)} commitmentTransfer={form.commitmentTransfer} />
      )}
      {isLoadingBalances && !hideSensitive &&
        state.transactionType !== 'inflow' && Number(state.amount) > 0 && (
          <p role="status" className="text-caption text-muted-foreground">Loading current-cycle balances…</p>
        )}

      {/* Pinned to the sheet's visible bottom edge so Save stays reachable while attachments,
          Stability options or bucket warnings grow the form past the viewport. */}
      <ModalActions className={cn(
        stickySheetFooterClass,
        // Three stacked full-width buttons would pin a third of a phone screen; Cancel and
        // the secondary action share a row under the primary action instead.
        hasSecondaryActionRow ? 'max-sm:flex-row max-sm:flex-wrap' : 'max-sm:flex-col',
      )}>
        {state.errors.submit && (
          <p className="basis-full text-body text-destructive" role="alert">{state.errors.submit}</p>
        )}
        {/* The first submit button is the browser's default when Enter is pressed in a field. */}
        <Button
          type="submit"
          className={cn('sm:order-last', hasSecondaryActionRow && 'max-sm:basis-full')}
          disabled={saveDisabled || form.isDiscarding}
          title={isEdit && securityPending
            ? 'Finishing security check…'
            : (isEdit || isRestrictedDraft) && hideSensitive ? 'Reveal sensitive data before saving'
              : accountsLoading ? 'Loading accounts…' : undefined}
        >
          {form.isSubmitting
            ? 'Saving…'
            : state.mode === 'edit' ? 'Save Changes' : state.mode === 'draft' ? 'Save Draft' : 'Add Transaction'}
        </Button>
        {form.canDiscardCapture && (
          <Button
            variant="secondary"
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
  )
}
