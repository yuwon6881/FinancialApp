import type { ToastTone } from '../components/ui/ToastViewport'
import type { TransactionDocumentChanges } from '../types'
import { keepSentTransactionDocumentChanges, loadDraftTransactionDocumentChanges } from './draftTransactionDocuments'
import { getErrorMessage } from './errors'
import type { QueuedOp } from './outbox'

export interface TransactionDocumentSyncContext {
  /** Changes staged in this session, by transaction. */
  staged: Map<string, TransactionDocumentChanges>
  /** Vault documents to delete along with their transaction. */
  deletes: Map<string, number[]>
  /** Whose copy on the device to use once memory is gone, after a reload. */
  owner: string | undefined
  isBeingDeleted: (targetId: string) => boolean
  showToast: (message: string, title?: string, tone?: ToastTone) => void
}

/**
 * Carries a transaction's documents along once the server has the transaction itself. Resolves to
 * whether the Vault may have changed.
 */
export async function syncTransactionDocuments(
  ops: ReadonlyArray<QueuedOp>,
  { staged, deletes, owner, isBeingDeleted, showToast }: TransactionDocumentSyncContext,
): Promise<boolean> {
  let mayHaveChanged = false

  for (const { type, targetId, payload } of ops) {
    if (type === 'delete') {
      const queuedIds = Array.isArray(payload?.documentIdsToDelete)
        ? (payload.documentIdsToDelete as unknown[]).filter((id): id is number => typeof id === 'number')
        : []
      const documentIds = deletes.get(targetId) ?? queuedIds
      if (documentIds.length === 0) continue
      mayHaveChanged = true
      deletes.delete(targetId)
      try {
        const { deleteTransactionDocuments } = await import('./api/documents')
        await deleteTransactionDocuments(documentIds)
      } catch (error) {
        showToast(
          getErrorMessage(error, 'The transaction was deleted, but its attached documents could not be removed. They are still in your Document Vault.'),
          'Document Vault',
          'error',
        )
      }
      continue
    }

    if (type !== 'add' && type !== 'update') continue
    const changes = staged.get(targetId)
      ?? (owner ? await loadDraftTransactionDocumentChanges(owner, targetId).catch(() => undefined) : undefined)
    if (!changes || (changes.pending.length === 0 && changes.unlinkIds.length === 0)) continue
    mayHaveChanged = true
    const keep = (left: TransactionDocumentChanges | null) =>
      keepSentTransactionDocumentChanges(staged, owner, targetId, changes, left)

    // An Undo tapped on the add's own success toast queues the delete while this is still running, so
    // uploading here would attach files to a row that is about to go and leave them orphaned in the
    // vault with the user believing they undid the whole thing.
    if (isBeingDeleted(targetId)) {
      await keep(null)
      continue
    }

    try {
      // Recorded as waiting before anything else, so no failure from here on can strand them.
      await keep(changes)
      const { describeStagedUpload, uploadStagedDocuments } = await import('./stagedDocumentUpload')
      const message = describeStagedUpload(await uploadStagedDocuments({ targetId, changes, keep }))
      if (message) showToast(message, 'Document Vault', 'error')
    } catch (error) {
      // The uploader itself is fetched when needed. The files wait for the next try.
      console.warn('Transaction documents are still waiting', error)
    }
  }

  return mayHaveChanged
}
