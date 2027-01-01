import { useCallback, useLayoutEffect, useRef } from 'react'
import type { AppTab, DraftTransaction, LedgerAccount, SavingsGoal, Transaction, TransactionCategory, TransactionDocumentChanges } from '../../types'
import * as api from '../../lib/api'
import { createFinalId, type QueuedOp } from '../../lib/outbox'
import { triggerHaptic } from '../../lib/haptics'
import { getErrorMessage } from '../../lib/errors'
import { buildMutationSuccessToast, buildUndoSuccessToast } from '../../lib/mutationToast'
import type { UseOutboxResult } from '../../lib/useOutbox'
import type { AppDialogs } from '../useAppDialogs'
import type { ToastAction, ToastTone } from '../../components/ui/ToastViewport'
import { collectRefreshHints } from '../../lib/refreshSlices'
import { isSessionSafeDraft, markSessionSafeDrafts } from '../../lib/sessionSafeDrafts'
import { withSplitAccounts } from '../../lib/incomeSplitProjection'
import { TRANSACTION_FIELD_GROUPS, withNewestCopy } from '../../lib/newestCopy'

interface TransactionActionDependencies {
  username: string
  selectedMonth: string
  selectedYear: number
  editingPendingId: string | null
  draftTransactions: DraftTransaction[]
  getDraftTransactions: () => DraftTransaction[]
  addDraftTransactions: (drafts: readonly DraftTransaction[]) => void
  allTransactions: Transaction[]
  allAccounts: LedgerAccount[]
  allCategories: TransactionCategory[]
  allSavingsGoals: SavingsGoal[]
  hideSensitive: boolean
  guardSensitive: () => boolean
  createLocalId: (prefix: string, separator?: string) => string
  stageTransactionDocumentChanges: (targetId: string, changes: TransactionDocumentChanges) => TransactionDocumentChanges
  loadAll: (
    month?: string,
    year?: number,
    isBackground?: boolean,
    force?: boolean,
    shouldApply?: () => boolean,
    refreshSlices?: readonly import('../../lib/refreshSlices').RefreshSlice[],
  ) => Promise<void>
  beginDirectSync: (ids: Array<string | number>) => void
  endDirectSync: (ids: Array<string | number>) => void
  removePendingLedgerTransaction: (id: string) => void
  enqueue: UseOutboxResult['enqueue']
  mutateQueue: UseOutboxResult['mutateQueue']
  mutateQueueDurably: UseOutboxResult['mutateQueueDurably']
  mutateFailedOps: UseOutboxResult['mutateFailedOps']
  getFailedOps: UseOutboxResult['getFailedOps']
  snapshotForUndo: UseOutboxResult['snapshotForUndo']
  pendingTransactionDocumentsRef: React.MutableRefObject<Map<string, TransactionDocumentChanges>>
  pendingTransactionDocumentDeletesRef: React.MutableRefObject<Map<string, number[]>>
  setDraftTransactions: (action: React.SetStateAction<DraftTransaction[]>) => void
  setDeletingTxId: (id: string | null) => void
  setEditingPendingId: (id: string | null) => void
  setConfirmModalData: AppDialogs['setConfirmModalData']
  showToast: (message: string, title?: string, tone?: ToastTone, action?: ToastAction) => void
}

/**
 * Ledger writes and the draft staging area in front of them. A new transaction becomes a local
 * draft first and only reaches the outbox through `handleSyncDraftBatch`, so its attachments are
 * kept beside the draft until the row it belongs to has a final id.
 */
