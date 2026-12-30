import { useState, useEffect, useRef, useCallback, type SetStateAction } from 'react'
import type { DraftTransaction, TransactionDocumentChanges } from '../../types'
import { sanitizeTransactions, setCachedJSON } from '../../lib/cache'
import { createFinalId } from '../../lib/outboxIds'

const STORAGE_KEY = 'draft_transactions'

/** Every draft has its Ledger id from the start, one kept from an older version of the app included. */
export function withLedgerIds(drafts: readonly DraftTransaction[]): DraftTransaction[] {
  const seen = new Set<string>()
  return drafts.flatMap(draft => {
    if (seen.has(draft.id)) return []
    seen.add(draft.id)
    return [draft.ledgerId ? draft : { ...draft, ledgerId: createFinalId('transaction') }]
  })
}

function readStoredDrafts(): DraftTransaction[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return withLedgerIds(sanitizeTransactions(stored ? JSON.parse(stored) : []))
  } catch {
    return []
  }
}

export function useDraftTransactionsState() {
  const [draftTransactions, setDraftState] = useState<DraftTransaction[]>(readStoredDrafts)
  const draftTransactionsRef = useRef(draftTransactions)

  const setDraftTransactions = useCallback((action: SetStateAction<DraftTransaction[]>) => {
    const next = typeof action === 'function' ? action(draftTransactionsRef.current) : action
    draftTransactionsRef.current = next
    setDraftState(next)
  }, [])

  const getDraftTransactions = useCallback(() => draftTransactionsRef.current, [])

  /** What this window last read or wrote, so a write that failed is never mistaken for another window's. */
  const storedRef = useRef<string | null>(localStorage.getItem(STORAGE_KEY))
  const store = useCallback((drafts: readonly DraftTransaction[]) => {
    if (!setCachedJSON(STORAGE_KEY, drafts)) return false
    storedRef.current = JSON.stringify(drafts)
    return true
  }, [])

  /** Adds drafts only once they are really on this device: with its storage full, the form stays open and says so. */
  const addDraftTransactions = useCallback((drafts: readonly DraftTransaction[]) => {
    const next = withLedgerIds([...draftTransactionsRef.current, ...drafts])
    if (!store(next)) {
      throw new Error('Could not store this transaction on the device. Free some space and try again.')
    }
    setDraftTransactions(next)
  }, [setDraftTransactions, store])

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
    if (!store(draftTransactions)) console.warn('Could not persist draft transactions locally.')
  }, [draftTransactions, store])

  // The browser tab and the home screen app are two windows over one stored queue. Each used to
  // keep the copy it opened with and write that back whole, so an old window could bring back
  // drafts already recorded in the other, or drop ones added there.
  useEffect(() => {
    const adoptStored = () => {
      const stored = localStorage.getItem(STORAGE_KEY)
      if (stored === storedRef.current) return
      storedRef.current = stored
      setDraftTransactions(readStoredDrafts())
    }
    const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) adoptStored() }
    // A window the phone had frozen hears of changes only once it is looked at again.
    const onVisible = () => { if (document.visibilityState === 'visible') adoptStored() }
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [setDraftTransactions])

  return {
    draftTransactions,
    setDraftTransactions,
    getDraftTransactions,
    addDraftTransactions,
    pendingTransactionDocumentsRef,
    pendingTransactionDocumentDeletesRef,
    stageTransactionDocumentChanges,
  }
}
