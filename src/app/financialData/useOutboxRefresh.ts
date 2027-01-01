import type { QueuedOp } from '../../lib/outbox'
import * as api from '../../lib/api'
import { CACHE_KEYS, setCachedJSON } from '../../lib/cache'
import { reconcileInvestmentViews } from '../../lib/investmentSync'
import type { ToastAction, ToastTone } from '../../components/ui/ToastViewport'
import type {
  TransactionCategory,
  WishlistItem,
  SavingsGoal,
  RecurringPayment,
  LedgerAccount,
  TransactionDocumentChanges,
} from '../../types'
import { queuedTransactionDeleteCoversTarget } from './financialDataTypes'
import type { useLoanData } from './useLoanData'
import type { RefreshHintSummary, RefreshSlice } from '../../lib/refreshSlices'

export interface UseOutboxRefreshOptions {
  pendingTransactionDocumentsRef: React.MutableRefObject<Map<string, TransactionDocumentChanges>>
  pendingTransactionDocumentDeletesRef: React.MutableRefObject<Map<string, number[]>>
  showToast: (message: string, title?: string, tone?: ToastTone, action?: ToastAction) => void
  getPendingOps: () => QueuedOp[]
  setError: React.Dispatch<React.SetStateAction<string | null>>
  isServerAwakeRef: React.MutableRefObject<boolean>
  setWishlist: React.Dispatch<React.SetStateAction<WishlistItem[]>>
  setSavingsGoals: React.Dispatch<React.SetStateAction<SavingsGoal[]>>
  loanData: ReturnType<typeof useLoanData>
  setRecurringPayments: React.Dispatch<React.SetStateAction<RecurringPayment[]>>
  setAccounts: React.Dispatch<React.SetStateAction<LedgerAccount[]>>
  setCategoriesList: React.Dispatch<React.SetStateAction<TransactionCategory[]>>
  loadAll: (
    month?: string,
    year?: number,
    isBackground?: boolean,
    rethrowOnError?: boolean,
    shouldCommit?: () => boolean,
    refreshSlices?: readonly RefreshSlice[],
  ) => Promise<void>
  selectedMonth: string
  selectedYear: number
  unconfirmedSettingWritesRef: React.MutableRefObject<Map<string, unknown>>
  /**
   * The signed-in account. Attachment changes waiting on a queued add are also kept in IndexedDB
   * under this owner, so a reload before the add syncs does not lose them.
   */
  documentOwner?: string
}

