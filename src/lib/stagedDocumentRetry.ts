import type { ToastTone } from '../components/ui/ToastViewport'
import type { TransactionDocumentChanges } from '../types'
import type { QueuedOp } from './outbox'
import { keepSentTransactionDocumentChanges, listAwaitingTransactionDocumentChanges } from './draftTransactionDocuments'
import { describeStagedUpload, uploadStagedDocuments } from './stagedDocumentUpload'

export interface StagedDocumentRetryState {
  enabled: boolean
  owner: string
  getPendingOps: () => QueuedOp[]
  /** The transaction the form is editing; its staged files are on screen and may be about to change. */
  editingId: string | null
  pendingTransactionDocumentsRef: React.MutableRefObject<Map<string, TransactionDocumentChanges>>
  showToast: (message: string, title?: string, tone?: ToastTone) => void
}

let isRunning = false

/** One pass over the files this device still holds for saved transactions. */
export async function retryStagedDocuments(owner: string, latest: () => StagedDocumentRetryState): Promise<void> {
  if (isRunning) return
  isRunning = true
  let filed = 0
  try {
    for (const { targetId, changes } of await listAwaitingTransactionDocumentChanges(owner)) {
      const current = latest()
      if (!current.enabled || current.owner !== owner) return
      const isInUse = current.editingId === targetId
        || current.getPendingOps().some(op => op.entity === 'transaction' && op.targetId === targetId)
      // A refused file waits for the person to change it.
      if (isInUse || (changes.unlinkIds.length === 0 && changes.pending.every(document => document.refusedReason))) continue
      const result = await uploadStagedDocuments({
        targetId,
        changes,
        skipRefused: true,
        keep: remaining => keepSentTransactionDocumentChanges(
          latest().pendingTransactionDocumentsRef.current, owner, targetId, changes, remaining),
      })
      filed += changes.pending.length - (result.remaining?.pending.length ?? 0)
      if (result.refused.length > 0) latest().showToast(describeStagedUpload(result)!, 'Document Vault', 'error')
      // The connection is not back after all; the next signal tries again.
      if (result.interrupted !== undefined) break
    }
    if (filed > 0) {
      latest().showToast(
        `${filed} document${filed === 1 ? ' that was' : 's that were'} waiting on this device ${filed === 1 ? 'is' : 'are'} now in your Vault.`,
        'Documents Added',
        'success',
      )
      window.dispatchEvent(new CustomEvent('documents-sync', { detail: {} }))
    }
  } finally {
    isRunning = false
  }
}
