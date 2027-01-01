import { useCallback, useEffect, useLayoutEffect, useRef, type Dispatch, type SetStateAction, type MutableRefObject, type RefObject } from 'react'
import type { DraftTransaction, LedgerAccount, Transaction, TransactionDocumentChanges, VaultDocument } from '../../../types'
import type { TransactionFormAction, TransactionFormState, TransferBucket, SelectableLedgerCategory } from './transactionFormReducer'
import type { TransactionPrefillDraft } from '../TransactionFormSheet'
import type { TransactionDocumentsFieldRef } from './TransactionDocumentsField'
import { usePurchaseCaptureActions } from '../../../contexts/PurchaseCaptureContext'
import { capturedPurchaseEdits } from './useCapturedPurchaseForm'
import { isSessionSafeDraft } from '../../../lib/sessionSafeDrafts'

export interface UseTransactionFormLifecycleOptions {
  state: TransactionFormState
  dispatch: Dispatch<TransactionFormAction>
  accounts: LedgerAccount[]
  transactions: Transaction[]
  /** The person's own name for a category a receipt or split names, when money going out can use it. */
  matchSpendingCategory: (name: string | null | undefined) => string | undefined
  /**
   * Invalidation token for the attached-document lookup.
   *
   * Detach unlinks by document id, so a response that arrives after the sheet has moved on is not
   * merely stale: listing transaction A's documents under transaction B lets Save detach a file
   * from A while the user is looking at B. Every entry point that repoints the sheet bumps this,
   * and only the newest lookup may write.
   */
  documentLookupRef: MutableRefObject<number>
  todayDate: string
  hideSensitive?: boolean
  autoOpenTxType?: 'inflow' | 'outflow' | 'transfer' | null
  autoOpenPrefill?: any
  aiEditDraft?: { id: string | number; changes: any; nonce?: number } | null
  onAiEditDraftConsumed?: () => void
  onFetchTransactionById?: (id: string) => Promise<Transaction | undefined>
  onStartEditPending?: (id: string | null) => void
  onLoadDraftDocumentChanges?: (id: string) => Promise<TransactionDocumentChanges>
  /** Documents this device is still holding for a transaction that is already in the ledger. */
  onLoadStagedDocumentChanges?: (id: string) => Promise<TransactionDocumentChanges>
  onShowAlert?: (message: string, title?: string) => void
  descriptionRef: MutableRefObject<string>
  autocompletedDescriptionRef: MutableRefObject<string | null>
  generatedTransferDescriptionRef?: MutableRefObject<string>
  documentsFieldRef: RefObject<TransactionDocumentsFieldRef | null>
  suggestions: { clearSuggestions: () => void }
  scanner: { clearScan: () => void }
  clearFormDraft: () => void
  openTransactionForm: () => void
  setExistingDocuments: Dispatch<SetStateAction<VaultDocument[]>>
  setInitialDocumentChanges: Dispatch<SetStateAction<TransactionDocumentChanges>>
  setDocumentFieldRevision: Dispatch<SetStateAction<number>>
  deriveIncomeSplitAccountIds: (t: Transaction) => Partial<Record<TransferBucket, string>> | null | undefined
}