export function createOutboxRefreshHandler(options: UseOutboxRefreshOptions) {
  const {
    pendingTransactionDocumentsRef,
    pendingTransactionDocumentDeletesRef,
    showToast,
    getPendingOps,
    setError,
    isServerAwakeRef,
    setWishlist,
    setSavingsGoals,
    loanData,
    setRecurringPayments,
    setAccounts,
    setCategoriesList,
    loadAll,
    selectedMonth,
    selectedYear,
    unconfirmedSettingWritesRef,
    documentOwner,
  } = options

  const awaitDocumentReconciliation = async () => {
    const reconciliations: Promise<void>[] = []
    window.dispatchEvent(new CustomEvent('documents-sync', {
      detail: {
        acknowledge: (work: Promise<void>) => { reconciliations.push(work) },
      },
    }))
    await Promise.all(reconciliations)
  }

  return async (
    successfulOps: ReadonlyArray<{ op: QueuedOp }>,
    refreshHints?: RefreshHintSummary,
  ) => {
    const ops = successfulOps.map(({ op }) => op)
    let documentsNeedRefresh = false
    const transactionOps = ops.filter(op => op.entity === 'transaction')
    if (transactionOps.length > 0) {
      try {
        // Lazy: this runs on the app's critical path, and nothing in it is needed before a sync.
        const { syncTransactionDocuments } = await import('../../lib/transactionDocumentSync')
        documentsNeedRefresh = await syncTransactionDocuments(transactionOps, {
          staged: pendingTransactionDocumentsRef.current,
          deletes: pendingTransactionDocumentDeletesRef.current,
          owner: documentOwner,
          isBeingDeleted: targetId => getPendingOps().some(pending => queuedTransactionDeleteCoversTarget(pending, targetId)),
          showToast,
        })
      } catch (error) {
        // The ledger still has to refresh. What was staged stays staged.
        console.warn('Transaction documents could not be processed', error)
      }
    }

    const reconcileOnDemandAfterFullBootstrap = async (hints?: RefreshHintSummary) => {
      if (loanData.hasLoadedFromServer
        && (hints?.slices.includes('loans')
          || ops.some(op => op.entity === 'loan' || op.entity === 'transaction' || op.entity === 'recurringPayment' || op.entity === 'recurringOccurrence'))) {
        await loanData.refresh()
      }
      if (hints?.slices.includes('investments') || ops.some(op => op.entity.startsWith('investment'))) {
        await reconcileInvestmentViews(ops.map(op => op.id))
      }
      if (documentsNeedRefresh
        || hints?.slices.includes('documents')
        || ops.some(op => op.entity === 'vaultDocument' || op.entity.startsWith('taxRelief'))) {
        await awaitDocumentReconciliation()
      }
    }

    // Until the initial full bootstrap has completed, a partial refresh or single-entity fast path
    // would abort startup bootstrap, mark the server awake, and leave every other slice unloaded.
    const needsInitialBootstrap = !isServerAwakeRef.current

    // The collector is the compatibility boundary. A batch with valid server hints gets one
    // partial bootstrap request; missing, malformed, unknown, or conservative `all` metadata uses
    // the existing full bootstrap fallback. This must run before the legacy entity fast paths so a
    // valid multi-slice response cannot be reduced to one store refresh.
    if (refreshHints !== undefined) {
      const partialSlices = !needsInitialBootstrap && refreshHints.seen && !refreshHints.requiresFull
        ? [...refreshHints.slices]
        : []
      // Attached-document uploads/deletes are performed after the transaction mutation has
      // succeeded, so their response headers are not present in the snapshot received from the
      // outbox collector. Include the authoritative Vault slice explicitly.
      if (!needsInitialBootstrap && documentsNeedRefresh && !refreshHints.requiresFull && !partialSlices.includes('documents')) {
        partialSlices.push('documents')
      }
      if (!needsInitialBootstrap && refreshHints.seen && !refreshHints.requiresFull && partialSlices.length === 0) {
        unconfirmedSettingWritesRef.current.clear()
        setError(null)
        isServerAwakeRef.current = true
        return
      }
      await loadAll(
        selectedMonth || undefined,
        selectedYear || undefined,
        true,
        true,
        undefined,
        partialSlices.length > 0 ? partialSlices : undefined,
      )
      if (partialSlices.length === 0) {
        await reconcileOnDemandAfterFullBootstrap(refreshHints)
      }
      unconfirmedSettingWritesRef.current.clear()
      setError(null)
      isServerAwakeRef.current = true
      return
    }

    if (!needsInitialBootstrap) {
      const onlyInvestments = ops.length > 0 && ops.every(op => op.entity.startsWith('investment'))
      if (onlyInvestments) {
        await reconcileInvestmentViews(ops.map(op => op.id))
        setError(null)
        isServerAwakeRef.current = true
        return
      }
      // NOTE: `delete` is intentionally excluded from this wishlist-only fast path.
      // Deleting a *purchased* wishlist item cascade-deletes its linked ledger
      // transaction on the backend (see WishlistService.DeleteWishlistItemAsync),
      // which also shifts dashboard/cycle balances. Refetching only the wishlist
      // would leave that deleted transaction lingering in FE state/cache until a
      // full reload (e.g. undoing a fast add-then-purchase). Route deletes through
      // the full reconcile below instead.
      const onlyWishlistCrud = ops.length > 0 && ops.every(op =>
        op.entity === 'wishlistItem'
        && (op.type === 'add' || op.type === 'update')
      )
      if (onlyWishlistCrud) {
        const wishes = await api.fetchWishlist()
        setWishlist(wishes)
        setCachedJSON(CACHE_KEYS.wishlist, wishes)
        setError(null)
        isServerAwakeRef.current = true
        return
      }

      // Savings goal authoring is ledger-neutral: an earmark is a claim on Rewards money that
      // already exists, so no transaction, dashboard figure or cycle balance can shift. Unlike the
      // wishlist fast path above, `delete` is safe to include here for the same reason — deleting a
      // goal only releases its claim.
      const onlySavingsGoalCrud = ops.length > 0 && ops.every(op =>
        op.entity === 'savingsGoal'
        && (op.type === 'add' || op.type === 'update' || op.type === 'delete')
      )
      if (onlySavingsGoalCrud) {
        const { fetchSavingsGoals } = await import('../../lib/api/savingsGoals')
        const goals = await fetchSavingsGoals()
        setSavingsGoals(goals)
        setCachedJSON(CACHE_KEYS.savingsGoals, goals)
        setError(null)
        isServerAwakeRef.current = true
        return
      }

      // Loan terms are ledger-neutral. Their read model replays the full history returned by the
      // endpoint, so a CRUD-only drain does not need to reload the dashboard or cycle slice.
      const onlyLoanCrud = ops.length > 0 && ops.every(op =>
        op.entity === 'loan' && (op.type === 'add' || op.type === 'update' || op.type === 'delete')
      )
      if (onlyLoanCrud) {
        await loanData.refresh()
        const refreshedPayments = await api.fetchRecurringPayments()
        setRecurringPayments(refreshedPayments)
        setCachedJSON(CACHE_KEYS.recurringPayments, refreshedPayments)
        setError(null)
        isServerAwakeRef.current = true
        return
      }

      const onlyLedgerAccountCrud = ops.length > 0 && ops.every(op =>
        op.entity === 'ledgerAccount' && (op.type === 'add' || op.type === 'update' || op.type === 'delete'))
      const accountOpeningChanges = ops.some(op =>
        op.entity === 'ledgerAccount' && op.type === 'add' && Number(op.payload?.openingAmount ?? 0) !== 0)
      if (onlyLedgerAccountCrud && !accountOpeningChanges) {
        const { fetchLedgerAccounts } = await import('../../lib/api/accounts')
        const refreshedAccounts = await fetchLedgerAccounts()
        setAccounts(refreshedAccounts)
        setCachedJSON(CACHE_KEYS.accounts, refreshedAccounts)
        setError(null)
        isServerAwakeRef.current = true
        return
      }

      const onlyCategoryAdds = ops.length > 0 && ops.every(op =>
        op.entity === 'category' && op.type === 'add'
      )
      if (onlyCategoryAdds) {
        const categories = await api.fetchCategories()
        setCategoriesList(categories)
        setCachedJSON(CACHE_KEYS.categories, categories)
        setError(null)
        isServerAwakeRef.current = true
        return
      }
    }

    // Transactions, recurring payments, purchases, category deletion, and
    // full settings updates can affect multiple derived dashboard values.
    // Reconcile those together and propagate any failure so completed
    // optimistic operations remain projected until a later successful fetch.
    // A defined hint summary returned through the compatibility branch above. Reaching this
    // legacy fallback therefore proves the server supplied no usable refresh metadata.
    await loadAll(
      selectedMonth || undefined,
      selectedYear || undefined,
      true,
      true,
      undefined,
      undefined,
    )
    await reconcileOnDemandAfterFullBootstrap()
    unconfirmedSettingWritesRef.current.clear()
    setError(null)
    isServerAwakeRef.current = true
  }
}
