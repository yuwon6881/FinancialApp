import { useEffect } from 'react'
import type { DraftTransaction, Transaction } from '../../types'
import type { QueuedOp } from '../../lib/outboxTypes'

interface RecordedDraftCleanupOptions {
  username: string
  draftTransactions: readonly DraftTransaction[]
  allTransactions: readonly Transaction[]
  queuedOps: readonly QueuedOp[]
  setDraftTransactions: (update: (previous: DraftTransaction[]) => DraftTransaction[]) => void
}

/**
 * Confirming the queue first stores each entry for sending and then takes its draft away. An app
 * closed between the two, or a second window that still shows the old queue, left the draft behind
 * looking unrecorded. Its Ledger id says otherwise, so it goes as soon as that id is seen.
 */
export function useRecordedDraftCleanup({
  username, draftTransactions, allTransactions, queuedOps, setDraftTransactions,
}: RecordedDraftCleanupOptions) {
  useEffect(() => {
    if (draftTransactions.length === 0) return
    const recorded = new Set<string>(allTransactions.map(transaction => transaction.id))
    for (const op of queuedOps) {
      if (op.entity === 'transaction' && op.type === 'add') recorded.add(op.targetId)
    }
    const left = draftTransactions.filter(draft => draft.ledgerId && recorded.has(draft.ledgerId)).map(draft => draft.id)
    if (left.length === 0) return
    setDraftTransactions(previous => previous.filter(draft => !left.includes(draft.id)))
    void import('../../lib/draftTransactionDocuments')
      .then(({ deleteDraftTransactionDocumentChanges }) =>
        Promise.all(left.map(id => deleteDraftTransactionDocumentChanges(username, id))))
      .catch(() => undefined)
  }, [allTransactions, draftTransactions, queuedOps, setDraftTransactions, username])
}
