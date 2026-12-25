import { useState, useEffect, useRef, useCallback } from 'react'
import type { Transaction, TransactionDocumentChanges } from '../../types'
import { sanitizeTransactions } from '../../lib/cache'

export function useDraftTransactionsState() {
  const [draftTransactions, setDraftTransactions] = useState<Transaction[]>(() => {
    try {
      const stored = localStorage.getItem('draft_transactions')
      return sanitizeTransactions(stored ? JSON.parse(stored) : [])
    } catch {
      return []
    }
  })
  const pendingTransactionDocumentsRef = useRef(new Map<string, TransactionDocumentChanges>())
  /** Vault documents to delete once their transaction's queued delete has actually synced. */
  const pendingTransactionDocumentDeletesRef = useRef(new Map<string, number[]>())

  /**
   * Returns everything now staged for the transaction, which is what has to be kept on the device.
   *
   * `enqueue` collapses a second edit of the same transaction into the queued add/update, so the
   * first edit's uploads and detaches must survive it. A form that opened on them hands all of them
   * back; otherwise what it hands back is added to them.
   */
  const stageTransactionDocumentChanges = useCallback((
    targetId: string,
    changes: TransactionDocumentChanges,
  ): TransactionDocumentChanges => {
    const existing = changes.replacesStaged ? undefined : pendingTransactionDocumentsRef.current.get(targetId)
    const staged = {
      pending: [...existing?.pending ?? [], ...changes.pending],
      unlinkIds: [...new Set([...existing?.unlinkIds ?? [], ...changes.unlinkIds])],
    }
    if (staged.pending.length === 0 && staged.unlinkIds.length === 0) pendingTransactionDocumentsRef.current.delete(targetId)
    else pendingTransactionDocumentsRef.current.set(targetId, staged)
    return staged
  }, [])

  // Persist draft transactions to localStorage
  useEffect(() => {
    try {
      localStorage.setItem('draft_transactions', JSON.stringify(draftTransactions))
    } catch (storageError) {
      console.warn('Could not persist draft transactions locally.', storageError)
    }
  }, [draftTransactions])

  return {
    draftTransactions,
    setDraftTransactions,
    pendingTransactionDocumentsRef,
    pendingTransactionDocumentDeletesRef,
    stageTransactionDocumentChanges,
  }
}
