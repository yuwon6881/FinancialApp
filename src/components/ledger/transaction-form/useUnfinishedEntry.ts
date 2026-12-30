import { useCallback, useState, type Dispatch } from 'react'
import { useFormDraft } from '../../../lib/useFormDraft'
import { getModalDraft } from '../../../lib/modalDrafts'
import type { TransactionFormAction, TransactionFormState } from './transactionFormReducer'

const STORAGE_ID = 'ledger-tx-form'

/** The typed values of a new entry, as they are kept on this device while its form is open. */
export type UnfinishedEntry = Pick<TransactionFormState,
  | 'description' | 'amount' | 'transactionType' | 'category' | 'ledgerCategory'
  | 'transferSource' | 'transferTarget' | 'date' | 'accountId' | 'counterAccountId'
  | 'splitAccountIds' | 'stabilityReloadIntent' | 'stabilityRepaymentCycles' | 'postsNextStatement'>

interface StoredEntry extends UnfinishedEntry {
  editorMode: TransactionFormState['mode']
}

const isWorthKeeping = (entry: Pick<UnfinishedEntry, 'amount' | 'description' | 'transactionType'>) =>
  // A transfer writes its own description, so only its amount shows that anyone typed.
  Boolean(entry.amount?.trim()) || (entry.transactionType !== 'transfer' && Boolean(entry.description?.trim()))

function readUnfinishedEntry(): UnfinishedEntry | null {
  const stored = getModalDraft<Partial<StoredEntry>>(STORAGE_ID)
  if (!stored?.transactionType) return null
  const { editorMode, ...entry } = stored as StoredEntry
  if (editorMode !== 'create') return null
  return isWorthKeeping(entry) ? entry : null
}

/**
 * Closing or saving the form clears what it kept, so anything still stored when a new entry opens
 * was cut off: the phone closed the app while the camera was up, or the page was reloaded. It is
 * offered on that new entry and never opened by itself.
 */
export function useUnfinishedEntry(
  state: TransactionFormState,
  dispatch: Dispatch<TransactionFormAction>,
  todayDate: string,
) {
  const [offered, setOffered] = useState<UnfinishedEntry | null>(null)
  const isBlankCreate = state.mode === 'create' && !state.captureId && !isWorthKeeping(state)
  const unfinishedEntry = state.showAddForm && isBlankCreate ? offered : null

  const { clearDraft } = useFormDraft<StoredEntry>(
    STORAGE_ID,
    // While the offer is up the stored entry is still the only copy, so the blank form leaves it be.
    state.showAddForm && !state.captureId && !unfinishedEntry,
    {
      editorMode: state.mode,
      description: state.description,
      amount: state.amount,
      transactionType: state.transactionType,
      category: state.category,
      ledgerCategory: state.ledgerCategory,
      transferSource: state.transferSource,
      transferTarget: state.transferTarget,
      date: state.date,
      accountId: state.accountId,
      counterAccountId: state.counterAccountId,
      splitAccountIds: state.splitAccountIds,
      stabilityReloadIntent: state.stabilityReloadIntent,
      stabilityRepaymentCycles: state.stabilityRepaymentCycles,
      postsNextStatement: state.postsNextStatement,
    },
    // The sheet is route-mounted: restoring on mount reopened a stale sheet on every visit.
    () => undefined,
    { restoreOnMount: false },
  )

  const offerUnfinishedEntry = useCallback(() => setOffered(readUnfinishedEntry()), [])

  const clearFormDraft = useCallback(() => {
    setOffered(null)
    clearDraft()
  }, [clearDraft])

  const resumeUnfinishedEntry = useCallback(() => {
    if (!offered) return
    dispatch({ type: 'RESUME_ENTRY', entry: offered, todayDate })
    setOffered(null)
  }, [dispatch, offered, todayDate])

  return { unfinishedEntry, offerUnfinishedEntry, resumeUnfinishedEntry, clearFormDraft }
}
