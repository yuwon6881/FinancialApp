import { useReducer, useMemo, useCallback, useEffect, useRef, useState } from 'react'
import { transactionFormReducer, getInitialState, type SelectableLedgerCategory, type TransferBucket } from './transactionFormReducer'
import { getTodayDateString } from './transactionFormMapping'
import { useTransactionSuggestions } from './useTransactionSuggestions'
import { useReceiptScanDraft } from './useReceiptScanDraft'
import { useFormDraft } from '../../../lib/useFormDraft'
import { useAutoOpenModal } from '../../../lib/useAutoOpenModal'
import type {
  AutocompleteSuggestion,
  Transaction,
  TransactionDocumentChanges,
  VaultDocument,
} from '../../../types'
import { useStabilityTopUpOffer } from './useStabilityTopUpOffer'
import { useDatedIncomeSplit } from './useDatedIncomeSplit'
import { planAtPostingTime } from '../../../lib/incomePlanHistory'
import type { TransactionDocumentsFieldRef } from './TransactionDocumentsField'
import type { ReceiptScanResult } from '../../../lib/api'
import type { UseTransactionFormOptions } from './useTransactionFormOptions'
import { isSelectableTransactionCategory } from '../../../lib/categoryFlow'
import { canOpenBlankMutationForm } from '../../../lib/quickAddAvailability'
import { useSessionSafeDraftIds } from '../../../lib/sessionSafeDrafts'
import { useTransactionFormAccountEffects } from './useTransactionFormAccountEffects'
import { useTransactionOutflowWarning } from './useTransactionOutflowWarning'
import { useTransactionFormLifecycle } from './useTransactionFormLifecycle'
import { useTransactionFormSubmit } from './useTransactionFormSubmit'
import { useCapturedPurchaseForm } from './useCapturedPurchaseForm'
import { usePurchaseCaptureActions } from '../../../contexts/PurchaseCaptureContext'
import { rememberedAccountForDescription } from '../../../lib/transactionAccountMemory'
import { reviewReceiptScan } from '../../../lib/receiptScanReview'
import { outflowUsesCommitments } from '../../../lib/transactionBucketWarnings'

export type { UseTransactionFormOptions } from './useTransactionFormOptions'