export function useTransactionFormLifecycle(options: UseTransactionFormLifecycleOptions) {
  const capture = usePurchaseCaptureActions()
  const {
    state,
    dispatch,
    accounts,
    transactions,
    matchSpendingCategory,
    documentLookupRef,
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
    generatedTransferDescriptionRef,
    documentsFieldRef,
    suggestions,
    scanner,
    clearFormDraft,
    openTransactionForm,
    setExistingDocuments,
    setInitialDocumentChanges,
    setDocumentFieldRevision,
    deriveIncomeSplitAccountIds,
  } = options
  const hideSensitiveRef = useRef(hideSensitive)
  useLayoutEffect(() => { hideSensitiveRef.current = hideSensitive }, [hideSensitive])

  const handleStartEdit = useCallback((t: Transaction) => {
    if (hideSensitive) return
    setInitialDocumentChanges({ pending: [], unlinkIds: [] })
    setDocumentFieldRevision(revision => revision + 1)
    const isTransfer = t.ledgerCategory.startsWith('Transfer:')
    const isAccountMove = t.ledgerCategory.toLowerCase() === 'accountmove'
    const moveBucket = isAccountMove
      ? (accounts.find(a => a.id === t.accountId)?.bucket ?? accounts.find(a => a.id === t.counterAccountId)?.bucket ?? 'Essentials')
      : undefined
    dispatch({
      type: 'OPEN_EDIT',
      payload: {
        id: t.id,
        originalTransaction: t,
        description: t.description,
        amount: Math.abs(t.amount).toFixed(2),
        date: t.date,
        category: t.category,
        ledgerCategory: isTransfer || isAccountMove ? '' : t.ledgerCategory,
        txType: isTransfer || isAccountMove ? 'transfer' : (t.amount < 0 ? 'outflow' : 'inflow'),
        transferSource: isTransfer
          ? (t.ledgerCategory.substring(9).split('->')[0].trim() as TransferBucket)
          : (isAccountMove ? (moveBucket as TransferBucket) : undefined),
        transferTarget: isTransfer
          ? (t.ledgerCategory.substring(9).split('->')[1].trim() as TransferBucket)
          : (isAccountMove ? (moveBucket as TransferBucket) : undefined),
        accountId: t.accountId,
        counterAccountId: t.counterAccountId,
        splitAccountIds: deriveIncomeSplitAccountIds(t),
        stabilityRecoveryTopUpAmount: t.stabilityRecoveryTopUpAmount,
        stabilityReloadIntent: t.stabilityReloadIntent,
        postsNextStatement: t.postsNextStatement === true,
        stabilityRepaymentCycles: t.stabilityRepaymentCycles,
      }
    })
    descriptionRef.current = t.description
    autocompletedDescriptionRef.current = null
    suggestions.clearSuggestions()
    if (onStartEditPending) {
      onStartEditPending(t.id)
    }
    const lookupId = ++documentLookupRef.current
    setExistingDocuments([])
    if (onLoadStagedDocumentChanges) {
      void onLoadStagedDocumentChanges(t.id)
        .then(staged => {
          if (documentLookupRef.current !== lookupId || (staged.pending.length === 0 && staged.unlinkIds.length === 0)) return
          setInitialDocumentChanges({ ...staged, replacesStaged: true })
          setDocumentFieldRevision(revision => revision + 1)
        })
        // Without them the form adds to what is staged instead of replacing it, so nothing is lost.
        .catch(() => undefined)
    }
    const isIncome = t.amount > 0 && /^income(split:|$)/i.test(t.ledgerCategory)
    if (isIncome && onFetchTransactionById) {
      // A salary found in another cycle comes without its four parts, so their accounts would
      // open blank although they are on record.
      const known = deriveIncomeSplitAccountIds(t)
      for (const bucket of ['Essentials', 'Growth', 'Stability', 'Rewards'] as const) {
        if (known?.[bucket]) continue
        void onFetchTransactionById(`${t.id}-split-${bucket}`)
          .then(part => {
            if (documentLookupRef.current !== lookupId || !part?.accountId) return
            dispatch({ type: 'FILL_SPLIT_ACCOUNT', bucket, accountId: part.accountId })
          })
          // The field then stays for the person to choose, as it already does.
          .catch(() => undefined)
      }
    }
    // Only spending has a documents field, and a saved entry cannot change its type.
    const showsDocuments = t.amount < 0 && !isTransfer && !isAccountMove
    if (showsDocuments) void import('../../../lib/api/documents')
      .then(({ listAllDocumentsForTransaction }) => listAllDocumentsForTransaction(t.id))
      .then(documents => {
        if (documentLookupRef.current === lookupId) setExistingDocuments(documents)
      })
      .catch(() => {
        if (documentLookupRef.current === lookupId) {
          onShowAlert?.('Attached documents could not be loaded.', 'Document Vault')
        }
      })
    openTransactionForm()
  }, [accounts, deriveIncomeSplitAccountIds, hideSensitive, suggestions, documentLookupRef, onFetchTransactionById, onLoadStagedDocumentChanges, onStartEditPending, onShowAlert, openTransactionForm, setExistingDocuments, setInitialDocumentChanges, setDocumentFieldRevision, dispatch, descriptionRef, autocompletedDescriptionRef])

  const handleStartDraft = useCallback(async (draft: DraftTransaction) => {
    if (hideSensitiveRef.current && !isSessionSafeDraft(draft.id)) return
    const lookupId = ++documentLookupRef.current
    let changes: TransactionDocumentChanges = { pending: [], unlinkIds: [] }
    if (onLoadDraftDocumentChanges) {
      // Rejects when the files cannot be read: opened without them, Save would replace them with
      // nothing. The staged view says so.
      changes = await onLoadDraftDocumentChanges(draft.id)
    }
    if (documentLookupRef.current !== lookupId) return
    if (hideSensitiveRef.current && !isSessionSafeDraft(draft.id)) return
    setExistingDocuments([])
    setInitialDocumentChanges(changes)
    setDocumentFieldRevision(revision => revision + 1)
    const isTransfer = draft.ledgerCategory.startsWith('Transfer:')
    const isAccountMove = draft.ledgerCategory.toLowerCase() === 'accountmove'
    const moveBucket = isAccountMove
      ? (accounts.find(a => a.id === draft.accountId)?.bucket ?? accounts.find(a => a.id === draft.counterAccountId)?.bucket ?? 'Essentials')
      : undefined
    dispatch({
      type: 'OPEN_DRAFT',
      payload: {
        id: draft.id,
        description: draft.description,
        amount: Math.abs(draft.amount).toFixed(2),
        date: draft.date,
        category: draft.category,
        ledgerCategory: isTransfer ? '' : draft.ledgerCategory,
        txType: isTransfer || isAccountMove ? 'transfer' : (draft.amount < 0 ? 'outflow' : 'inflow'),
        transferSource: isTransfer
          ? (draft.ledgerCategory.substring(9).split('->')[0].trim() as TransferBucket)
          : (isAccountMove ? (moveBucket as TransferBucket) : undefined),
        transferTarget: isTransfer
          ? (draft.ledgerCategory.substring(9).split('->')[1].trim() as TransferBucket)
          : (isAccountMove ? (moveBucket as TransferBucket) : undefined),
        accountId: draft.accountId,
        counterAccountId: draft.counterAccountId,
        splitAccountIds: deriveIncomeSplitAccountIds(draft),
        stabilityRecoveryTopUpAmount: draft.stabilityRecoveryTopUpAmount,
        stabilityReloadIntent: draft.stabilityReloadIntent,
        postsNextStatement: draft.postsNextStatement === true,
        stabilityRepaymentCycles: draft.stabilityRepaymentCycles,
        confirmedCommitmentMove: draft.confirmedCommitmentMove,
      },
    })
    descriptionRef.current = draft.description
    autocompletedDescriptionRef.current = null
    if (generatedTransferDescriptionRef) generatedTransferDescriptionRef.current = ''
    suggestions.clearSuggestions()
    openTransactionForm()
  }, [accounts, deriveIncomeSplitAccountIds, documentLookupRef, onLoadDraftDocumentChanges, openTransactionForm, suggestions, setExistingDocuments, setInitialDocumentChanges, setDocumentFieldRevision, dispatch, descriptionRef, autocompletedDescriptionRef])

  useEffect(() => {
    if (!aiEditDraft) return
    let cancelled = false
    const openAiEdit = async () => {
      let target = transactions.find(t => String(t.id) === String(aiEditDraft.id))
      if (!target && onFetchTransactionById) {
        try {
          target = await onFetchTransactionById(String(aiEditDraft.id))
        } catch {
          target = undefined
        }
      }
      if (cancelled) return
      if (!target) {
        onShowAlert?.('Could not find the transaction AI selected.', 'AI Edit Failed')
        onAiEditDraftConsumed?.()
        return
      }

      handleStartEdit(target)
      dispatch({ type: 'APPLY_AI_DRAFT', payload: { fields: aiEditDraft.changes }, todayDate })
      onAiEditDraftConsumed?.()
    }
    void openAiEdit()
    return () => {
      cancelled = true
    }
  }, [aiEditDraft?.nonce, handleStartEdit, transactions, onFetchTransactionById, onShowAlert, onAiEditDraftConsumed, dispatch, todayDate])

  const openFresh = useCallback((initialTxType?: 'inflow' | 'outflow' | 'transfer') => {
    documentLookupRef.current += 1
    setExistingDocuments([])
    setInitialDocumentChanges({ pending: [], unlinkIds: [] })
    setDocumentFieldRevision(revision => revision + 1)
    documentsFieldRef.current?.reset()
    dispatch({
      type: 'OPEN_CREATE',
      // Blank on purpose: the user picks the category, rather than saving a guessed one unread.
      payload: {
        defaultCategory: '',
        todayDate,
      },
    })
    const targetTxType = initialTxType || autoOpenTxType || autoOpenPrefill?.transactionType
    if (targetTxType) {
      dispatch({ type: 'SET_FIELD', field: 'transactionType', value: targetTxType })
    }
    descriptionRef.current = ''
    autocompletedDescriptionRef.current = null
    if (generatedTransferDescriptionRef) generatedTransferDescriptionRef.current = ''
    if (autoOpenPrefill) {
      if (autoOpenPrefill.captureId) {
        dispatch({ type: 'SET_FIELD', field: 'captureId', value: autoOpenPrefill.captureId })
        dispatch({ type: 'SET_FIELD', field: 'captureSource', value: autoOpenPrefill.captureSource })
        dispatch({ type: 'SET_FIELD', field: 'captureNotices', value: autoOpenPrefill.captureNotices })
        dispatch({ type: 'SET_FIELD', field: 'captureExcerpt', value: autoOpenPrefill.captureExcerpt })
        dispatch({ type: 'SET_FIELD', field: 'stabilityReloadIntent', value: autoOpenPrefill.stabilityReloadIntent ?? 'Unanswered' })
        dispatch({ type: 'SET_FIELD', field: 'stabilityRepaymentCycles', value: autoOpenPrefill.stabilityRepaymentCycles })
        dispatch({ type: 'SET_FIELD', field: 'category', value: autoOpenPrefill.category ?? '' })
        dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: autoOpenPrefill.ledgerCategory ?? '' })
        dispatch({ type: 'SET_FIELD', field: 'amount', value: autoOpenPrefill.amount ?? '' })
        dispatch({ type: 'SET_FIELD', field: 'date', value: autoOpenPrefill.date ?? '' })
        if (autoOpenPrefill.postsNextStatement !== undefined) {
          dispatch({ type: 'SET_FIELD', field: 'postsNextStatement', value: Boolean(autoOpenPrefill.postsNextStatement) })
        }
        if (autoOpenPrefill.transferSource !== undefined) {
          dispatch({ type: 'SET_FIELD', field: 'transferSource', value: autoOpenPrefill.transferSource })
        }
        if (autoOpenPrefill.transferTarget !== undefined) {
          dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: autoOpenPrefill.transferTarget })
        }
      } else {
        // A non-capture prefill, such as Plan's "Put back now", names only what it knows.
        if (autoOpenPrefill.amount !== undefined) {
          dispatch({ type: 'SET_FIELD', field: 'amount', value: autoOpenPrefill.amount })
        }
        if (autoOpenPrefill.transferSource !== undefined) {
          dispatch({ type: 'SET_FIELD', field: 'transferSource', value: autoOpenPrefill.transferSource })
        }
        if (autoOpenPrefill.transferTarget !== undefined) {
          dispatch({ type: 'SET_FIELD', field: 'transferTarget', value: autoOpenPrefill.transferTarget })
        }
      }
      if (autoOpenPrefill.category) {
        dispatch({ type: 'SET_FIELD', field: 'category', value: autoOpenPrefill.category })
      }
      if (autoOpenPrefill.ledgerCategory) {
        dispatch({ type: 'SET_FIELD', field: 'ledgerCategory', value: autoOpenPrefill.ledgerCategory })
      }
      if (autoOpenPrefill.accountId) {
        dispatch({ type: 'SET_FIELD', field: 'accountId', value: autoOpenPrefill.accountId })
      }
      if (autoOpenPrefill.counterAccountId !== undefined) {
        dispatch({ type: 'SET_FIELD', field: 'counterAccountId', value: autoOpenPrefill.counterAccountId })
      }
      if (autoOpenPrefill.description) {
        dispatch({ type: 'SET_FIELD', field: 'description', value: autoOpenPrefill.description })
        descriptionRef.current = autoOpenPrefill.description
      }
    }
    suggestions.clearSuggestions()
    openTransactionForm()
  }, [todayDate, autoOpenTxType, autoOpenPrefill, suggestions, openTransactionForm, setExistingDocuments, setInitialDocumentChanges, setDocumentFieldRevision, documentsFieldRef, dispatch, descriptionRef, autocompletedDescriptionRef, generatedTransferDescriptionRef])

  const openWithDraft = (draft: TransactionPrefillDraft) => {
    documentLookupRef.current += 1
    setExistingDocuments([])
    setInitialDocumentChanges({ pending: [], unlinkIds: [] })
    setDocumentFieldRevision(revision => revision + 1)
    documentsFieldRef.current?.reset()
    // A split made inside a new entry keeps the date that entry was already given.
    const openDate = state.showAddForm && state.mode === 'create' ? state.date : undefined
    dispatch({
      type: 'OPEN_CREATE',
      payload: {
        defaultCategory: '',
        todayDate,
      },
    })
    dispatch({
      type: 'APPLY_RECEIPT',
      payload: {
        description: draft.description,
        amount: Math.abs(draft.amount).toFixed(2),
        date: draft.date || openDate,
        category: matchSpendingCategory(draft.category),
        ledgerCategory: draft.ledgerCategory && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(draft.ledgerCategory)
          ? draft.ledgerCategory as SelectableLedgerCategory
          : undefined,
        txType: draft.txType,
      },
      todayDate,
    })
    if (draft.accountId) {
      dispatch({ type: 'SET_FIELD', field: 'accountId', value: draft.accountId })
    }
    descriptionRef.current = draft.description
    autocompletedDescriptionRef.current = null
    if (generatedTransferDescriptionRef) generatedTransferDescriptionRef.current = ''
    suggestions.clearSuggestions()
    openTransactionForm()
  }

  /**
   * Take a computed draft (today: the shared-receipt split's "your share") into the sheet.
   *
   * A create form is replaced wholesale, but an open edit or draft is edited in place. Both already
   * point at a saved row, and routing them through openWithDraft reopened the sheet as a blank
   * create: the row was left untouched on the server while every change the user had made to it
   * disappeared, with no warning and nothing to undo.
   */
  const applyPrefill = (draft: TransactionPrefillDraft) => {
    const editsInPlace = state.showAddForm && (state.mode === 'draft' || state.mode === 'edit')
    if (!editsInPlace) {
      openWithDraft(draft)
      return
    }
    dispatch({
      type: 'APPLY_RECEIPT',
      payload: {
        description: draft.description,
        amount: Math.abs(draft.amount).toFixed(2),
        date: draft.date,
        category: matchSpendingCategory(draft.category),
        ledgerCategory: draft.ledgerCategory && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(draft.ledgerCategory)
          ? draft.ledgerCategory as SelectableLedgerCategory
          : undefined,
        txType: draft.txType,
      },
      todayDate,
    })
  }

  const handleCloseForm = useCallback(async () => {
    if (state.captureId && capture) {
      try { await capture.edit(state.captureId, capturedPurchaseEdits(state)) }
      catch { onShowAlert?.('Purchase edits could not be saved on this device. Try closing again.', 'Review kept open'); return }
    }
    documentsFieldRef.current?.reset()
    documentLookupRef.current += 1
    setExistingDocuments([])
    setInitialDocumentChanges({ pending: [], unlinkIds: [] })
    dispatch({ type: 'CLOSE' })
    clearFormDraft()
    suggestions.clearSuggestions()
    if (generatedTransferDescriptionRef) generatedTransferDescriptionRef.current = ''
    if (!state.captureId) scanner.clearScan()
    if (state.editingId && onStartEditPending) {
      onStartEditPending(null)
    }
  }, [capture, onShowAlert, clearFormDraft, dispatch, documentsFieldRef, generatedTransferDescriptionRef, onStartEditPending, scanner, setExistingDocuments, setInitialDocumentChanges, state, suggestions])

  return {
    handleStartEdit,
    handleStartDraft,
    openFresh,
    openWithDraft,
    applyPrefill,
    handleCloseForm,
  }
}