export function useTransactionActions(deps: TransactionActionDependencies) {
  const {
    username,
    selectedMonth,
    selectedYear,
    editingPendingId,
    draftTransactions,
    getDraftTransactions,
    addDraftTransactions,
    allTransactions,
    allAccounts,
    allCategories,
    allSavingsGoals,
    hideSensitive,
    guardSensitive,
    createLocalId,
    stageTransactionDocumentChanges,
    loadAll,
    beginDirectSync,
    endDirectSync,
    removePendingLedgerTransaction,
    enqueue,
    mutateQueue,
    mutateQueueDurably,
    mutateFailedOps,
    getFailedOps,
    snapshotForUndo,
    pendingTransactionDocumentsRef,
    pendingTransactionDocumentDeletesRef,
    setDraftTransactions,
    setDeletingTxId,
    setEditingPendingId,
    setConfirmModalData,
    showToast,
  } = deps
  const guardSensitiveRef = useRef(guardSensitive)
  const hideSensitiveRef = useRef(hideSensitive)
  useLayoutEffect(() => {
    guardSensitiveRef.current = guardSensitive
    hideSensitiveRef.current = hideSensitive
  }, [guardSensitive, hideSensitive])
  const canMutateDraft = (id: string) => isSessionSafeDraft(id) || guardSensitiveRef.current()

  const handleAddTransaction = async (
    newTx: Omit<DraftTransaction, 'id'>,
    setActiveTab: (tab: AppTab) => void,
    documentChanges?: TransactionDocumentChanges,
  ) => {
    const drafts = handleStageDraftTransactions([newTx])
    if (drafts.length === 0) return undefined
    if (documentChanges && (documentChanges.pending.length > 0 || documentChanges.unlinkIds.length > 0)) {
      try {
        const { saveDraftTransactionDocumentChanges } = await import('../../lib/draftTransactionDocuments')
        await saveDraftTransactionDocumentChanges(username, drafts[0].id, documentChanges)
      } catch (error) {
        setDraftTransactions(previous => previous.filter(draft => draft.id !== drafts[0].id))
        throw error
      }
    }
    setActiveTab('drafts')
    return drafts[0].id
  }

  const handleStageDraftTransactions = (newTransactions: Omit<DraftTransaction, 'id'>[]) => {
    if (newTransactions.length === 0) return []
    const drafts = newTransactions.map(transaction => ({
      ...transaction,
      id: createLocalId('draft'),
      isPendingSync: true,
    }))
    addDraftTransactions(drafts)
    markSessionSafeDrafts(drafts.map(draft => draft.id))
    void triggerHaptic(15)
    return drafts
  }

  /**
   * Puts an entry the server refused back among the drafts, files included, so it can be corrected
   * instead of typed again. It keeps its Ledger id, so an entry that did arrive after all is still
   * recorded once. Answers whether it is there now.
   */
  const handleReturnRefusedToDrafts = async (operationId: string): Promise<boolean> => {
    const refused = getFailedOps().find(op => op.id === operationId)
    if (!refused || !guardSensitiveRef.current()) return false
    const ledgerId = refused.targetId
    // An edit made while the entry was on its way was refused along with it.
    const isPartOfIt = (op: QueuedOp) => op.entity === 'transaction' && op.targetId === ledgerId && op.type !== 'delete'
    const entry = { ...Object.assign({}, ...getFailedOps().filter(isPartOfIt).map(op => op.payload ?? {})) } as Record<string, unknown>
    for (const key of ['id', 'undoSnapshot', 'isPendingSync', 'pendingSyncOperationId', 'postedAt']) delete entry[key]
    const id = createLocalId('draft')
    try {
      const documents = await import('../../lib/draftTransactionDocuments')
      const changes = pendingTransactionDocumentsRef.current.get(ledgerId)
        ?? await documents.loadDraftTransactionDocumentChanges(username, ledgerId)
      if (changes.pending.length > 0 || changes.unlinkIds.length > 0) {
        await documents.saveDraftTransactionDocumentChanges(username, id, changes)
      }
      // Sent again, discarded or returned from another window while the files were read.
      if (!getFailedOps().some(op => op.id === operationId)) return false
      addDraftTransactions([{ ...entry, id, ledgerId, isPendingSync: true } as DraftTransaction])
      markSessionSafeDrafts([id])
      mutateFailedOps(previous => previous.filter(op => !isPartOfIt(op)))
      pendingTransactionDocumentsRef.current.delete(ledgerId)
      await documents.deleteDraftTransactionDocumentChanges(username, ledgerId)
    } catch (error) {
      if (getDraftTransactions().some(draft => draft.id === id)) return true
      showToast(getErrorMessage(error, 'This entry could not be put back in your drafts. Try again.'), 'Drafts', 'error')
      return false
    }
    void triggerHaptic(15)
    return true
  }

  const handleUpdateDraftTransaction = async (
    id: string,
    updated: Omit<DraftTransaction, 'id'>,
    documentChanges: TransactionDocumentChanges = { pending: [], unlinkIds: [] },
  ) => {
    if (!canMutateDraft(id)) return
    // Recorded or deleted in another window while this form was open.
    if (!getDraftTransactions().some(draft => draft.id === id)) {
      throw new Error('This draft is no longer waiting: it was added to the Ledger or deleted in another window.')
    }
    const documents = await import('../../lib/draftTransactionDocuments')
    if (!canMutateDraft(id)) return
    await documents.saveDraftTransactionDocumentChanges(username, id, documentChanges)
    if (!canMutateDraft(id)) return
    setDraftTransactions(prev => prev.map(t => t.id === id
      ? { ...updated, id, ledgerId: t.ledgerId, isPendingSync: true }
      : t))
    void triggerHaptic(15)
  }

  const loadDraftTransactionDocumentChanges = useCallback(async (id: string) => {
    const { loadDraftTransactionDocumentChanges } = await import('../../lib/draftTransactionDocuments')
    return loadDraftTransactionDocumentChanges(username, id)
  }, [username])

  /** How many files each of these drafts holds, for the queue that lists them. */
  const countDraftTransactionDocuments = useCallback(async (ids: string[]): Promise<Record<string, number>> => {
    const { loadManyDraftTransactionDocumentChanges } = await import('../../lib/draftTransactionDocuments')
    const changes = await loadManyDraftTransactionDocumentChanges(username, ids)
    return Object.fromEntries([...changes].map(([id, { pending }]) => [id, pending.length]))
  }, [username])

  /** What is still waiting on this device for a transaction that has already left the drafts. */
  const loadStagedTransactionDocumentChanges = useCallback(async (id: string) =>
    pendingTransactionDocumentsRef.current.get(id) ?? await loadDraftTransactionDocumentChanges(id),
  [loadDraftTransactionDocumentChanges, pendingTransactionDocumentsRef])

  const handleDeleteDraftTransaction = async (id: string) => {
    const index = draftTransactions.findIndex(draft => draft.id === id)
    const draft = index >= 0 ? draftTransactions[index] : undefined
    if (!draft || !canMutateDraft(id)) return
    let documentChanges: TransactionDocumentChanges
    try {
      const documents = await import('../../lib/draftTransactionDocuments')
      documentChanges = await documents.loadDraftTransactionDocumentChanges(username, id)
      if (!canMutateDraft(id)) return
      await documents.deleteDraftTransactionDocumentChanges(username, id)
      if (!canMutateDraft(id)) {
        await documents.saveDraftTransactionDocumentChanges(username, id, documentChanges)
        return
      }
    } catch (error) {
      showToast(getErrorMessage(error, 'The draft could not be removed because its attachments could not be preserved for Undo.'), 'Delete Failed', 'error')
      return
    }
    pendingTransactionDocumentsRef.current.delete(id)
    setDraftTransactions(prev => prev.filter(t => t.id !== id))
    void triggerHaptic(30)
    const copy = buildMutationSuccessToast({
      entity: 'Draft',
      action: 'Deleted',
      recordName: draft.description || 'transaction',
      messageVerb: 'deleted',
    })
    showToast(copy.message, copy.title, copy.tone, {
      label: 'Undo',
      onAction: () => {
        void (async () => {
          if (!canMutateDraft(id)) return
          try {
            const documents = await import('../../lib/draftTransactionDocuments')
            if (!canMutateDraft(id)) return
            await documents.saveDraftTransactionDocumentChanges(username, id, documentChanges)
            if (!canMutateDraft(id)) return
            pendingTransactionDocumentsRef.current.set(id, documentChanges)
            setDraftTransactions(previous => {
              if (previous.some(item => item.id === id)) return previous
              const restored = [...previous]
              restored.splice(Math.min(index, restored.length), 0, draft)
              return restored
            })
            const undoCopy = buildUndoSuccessToast(draft.description || 'transaction', 'draft')
            showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
          } catch (error) {
            showToast(getErrorMessage(error, 'The draft attachments could not be restored.'), 'Undo Failed', 'error')
          }
        })()
      },
    })
  }

  const requestDeleteDraftTransaction = (id: string) => {
    const draft = draftTransactions.find(t => t.id === id)
    if (!draft || !canMutateDraft(id)) return
    setConfirmModalData({
      title: 'Delete Draft',
      message: `Delete draft "${draft?.description || 'transaction'}"? This removes it from the draft queue before it is synced.`,
      confirmText: 'Delete',
      onConfirm: () => { void handleDeleteDraftTransaction(id) }
    })
  }

  /** Records the queue in the Ledger and answers with the dates that were recorded, none when nothing was. */
  const handleSyncDraftBatch = async (): Promise<string[]> => {
    if (draftTransactions.length === 0) return []
    const hasRestrictedDrafts = draftTransactions.some(draft => !isSessionSafeDraft(draft.id))
    const restrictedDraftsBlocked = hasRestrictedDrafts
      && (hideSensitiveRef.current || !guardSensitiveRef.current())
    let drafts = restrictedDraftsBlocked
      ? draftTransactions.filter(draft => isSessionSafeDraft(draft.id))
      : draftTransactions
    if (drafts.length === 0) {
      if (hideSensitiveRef.current) guardSensitiveRef.current()
      return []
    }
    const { getDraftTransactionIssues } = await import('../../lib/draftTransactionValidation')
    const invalidDraft = drafts.find(draft => getDraftTransactionIssues(draft, allCategories, allAccounts).length > 0)
    if (invalidDraft) {
      showToast(
        `Review “${invalidDraft.description || 'transaction'}” before adding this batch to the Ledger.`,
        'Draft needs review',
        'warning',
      )
      return []
    }
    let documentChangesByDraft: Map<string, TransactionDocumentChanges>
    try {
      const { loadManyDraftTransactionDocumentChanges } = await import('../../lib/draftTransactionDocuments')
      documentChangesByDraft = await loadManyDraftTransactionDocumentChanges(username, drafts.map(draft => draft.id))
    } catch (error) {
      showToast(getErrorMessage(error, 'Draft attachments could not be restored. Try again before adding these transactions.'), 'Draft files unavailable', 'error')
      return []
    }
    const hasRestrictedDraftsAfterLoad = drafts.some(draft => !isSessionSafeDraft(draft.id))
    if (hasRestrictedDraftsAfterLoad && (hideSensitiveRef.current || !guardSensitiveRef.current())) {
      drafts = drafts.filter(draft => isSessionSafeDraft(draft.id))
      if (drafts.length === 0) return []
    }
    // Reading the files took a moment: one recorded, deleted or edited meanwhile counts as it is now.
    const current = new Map(getDraftTransactions().map(draft => [draft.id, draft]))
    drafts = drafts.flatMap(draft => current.get(draft.id) ?? [])
    if (drafts.length === 0) return []
    void triggerHaptic([25, 45, 25])
    const batchPostedAt = Date.now()
    const firstDraftPostedAt = batchPostedAt - Math.max(0, drafts.length - 1)
    // Ids are fixed before queueing so each draft's attachment changes can be re-filed durably
    // under its transaction before the draft's own record is deleted. Held only in memory, a
    // reload before the add synced lost every attached file and detach.
    // They come from the draft itself, so recording it again names the same entry.
    const finalIds = new Map(drafts.map(draft => [draft.id, draft.ledgerId ?? createFinalId('transaction')] as const))
    try {
      const { saveDraftTransactionDocumentChanges } = await import('../../lib/draftTransactionDocuments')
      await Promise.all(drafts.map(draft => {
        const changes = documentChangesByDraft.get(draft.id)
        return changes && (changes.pending.length > 0 || changes.unlinkIds.length > 0)
          ? saveDraftTransactionDocumentChanges(username, finalIds.get(draft.id)!, changes)
          : Promise.resolve()
      }))
    } catch (error) {
      showToast(getErrorMessage(error, 'Draft attachments could not be saved for syncing. Try again before adding these transactions.'), 'Draft files unavailable', 'error')
      return []
    }
    const { draftToTransaction } = await import('../../lib/draftQueue')
    // Throws when the device cannot hold the queue, which leaves every draft where it is.
    mutateQueueDurably(prev => {
      let nextQueue = prev
      drafts.forEach((d, index) => {
        const finalId = finalIds.get(d.id)!
        if (prev.some(op => op.entity === 'transaction' && op.type === 'add' && op.targetId === finalId)) return
        const documentChanges = documentChangesByDraft.get(d.id)
        if (documentChanges && (documentChanges.pending.length > 0 || documentChanges.unlinkIds.length > 0)) {
          pendingTransactionDocumentsRef.current.set(finalId, documentChanges)
        }
        // The outbox drains from the top draft down. Give each later record a later timestamp so
        // the Ledger's default newest-first view intentionally displays a same-day batch in the
        // reverse order: the draft recorded first appears last, and the one recorded last is first.
        const payload = { ...draftToTransaction(d, finalId, new Date(firstDraftPostedAt + index).toISOString()) }
        nextQueue = enqueue(nextQueue, 'transaction', 'add', finalId, payload)
      })
      return nextQueue
    })
    const postedDraftIds = new Set(drafts.map(draft => draft.id))
    setDraftTransactions(prev => prev.filter(draft => !postedDraftIds.has(draft.id)))
    try {
      const { deleteManyDraftTransactionDocumentChanges } = await import('../../lib/draftTransactionDocuments')
      await deleteManyDraftTransactionDocumentChanges(username, drafts.map(draft => draft.id))
    } catch {
      showToast('The transactions were queued, but obsolete local draft files could not be cleared.', 'Draft cleanup incomplete', 'warning')
    }
    return drafts.map(draft => draft.date)
  }

  const handleDeleteTransaction = (
    id: string,
    transactionHint?: Transaction,
    attachedDocumentIdsToDelete?: number[],
  ) => {
    if (!guardSensitive()) return
    void triggerHaptic(30)
    let deleteId = id
    if (id.includes('-split-')) {
      deleteId = id.split('-split-')[0]
    }
    setDeletingTxId(deleteId)
    const transaction = transactionHint?.id === deleteId
      ? transactionHint
      : allTransactions.find(t => String(t.id) === deleteId)
    if (transaction?.savingsGoalId != null) {
      // Completion deletion rolls back both the ledger row and goal, so it cannot use the transaction-only outbox.
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        setDeletingTxId(null)
        showToast('Undo requires a live connection to restore the linked ledger entry and goal.', 'Available online only', 'warning')
        return
      }
      const syncIds = [deleteId, String(transaction.savingsGoalId)]
      beginDirectSync(syncIds)
      void (async () => {
        try {
          const { hints } = await collectRefreshHints(() => api.deleteTransaction(deleteId))
          const slices = hints.seen && !hints.requiresFull && hints.slices.length > 0
            ? hints.slices
            : undefined
          await loadAll(selectedMonth || undefined, selectedYear || undefined, true, false, () => true, slices)
          removePendingLedgerTransaction(deleteId)
          if (attachedDocumentIdsToDelete?.length) {
            try {
              await (await import('../../lib/api/documents')).deleteTransactionDocuments(attachedDocumentIdsToDelete)
            } catch (error) {
              showToast(getErrorMessage(error, 'The attached documents could not be removed. They are still in your Document Vault.'), 'Document Vault', 'error')
            }
          }
          const goalName = allSavingsGoals.find(goal => goal.id === transaction.savingsGoalId)?.name
          const fallbackName = transaction.description.replace(/^Completed commitment:\s*/i, '')
          const undoCopy = buildUndoSuccessToast(goalName || fallbackName, 'savings goal')
          showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
        } catch (error: unknown) {
          showToast(getErrorMessage(error), 'Could not undo completion', 'error')
        } finally {
          setDeletingTxId(null)
          endDirectSync(syncIds)
        }
      })()
      return
    }
    const undoSnapshot = transaction && withSplitAccounts(transaction, allTransactions, allAccounts)
    snapshotForUndo('transaction', deleteId, undoSnapshot)
    // Any queued attachment work for this row is void now, and would otherwise upload a file to a
    // transaction that is on its way out.
    pendingTransactionDocumentsRef.current.delete(deleteId)
    void import('../../lib/draftTransactionDocuments')
      .then(({ deleteDraftTransactionDocumentChanges }) => deleteDraftTransactionDocumentChanges(username, deleteId))
      .catch(() => undefined)
    const documentIdsToDelete = attachedDocumentIdsToDelete?.length ? [...attachedDocumentIdsToDelete] : undefined
    if (documentIdsToDelete) {
      pendingTransactionDocumentDeletesRef.current.set(deleteId, documentIdsToDelete)
    }
    mutateQueue(prev => enqueue(prev, 'transaction', 'delete', deleteId, {
      description: transaction?.description,
      undoSnapshot,
      documentIdsToDelete,
      // Read only by the success toast, so it can say plainly that the files are gone for good
      // while the Undo beside it restores the transaction.
      deletedDocumentCount: documentIdsToDelete?.length,
    }))
    if (deleteId === editingPendingId) setEditingPendingId(null)
  }

  const handleUpdateTransaction = (
    id: string,
    updatedTx: Omit<Transaction, 'id'>,
    documentChanges?: TransactionDocumentChanges,
    original?: Transaction,
  ) => {
    if (!guardSensitive()) return
    void triggerHaptic(15)
    const saved = allTransactions.find(t => String(t.id) === String(id)) ?? original
    const previousTransaction = saved && withSplitAccounts(saved, allTransactions, allAccounts)
    // Turned from money out into money in elsewhere, the entry is another one: the edit stands whole.
    const opened = original && saved && Math.sign(original.amount) === Math.sign(saved.amount) ? original : undefined
    snapshotForUndo('transaction', String(id), previousTransaction)
    if (documentChanges && (documentChanges.replacesStaged || documentChanges.pending.length > 0 || documentChanges.unlinkIds.length > 0)) {
      const staged = stageTransactionDocumentChanges(id, documentChanges)
      void import('../../lib/draftTransactionDocuments')
        .then(documents => documents.storeEditedTransactionDocumentChanges(
          pendingTransactionDocumentsRef.current, username, id, staged, documentChanges.replacesStaged))
        .catch(() => undefined)
    }
    mutateQueue(prev => enqueue(prev, 'transaction', 'update', id, {
      ...withNewestCopy(updatedTx, opened, previousTransaction, TRANSACTION_FIELD_GROUPS),
      undoSnapshot: previousTransaction,
    }))
    if (id === editingPendingId) setEditingPendingId(null)
  }

  return {
    handleAddTransaction,
    handleStageDraftTransactions,
    handleReturnRefusedToDrafts,
    handleUpdateDraftTransaction,
    loadDraftTransactionDocumentChanges,
    countDraftTransactionDocuments,
    loadStagedTransactionDocumentChanges,
    handleDeleteDraftTransaction,
    requestDeleteDraftTransaction,
    handleSyncDraftBatch,
    handleDeleteTransaction,
    handleUpdateTransaction,
  }
}