export function useTransactionForm(options: UseTransactionFormOptions) {
  const {
    categories,
    accounts: accountsInput,
    accountsLoading = accountsInput === undefined,
    essentialsAlloc,
    growthAlloc,
    stabilityAlloc,
    rewardsAlloc,
    cycleDay,
    selectedMonth,
    selectedYear,
    stabilityBalance,
    stabilityTarget,
    stabilityOverflowRedirect,
    stabilityTopUpContext,
    onAddTransaction,
    onUpdateTransaction,
    onUpdateDraftTransaction,
    onLoadDraftDocumentChanges,
    onLoadStagedDocumentChanges,
    onStartEditPending,
    onAddFormOpenChange,
    autoOpenAddForm,
    autoOpenTxType,
    autoOpenPrefill,
    onResetAutoOpen,
    receiptScanDraft,
    onReceiptScanStarted,
    onReceiptScanCleared,
    activeScanJobIds,
    failedScanJob,
    aiEditDraft,
    onAiEditDraftConsumed,
    onFetchTransactionById,
    onShowAlert,
    onOutsideCycleSave,
    autocompleteSuggestions = [],
    transactions,
    hideSensitive,
    sensitivePreferenceStatus,
    currency,
  } = options
  const accounts = accountsInput ?? []
  /** What the last applied receipt scan asks the person to check; shown in its banner. */
  const [receiptScanNotes, setReceiptScanNotes] = useState<string[]>([])

  const deriveIncomeSplitAccountIds = useCallback((transaction: Transaction) => {
    if (transaction.ledgerCategory !== 'Income') return transaction.splitAccountIds
    const derived: Partial<Record<TransferBucket, string>> = {}
    for (const bucket of ['Essentials', 'Growth', 'Stability', 'Rewards'] as const) {
      const splitId = `${transaction.id}-split-${bucket}`
      const split = transactions.find(candidate => candidate.id === splitId) ??
        stabilityTopUpContext?.transactions?.find(candidate => candidate.id === splitId)
      if (split?.accountId) derived[bucket] = split.accountId
    }
    return derived
  }, [transactions, stabilityTopUpContext?.transactions])

  const defaultCategory = categories.find(category => isSelectableTransactionCategory(category))?.name ?? ''
  const todayDate = getTodayDateString()

  const [state, dispatch] = useReducer(transactionFormReducer, getInitialState(todayDate, ''))

  const capture = usePurchaseCaptureActions()
  const firstInputRef = useRef<HTMLInputElement>(null)
  const focusTimerRef = useRef<number | null>(null)
  useEffect(() => () => {
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current)
      focusTimerRef.current = null
    }
  }, [state.showAddForm])
  const descriptionRef = useRef('')
  const autocompletedDescriptionRef = useRef<string | null>(null)
  const generatedTransferDescription = useRef('')
  const documentsFieldRef = useRef<TransactionDocumentsFieldRef>(null)
  const [existingDocuments, setExistingDocuments] = useState<VaultDocument[]>([])
  const [initialDocumentChanges, setInitialDocumentChanges] = useState<TransactionDocumentChanges>({ pending: [], unlinkIds: [] })
  const [documentFieldRevision, setDocumentFieldRevision] = useState(0)
  const [isDiscarding, setIsDiscarding] = useState(false)

  useEffect(() => {
    descriptionRef.current = state.description
  }, [state.description])

  useEffect(() => {
    const flow = state.transactionType
    if (flow !== 'inflow' && flow !== 'outflow') return
    const currentCategory = categories.find(c => c.name.toLowerCase() === state.category.toLowerCase())
    if (!currentCategory) return
    if (currentCategory.type && currentCategory.type !== 'both' && currentCategory.type !== flow) {
      const replacement = categories.find(candidate => isSelectableTransactionCategory(candidate, flow))
      if (replacement) {
        dispatch({ type: 'SET_FIELD', field: 'category', value: replacement.name })
      }
    }
  }, [categories, state.transactionType, state.category])

  const openTransactionForm = useCallback(() => {
    dispatch({ type: 'SET_FIELD', field: 'showAddForm', value: true })
  }, [])

  const {
    resolveAcceptedTopUp,
    topUpOffer,
    isRecoveryCycleDate,
    incomeStabilityBalance,
    savedTopUpMovedAcrossCycles,
  } = useStabilityTopUpOffer({
    state,
    transactions,
    cycleDay,
    stabilityTopUpContext,
  })

  useEffect(() => {
    if (state.mode !== 'create' || !state.stabilityTopUpAccepted || (topUpOffer && !hideSensitive)) return
    dispatch({ type: 'SET_FIELD', field: 'stabilityTopUpAccepted', value: false })
    dispatch({ type: 'SET_FIELD', field: 'stabilityTopUpAmount', value: '' })
  }, [hideSensitive, state.mode, state.stabilityTopUpAccepted, topUpOffer])

  const { clearDraft: clearFormDraft } = useFormDraft(
    'ledger-tx-form',
    state.showAddForm && !state.captureId,
    {
      editorMode: state.mode,
      editingTxId: state.editingId,
      description: state.description,
      amount: state.amount,
      txType: state.transactionType,
      category: state.category,
      ledgerCategory: state.ledgerCategory,
      transferSource: state.transferSource,
      transferTarget: state.transferTarget,
      date: state.date,
      accountId: state.accountId,
      counterAccountId: state.counterAccountId,
      splitAccountIds: state.splitAccountIds,
      stabilityTopUpAccepted: state.stabilityTopUpAccepted,
      stabilityTopUpAmount: state.stabilityTopUpAmount,
      stabilityReloadIntent: state.stabilityReloadIntent,
      stabilityRepaymentCycles: state.stabilityRepaymentCycles,
      postsNextStatement: state.postsNextStatement,
    },
    (saved) => {
      dispatch({
        type: 'OPEN_DRAFT',
        payload: {
          id: saved.editingTxId || '',
          description: saved.description,
          amount: saved.amount,
          txType: saved.txType,
          category: saved.category,
          ledgerCategory: saved.ledgerCategory,
          transferSource: saved.transferSource,
          transferTarget: saved.transferTarget,
          date: saved.date,
          accountId: saved.accountId,
          counterAccountId: saved.counterAccountId,
          splitAccountIds: saved.splitAccountIds,
          stabilityReloadIntent: saved.stabilityReloadIntent,
          stabilityRepaymentCycles: saved.stabilityRepaymentCycles,
          postsNextStatement: saved.postsNextStatement,
        }
      })
      descriptionRef.current = saved.description
      autocompletedDescriptionRef.current = null
    },
    // The sheet is route-mounted: the Ledger tab remounts it on every navigation into the page,
    // so restoring on mount reopened a stale sheet ("Edit Draft") each time the user came back.
    // The draft is still written while the sheet is open, and only an explicit action opens it.
    { restoreOnMount: false },
  )

  useEffect(() => {
    onAddFormOpenChange?.(state.showAddForm)
  }, [onAddFormOpenChange, state.showAddForm])

  const applyReceiptScanResult = useCallback((result: ReceiptScanResult) => {
    const ledgerCategory = result.ledgerCategory && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(result.ledgerCategory)
      ? result.ledgerCategory as SelectableLedgerCategory
      : undefined
    const selectableCategories = categories.filter(category => isSelectableTransactionCategory(category, 'outflow'))
    const category = selectableCategories.find(candidate =>
      candidate.name.trim().toLowerCase() === result.category?.trim().toLowerCase())?.name
      // A receipt that names no known category leaves the field for the user rather than guessing.
      ?? ''
    // A foreign total, or one the reader could not see, leaves the amount for the person to fill.
    const review = reviewReceiptScan(result, currency)
    setReceiptScanNotes(review.notes)
    dispatch({
      type: 'APPLY_RECEIPT',
      payload: { ...result, amount: review.amount, category, ledgerCategory, txType: 'outflow' },
      todayDate,
    })
    window.clearTimeout(focusTimerRef.current ?? undefined)
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null
      firstInputRef.current?.focus()
      firstInputRef.current?.select()
    }, 450)
  }, [categories, currency, todayDate])

  const scanner = useReceiptScanDraft({
    autoOpenAddForm,
    hasExplicitOpenTarget: Boolean(autoOpenTxType || autoOpenPrefill),
    isBlockedByActiveForm: Boolean(state.showAddForm && (state.captureId || state.mode === 'edit')),
    canOpenForm: canOpenBlankMutationForm(Boolean(hideSensitive), sensitivePreferenceStatus),
    receiptScanDraft,
    activeScanJobIds,
    failedScanJob,
    onReceiptScanStarted,
    onReceiptScanCleared,
    applyReceiptScanResult,
    openTransactionForm,
    onStartEditPending,
  })

  // Suggestions setup
  const activeSuggestionEntries = useMemo(() => {
    if (state.transactionType === 'transfer') return []
    return autocompleteSuggestions.filter(s =>
      s.txType === state.transactionType
    )
  }, [autocompleteSuggestions, state.transactionType])

  const suggestions = useTransactionSuggestions({
    categories,
    editingTxId: state.editingId,
    showAddForm: state.showAddForm,
    txType: state.transactionType,
    activeSuggestionEntries,
    category: state.category,
    ledgerCategory: state.ledgerCategory,
  })

  useCapturedPurchaseForm(state, Boolean(hideSensitive))

  const filteredSuggestions = useMemo(() => {
    if (!state.description.trim() || state.description.trim().length < 1) return []
    const query = state.description.toLowerCase().trim()
    return activeSuggestionEntries
      .filter(s => s.description.toLowerCase().includes(query))
      .slice(0, 8)
  }, [state.description, activeSuggestionEntries])

  const quickSuggestionEntries = useMemo(() => {
    return activeSuggestionEntries.slice(0, 12)
  }, [activeSuggestionEntries])

  const handleSelectSuggestion = useCallback((suggestion: AutocompleteSuggestion) => {
    descriptionRef.current = suggestion.description
    autocompletedDescriptionRef.current = suggestion.description.trim()
    dispatch({ type: 'SET_FIELD', field: 'description', value: suggestion.description })
    suggestions.clearSuggestions()

    if (state.transactionType !== 'transfer') {
      if (['Income', 'Essentials', 'Growth', 'Stability', 'Rewards'].includes(suggestion.ledgerCategory)) {
        dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: suggestion.ledgerCategory })
      }
      if (suggestion.category) {
        dispatch({ type: 'SET_FIELD', field: 'category', value: suggestion.category })
      }
      // A captured purchase names its own account; only a typed entry borrows the last one used.
      if (state.mode === 'create' && !state.captureId && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(suggestion.ledgerCategory)) {
        const bucket = suggestion.ledgerCategory
        const current = state.accountId ? accounts.find(account => account.id === state.accountId) : undefined
        const keepsCurrent = current?.bucket === bucket && !current.isArchived
        const remembered = keepsCurrent ? null : rememberedAccountForDescription(transactions, accounts, suggestion)
        if (remembered) dispatch({ type: 'SET_FIELD', field: 'accountId', value: remembered })
      }
    }
  }, [accounts, state.accountId, state.captureId, state.mode, state.transactionType, suggestions, transactions])

  // The type-change effect below reads the bucket through a ref rather than depending on it, so it
  // runs once per type change and never reacts to the user's own later picks.
  const defaultsStateRef = useRef(state)
  // Declared before the type-change effect so the ref is already current when that effect runs.
  useEffect(() => {
    defaultsStateRef.current = state
  }, [state])

  // Type-change side effects. A new entry is never given a bucket or category: income used to be
  // seeded as "Income" + "Salary" and an expense as "Essentials", which were easy to save unread.
  // What remains only clears a bucket the new type cannot hold, so the user picks again. Each
  // dispatch is guarded against a no-op so it cannot loop.
  useEffect(() => {
    const ledgerCategory = defaultsStateRef.current.ledgerCategory
    if (state.transactionType === 'outflow' && ledgerCategory === 'Income') {
      dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: '' })
    }
  }, [state.transactionType, state.editingId])

  useEffect(() => {
    if (state.transactionType !== 'transfer' || state.editingId || state.captureId) return
    const { transferSource, transferTarget } = state
    const currentDescription = defaultsStateRef.current.description || descriptionRef.current
    if (currentDescription && currentDescription !== generatedTransferDescription.current) return
    let description = ''
    if (transferSource && transferTarget) {
      description = transferSource === transferTarget
        ? `Transfer within ${transferSource}`
        : `Transfer from ${transferSource} to ${transferTarget}`
    }
    generatedTransferDescription.current = description
    dispatch({ type: 'SET_FIELD', field: 'description', value: description })
  }, [state.transactionType, state.transferSource, state.transferTarget, state.editingId, state.captureId, state.sessionNonce])

  useTransactionFormAccountEffects(state, accounts, dispatch)

  const lifecycle = useTransactionFormLifecycle({
    state,
    dispatch,
    accounts,
    transactions,
    defaultCategory,
    todayDate,
    hideSensitive,
    autoOpenTxType,
    autoOpenPrefill,
    aiEditDraft,
    onAiEditDraftConsumed,
    onFetchTransactionById,
    onStartEditPending,
    onLoadDraftDocumentChanges,
    onLoadStagedDocumentChanges,
    onShowAlert,
    descriptionRef,
    autocompletedDescriptionRef,
    generatedTransferDescriptionRef: generatedTransferDescription,
    documentsFieldRef,
    suggestions,
    scanner,
    clearFormDraft,
    openTransactionForm,
    setExistingDocuments,
    setInitialDocumentChanges,
    setDocumentFieldRevision,
    deriveIncomeSplitAccountIds,
  })

  // The scan-completion toast's review action raises autoOpenAddForm, which is also what
  // lets a scan started on another tab (or before the app was closed) populate the form.
  // openFresh is deferred by a frame, so without this guard the blank create would land on
  // top of the receipt the very same flag just applied and the review would open empty.
  useAutoOpenModal(
    autoOpenAddForm,
    () => {
      if (receiptScanDraft && !autoOpenTxType && !autoOpenPrefill) return
      lifecycle.openFresh(autoOpenTxType || undefined)
    },
    onResetAutoOpen,
  )

  const changeTransactionType = (type: 'inflow' | 'outflow' | 'transfer') => {
    if (state.mode === 'edit' || type === state.transactionType) return
    suggestions.clearSuggestions()
    // Documents only belong on outflows; clear attached files when leaving outflow.
    if ((state.mode === 'create' || state.mode === 'draft') && state.transactionType === 'outflow' && type !== 'outflow') {
      documentsFieldRef.current?.reset()
      setInitialDocumentChanges({ pending: [], unlinkIds: [] })
      setDocumentFieldRevision(revision => revision + 1)
    }
    const clearGeneratedDescription = state.transactionType === 'transfer'
      && Boolean(generatedTransferDescription.current)
      && state.description === generatedTransferDescription.current
    if (clearGeneratedDescription) {
      generatedTransferDescription.current = ''
      descriptionRef.current = ''
      autocompletedDescriptionRef.current = null
    }
    dispatch({ type: 'CHANGE_TYPE', transactionType: type, clearGeneratedDescription })
  }

  const sessionSafeDraftIds = useSessionSafeDraftIds()
  const isRestrictedOpenMode = state.mode === 'edit'
    || (state.mode === 'draft' && (!state.editingId || !sessionSafeDraftIds.has(state.editingId)))
  useEffect(() => {
    if (!hideSensitive || !state.showAddForm || !isRestrictedOpenMode) return
    void lifecycle.handleCloseForm()
  }, [hideSensitive, isRestrictedOpenMode, lifecycle.handleCloseForm, state.showAddForm])

  // Logging a stack of receipts: the sheet stays open on a blank entry, keeping only the type and
  // date. Bucket, category and account stay unpicked, as on any new entry.
  const reopenForAnother = (date: string, transactionType: 'inflow' | 'outflow' | 'transfer') => {
    if (!defaultsStateRef.current.showAddForm) return
    suggestions.clearSuggestions()
    setExistingDocuments([])
    setInitialDocumentChanges({ pending: [], unlinkIds: [] })
    setDocumentFieldRevision(revision => revision + 1)
    dispatch({ type: 'OPEN_CREATE', payload: { defaultCategory: '', todayDate } })
    if (transactionType !== 'outflow') dispatch({ type: 'SET_FIELD', field: 'transactionType', value: transactionType })
    if (date) dispatch({ type: 'SET_FIELD', field: 'date', value: date })
    descriptionRef.current = ''
    autocompletedDescriptionRef.current = null
    generatedTransferDescription.current = ''
    window.clearTimeout(focusTimerRef.current ?? undefined)
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null
      firstInputRef.current?.focus()
    }, 0)
  }

  const recoveryContext = isRecoveryCycleDate ? stabilityTopUpContext : undefined
  const datedSplit = useDatedIncomeSplit(state, cycleDay, hideSensitive, transactions)
  const postedPlan = planAtPostingTime(datedSplit.plan ?? {
    essentialsAlloc: recoveryContext?.essentialsAlloc ?? essentialsAlloc,
    growthAlloc: recoveryContext?.growthAlloc ?? growthAlloc,
    stabilityAlloc: recoveryContext?.stabilityAlloc ?? stabilityAlloc,
    rewardsAlloc: recoveryContext?.rewardsAlloc ?? rewardsAlloc,
    stabilityBalance: incomeStabilityBalance ?? (datedSplit.required ? 0 : stabilityBalance),
    stabilityTarget: datedSplit.required ? 0 : recoveryContext?.recovery.target ?? stabilityTarget,
    stabilityOverflowRedirect: recoveryContext?.stabilityOverflowRedirect ?? stabilityOverflowRedirect,
  }, stabilityTopUpContext?.planHistory, state.originalTransaction?.postedAt)
  // Without that cycle's balance no target can be applied; the server caps the split on save.
  const incomeSplitPlan = datedSplit.required && !datedSplit.plan ? { ...postedPlan, stabilityTarget: 0 } : postedPlan

  const { bucketOutflowWarning, bucketImpact } = useTransactionOutflowWarning(state, transactions, options)
  // A transfer between buckets is a choice, not a record of money already spent, so one that takes
  // money set aside for commitments waits for a tick. The tick holds only for the transfer it was
  // given for: changing the source or the amount asks again.
  const transferUsesCommitments = state.transactionType === 'transfer'
    && bucketOutflowWarning !== null && outflowUsesCommitments(bucketOutflowWarning)
  const commitmentTransferKey = transferUsesCommitments
    ? `${state.transferSource}:${state.amount}:${bucketOutflowWarning?.shortfall}`
    : null
  const [confirmedCommitmentTransfer, setConfirmedCommitmentTransfer] = useState<string | null>(null)
  const commitmentTransfer = {
    required: transferUsesCommitments,
    confirmed: commitmentTransferKey !== null && confirmedCommitmentTransfer === commitmentTransferKey,
    setConfirmed: (confirmed: boolean) => setConfirmedCommitmentTransfer(confirmed ? commitmentTransferKey : null),
  }

  const { handleSubmit, isSubmitting } = useTransactionFormSubmit({
    state,
    dispatch,
    accountsLoading,
    accounts,
    hideSensitive,
    sensitivePreferenceStatus,
    resolveAcceptedTopUp,
    savedTopUpMovedAcrossCycles,
    topUpOffer,
    documentsFieldRef,
    incomeSplitPlan,
    onUpdateTransaction,
    onUpdateDraftTransaction,
    onAddTransaction,
    selectedMonth,
    selectedYear,
    cycleDay,
    onOutsideCycleSave,
    todayDate,
    clearFormDraft,
    scanner,
    reopenForAnother,
    commitmentTransferUnconfirmed: commitmentTransfer.required && !commitmentTransfer.confirmed,
  })

  const canDiscardCapture = state.mode === 'create' && Boolean(state.captureId && capture?.discard)

  const handleDiscardCapture = useCallback(async () => {
    if (!state.captureId || !capture?.discard || isSubmitting || isDiscarding) return
    setIsDiscarding(true)
    try {
      const discarded = await capture.discard(state.captureId)
      if (!discarded) {
        dispatch({ type: 'SET_ERRORS', errors: { submit: 'This detected transaction could not be discarded. Try again.' } })
        return
      }
      documentsFieldRef.current?.reset()
      setExistingDocuments([])
      setInitialDocumentChanges({ pending: [], unlinkIds: [] })
      dispatch({ type: 'CLOSE' })
      clearFormDraft()
      suggestions.clearSuggestions()
      generatedTransferDescription.current = ''
    } finally {
      setIsDiscarding(false)
    }
  }, [capture, clearFormDraft, isDiscarding, isSubmitting, suggestions, state.captureId])

  return {
    state,
    dispatch,
    firstInputRef,
    descriptionRef,
    autocompletedDescriptionRef,
    openFresh: lifecycle.openFresh,
    openWithDraft: lifecycle.openWithDraft,
    applyPrefill: lifecycle.applyPrefill,
    handleCloseForm: lifecycle.handleCloseForm,
    handleDiscardCapture,
    canDiscardCapture,
    isDiscarding,
    handleStartEdit: lifecycle.handleStartEdit,
    handleStartDraft: lifecycle.handleStartDraft,
    handleSubmit,
    isSubmitting,
    changeTransactionType,
    scanner,
    receiptScanNotes,
    suggestions,
    filteredSuggestions,
    quickSuggestionEntries,
    handleSelectSuggestion,
    documentsFieldRef,
    initialDocumentChanges,
    documentFieldRevision,
    existingDocuments,
    topUpOffer,
    incomeSplitPlan: datedSplit.required && !datedSplit.plan ? undefined : incomeSplitPlan,
    bucketOutflowWarning,
    bucketImpact,
    commitmentTransfer,
    stabilityTopUpError: savedTopUpMovedAcrossCycles
      ? 'Remove this Stability fund put-back before moving the salary to another cycle.'
      : undefined,
  }
}
