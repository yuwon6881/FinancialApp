import * as api from './api'
import type { CategoryFlowType, FinancialSetting, InvestmentActivity, InvestmentCashFlow, InvestmentAllocationSleeve, LedgerAccount, RecurringPayment, SavingsGoal, StabilityReloadAnswer, TaxReliefCategoryDefinition, TaxReliefSharedCap, Transaction, TransactionCategory, WishlistItem } from '../types'
import { changeDay } from './changeDay'
import { storedReloadAnswer } from './stabilityReloadAnswer'
import { settingWrites, type DispatchResult, type OutboxPayload, type QueuedOp } from './outbox'
import type { BulkTransactionMutationResult } from './api/transactionBulk'

const withoutUndoSnapshot = (payload: OutboxPayload | undefined): OutboxPayload => {
  const requestPayload = { ...(payload ?? {}) }
  delete requestPayload.undoSnapshot
  return requestPayload
}

async function dispatchBulkTransaction(op: QueuedOp): Promise<BulkTransactionMutationResult> {
  const { dispatchBulkTransaction: dispatch } = await import('./api/transactionBulk')
  return dispatch(op)
}

const saveSharedCap = async ({ type, targetId, payload }: QueuedOp, method: 'POST' | 'PATCH' | 'DELETE', seen?: unknown) => {
  const documents = await import('./api/documents')
  return documents.saveTaxReliefSharedCap(method, Number(payload?.taxYear), targetId, type === 'delete' ? undefined : {
    name: String(payload?.name),
    limit: Number(payload?.limit),
    categoryIds: payload?.categoryIds as string[],
  }, seen as TaxReliefSharedCap | undefined)
}

const settlementExtras = ({ payload }: QueuedOp): [confirmVariable?: boolean, reload?: StabilityReloadAnswer] => {
  const reload = storedReloadAnswer(payload?.optimisticTransaction)
  if (reload) return [payload?.confirmVariable ? true : undefined, reload]
  return payload?.confirmVariable ? [true] : []
}

/** `seen` is the record as this device had it when the change was made, for the server to compare. */
type Handler = (op: QueuedOp, seen: unknown) => Promise<DispatchResult>

const HANDLERS: Record<string, Handler> = {
  'transaction:bulkAdd': dispatchBulkTransaction,
  'transaction:bulkDelete': dispatchBulkTransaction,
  'transaction:bulkRestore': dispatchBulkTransaction,
  'transaction:bulkMove': dispatchBulkTransaction,
  'transaction:add': (op) => api.addTransaction({ ...(withoutUndoSnapshot(op.payload) as Partial<Transaction>), id: op.targetId } as Omit<Transaction, 'id'> & { id?: string }),
  'transaction:update': (op, seen) => api.updateTransaction(
    op.targetId,
    op.payload as unknown as Omit<Transaction, 'id'>,
    seen as Transaction | undefined,
  ),
  'transaction:delete': (op) => api.deleteTransaction(op.targetId),

  'recurringPayment:add': (op) => api.addRecurringPayment(
    { ...(op.payload as Partial<RecurringPayment>), id: op.targetId } as Omit<RecurringPayment, 'id'> & { id?: string },
    changeDay(op),
  ),
  'recurringPayment:update': (op, seen) => api.updateRecurringPayment(
    op.targetId,
    op.payload as unknown as RecurringPayment,
    seen as RecurringPayment | undefined,
    changeDay(op),
  ),
  'recurringPayment:delete': (op) => api.deleteRecurringPayment(op.targetId, changeDay(op)),
  'recurringPayment:toggle': (op) => api.toggleRecurringPayment(
    op.targetId,
    typeof op.payload?.active === 'boolean' ? op.payload.active : undefined,
    changeDay(op),
  ),
  'recurringPayment:reminder': (op) => api.updateRecurringPaymentReminder(op.targetId, {
    enabled: op.payload?.reminderEnabled === true,
    mode: (typeof op.payload?.reminderMode === 'string' ? op.payload.reminderMode : 'Once') as 'Once' | 'Daily',
    leadDays: typeof op.payload?.reminderLeadDays === 'number' ? op.payload.reminderLeadDays : 1,
  }),
  // Nothing enqueues payEarly any more -- handlePayEarly moved to recurringOccurrence:settle. This
  // stays reachable on purpose: `sanitizeQueuedOps` still accepts the type, so a queue persisted by
  // an older build replays through here. Deleting the slice would silently drop those changes.
  // Note it has no undo case, so such a replay toasts without an Undo button.
  'recurringPayment:payEarly': (op) => api.payRecurringPaymentEarly(
    op.targetId,
    typeof op.payload?.occurrenceDate === 'string' ? op.payload.occurrenceDate : '',
    typeof op.payload?.accountId === 'string' ? op.payload.accountId : undefined,
    op.id,
  ),
  'recurringOccurrence:settle': (op) => api.settleRecurringOccurrence(
    typeof op.payload?.recurringPaymentId === 'string' ? op.payload.recurringPaymentId : '',
    typeof op.payload?.occurrenceDate === 'string' ? op.payload.occurrenceDate : '',
    op.payload?.status === 'Discarded' ? 'Discarded' : 'Paid',
    typeof op.payload?.paidDate === 'string' ? op.payload.paidDate : undefined,
    typeof op.payload?.accountId === 'string' ? op.payload.accountId : undefined,
    op.id,
    op.payload?.optimisticTransaction && typeof op.payload.optimisticTransaction === 'object' && 'id' in op.payload.optimisticTransaction
      ? String(op.payload.optimisticTransaction.id)
      : undefined,
    op.payload?.optimisticTransaction && typeof op.payload.optimisticTransaction === 'object' && 'postedAt' in op.payload.optimisticTransaction
      ? String(op.payload.optimisticTransaction.postedAt)
      : undefined,
    typeof op.payload?.amount === 'number' ? op.payload.amount : undefined,
    ...settlementExtras(op),
  ),

  'wishlistItem:add': (op) => api.addWishlistItem(op.payload as Partial<WishlistItem>, op.id),
  'wishlistItem:update': (op, seen) => api.updateWishlistItem(
    Number(op.targetId),
    op.payload as unknown as WishlistItem,
    seen as WishlistItem | undefined,
    typeof op.payload?.focusReturnsTo === 'number' ? op.payload.focusReturnsTo : undefined,
  ),
  'wishlistItem:delete': (op, seen) => api.deleteWishlistItem(
    Number(op.targetId),
    (seen as WishlistItem | undefined)?.isPurchased === false,
  ),
  'wishlistItem:purchase': (op) => api.purchaseWishlistItem(
    Number(op.targetId),
    typeof op.payload?.date === 'string' ? op.payload.date : undefined,
    typeof op.payload?.purchaseTransactionId === 'string' ? op.payload.purchaseTransactionId : undefined,
    typeof op.payload?.postedAt === 'string' ? op.payload.postedAt : undefined,
    typeof op.payload?.accountId === 'string' ? op.payload.accountId : undefined,
  ),
  'wishlistItem:unpurchase': (op) => api.unpurchaseWishlistItem(Number(op.targetId)),

  // Authoring ops only. Money movement is deliberately online-only because it depends on the
  // authoritative Rewards balance and cannot be safely replayed against stale offline state.
  'savingsGoal:add': async (op) => {
    const { addSavingsGoal } = await import('./api/savingsGoals')
    return addSavingsGoal(op.payload as Partial<SavingsGoal>, op.id)
  },
  'savingsGoal:update': async (op, seen) => {
    const { updateSavingsGoal } = await import('./api/savingsGoals')
    return updateSavingsGoal(
      Number(op.targetId),
      op.payload as unknown as SavingsGoal,
      seen as SavingsGoal | undefined,
    )
  },
  'savingsGoal:delete': async (op) => {
    const { deleteSavingsGoal } = await import('./api/savingsGoals')
    return deleteSavingsGoal(Number(op.targetId))
  },
  'savingsGoal:restore': async (op) => {
    const { restoreDeletedSavingsGoal } = await import('./api/savingsGoals')
    return restoreDeletedSavingsGoal(op.payload as unknown as SavingsGoal, op.id)
  },

  'loan:add': async (op) => {
    const { addLoan } = await import('./api/loans')
    return addLoan({ ...(op.payload as Partial<import('../types').Loan>), id: op.targetId })
  },
  'loan:update': async (op, seen) => {
    const { updateLoan } = await import('./api/loans')
    return updateLoan(
      op.targetId,
      op.payload as unknown as import('../types').Loan,
      seen as import('../types').Loan | undefined,
      { reopenBill: op.payload?.reopenBill === true },
    )
  },
  'loan:delete': async (op) => {
    const { deleteLoan } = await import('./api/loans')
    return deleteLoan(op.targetId, { reopenBill: op.payload?.reopenBill === true })
  },
  'loan:advanceRepayment': async (op) => {
    const { advanceCyclesRepayment } = await import('./api/loans')
    return advanceCyclesRepayment(
      op.targetId,
      typeof op.payload?.cycles === 'number' ? op.payload.cycles : 1,
      typeof op.payload?.accountId === 'string' ? op.payload.accountId : undefined,
      op.id,
      typeof op.payload?.previewFingerprint === 'string' ? op.payload.previewFingerprint : undefined,
      typeof op.payload?.postedAt === 'string' ? op.payload.postedAt : undefined,
      storedReloadAnswer(op.payload),
    )
  },
  'loan:fullSettlement': async (op) => {
    const { fullSettlementRepayment } = await import('./api/loans')
    return fullSettlementRepayment(
      op.targetId,
      typeof op.payload?.amount === 'number' ? op.payload.amount : 0,
      typeof op.payload?.accountId === 'string' ? op.payload.accountId : undefined,
      op.id,
      typeof op.payload?.postedAt === 'string' ? op.payload.postedAt : undefined,
      storedReloadAnswer(op.payload),
    )
  },
  'loan:undoRepayment': async (op) => {
    const { undoRepaymentAction } = await import('./api/loans')
    return undoRepaymentAction(op.targetId)
  },

  'ledgerAccount:add': async (op) => {
    const { addLedgerAccount } = await import('./api/accounts')
    return addLedgerAccount({ ...(op.payload as Partial<LedgerAccount>), id: op.targetId } as import('./api/accounts').LedgerAccountMutation)
  },
  'ledgerAccount:update': async (op, seen) => {
    const { updateLedgerAccount } = await import('./api/accounts')
    return updateLedgerAccount(
      op.targetId,
      op.payload as unknown as import('./api/accounts').LedgerAccountMutation,
      seen as LedgerAccount | undefined,
    )
  },
  'ledgerAccount:delete': async (op) => {
    const { deleteLedgerAccount } = await import('./api/accounts')
    return deleteLedgerAccount(op.targetId)
  },
  'ledgerAccountReconcile:add': async (op) => {
    const { reconcileLedgerAccounts } = await import('./api/accounts')
    return reconcileLedgerAccounts(op.payload?.reconciliation as import('./api/accounts').LedgerAccountReconcileInput)
  },

  'category:add': (op) => api.addCategory({ ...(op.payload as Partial<TransactionCategory>), id: op.targetId } as Omit<TransactionCategory, 'id'> & { id?: string }),
  'category:update': (op) => api.updateCategory(op.targetId, {
    cycleLimit: typeof op.payload?.cycleLimit === 'number' ? op.payload.cycleLimit : (op.payload?.cycleLimit === null ? null : undefined),
    type: typeof op.payload?.type === 'string' ? op.payload.type as CategoryFlowType : undefined,
  }),
  'category:delete': (op) => api.deleteCategory(op.targetId, typeof op.payload?.replacementCategoryId === 'string' ? op.payload.replacementCategoryId : undefined),
  'category:cleanup': (op) => api.applyCategoryCleanup(
    Array.isArray(op.payload?.actions) ? op.payload.actions as api.CategoryCleanupAction[] : [],
  ),

  'settings:update': (op, seen) => {
    if (op.targetId === 'darkMode') return api.updateDarkMode(op.payload?.darkMode === undefined ? false : op.payload.darkMode)
    if (op.targetId === 'hideSensitive') return api.updateHideSensitive(op.payload?.hideSensitive === true)
    if (op.targetId === 'summarySeen') return api.updateSummarySeen(typeof op.payload?.cycleKey === 'string' ? op.payload.cycleKey : null)
    if (op.targetId === 'selectedPeriod') return api.selectPeriod(
      typeof op.payload?.selectedMonth === 'string' ? op.payload.selectedMonth : '',
      typeof op.payload?.selectedYear === 'number' ? op.payload.selectedYear : 0,
    )
    const budget: Record<string, unknown> = settingWrites('settings', op.payload)
    // The plan change takes effect when the user made it, so salaries queued behind it split by it.
    if (Number.isFinite(op.createdAt)) budget.effectiveAt = new Date(op.createdAt).toISOString()
    return api.updateSettings(budget as unknown as Pick<FinancialSetting, 'targetStabilityFund' | 'essentialsAlloc' | 'growthAlloc' | 'stabilityAlloc' | 'rewardsAlloc' | 'cycleDay'> & Partial<FinancialSetting> & { effectiveAt?: string }, seen ? settingWrites('settings', seen) : undefined)
  },

  'investmentAccount:add': (op) => api.createInvestmentAccount({ ...(op.payload as unknown as api.AccountMutation), id: op.targetId }),
  'investmentAccount:update': (op) => api.updateInvestmentAccount(op.targetId, op.payload as unknown as api.AccountMutation),
  'investmentAccount:delete': (op) => api.deleteInvestmentAccount(op.targetId),
  'investmentInstrument:add': (op) => api.createInvestmentInstrument({ ...(op.payload as unknown as api.InstrumentMutation), id: op.targetId }),
  'investmentInstrument:update': (op) => api.updateInvestmentInstrument(op.targetId, op.payload as unknown as api.InstrumentMutation),
  'investmentInstrument:delete': (op) => api.deleteInvestmentInstrument(op.targetId),
  'investmentActivity:add': (op) => api.createInvestmentActivity({ ...(op.payload as unknown as api.InvestmentActivityMutation), id: op.targetId }),
  'investmentActivity:update': (op, seen) => api.updateInvestmentActivity(op.targetId, op.payload as unknown as api.InvestmentActivityMutation, seen as InvestmentActivity | undefined),
  'investmentActivity:delete': (op) => api.deleteInvestmentActivity(op.targetId),
  'investmentActivity:restore': (op) => api.restoreInvestmentActivity(op.payload as unknown as api.DeletedTransactionsSnapshot),
  'investmentCashFlow:add': (op) => api.createInvestmentCashFlow({
    ...(op.payload as unknown as Parameters<typeof api.createInvestmentCashFlow>[0]),
    amount: Math.abs(Number(op.payload?.amount ?? 0)),
    id: op.targetId,
  }),
  'investmentCashFlow:update': (op, seen) => api.updateInvestmentCashFlow(op.targetId, {
    ...(op.payload as unknown as api.InvestmentCashFlowInput),
    amount: Math.abs(Number(op.payload?.amount ?? 0)),
  }, seen as InvestmentCashFlow | undefined),
  'investmentCashFlow:delete': (op) => api.deleteInvestmentCashFlow(op.targetId),
  'investmentCashFlow:restore': (op) => api.restoreInvestmentCashFlow(op.payload as unknown as InvestmentCashFlow),
  'investmentPlan:update': (op) => api.updateInvestmentPlan(withoutUndoSnapshot(op.payload) as unknown as Parameters<typeof api.updateInvestmentPlan>[0]),
  'investmentAllocation:update': (op) => api.updateInvestmentAllocationSleeve(
    op.targetId,
    typeof op.payload?.sleeve === 'string' ? op.payload.sleeve as InvestmentAllocationSleeve : undefined,
  ),
  'investmentAllocationOrder:update': (op) => api.updateInvestmentAllocationOrder(
    Array.isArray(op.payload?.instrumentIds)
      ? op.payload.instrumentIds.filter((value): value is string => typeof value === 'string')
      : [],
  ),
  'taxReliefCategory:add': async (op) => {
    const documents = await import('./api/documents')
    return documents.addTaxReliefCategory(Number(op.payload?.taxYear), { name: String(op.payload?.name ?? ''), limit: Number(op.payload?.limit), sharedCapId: op.payload?.sharedCapId as string | undefined })
  },
  'taxReliefCategory:update': async (op, seen) => {
    const documents = await import('./api/documents')
    return documents.updateTaxReliefCategory(Number(op.payload?.taxYear), op.targetId, { name: String(op.payload?.name ?? ''), limit: Number(op.payload?.limit) }, seen as TaxReliefCategoryDefinition | undefined)
  },
  'taxReliefCategory:delete': async (op) => {
    const documents = await import('./api/documents')
    return documents.deleteTaxReliefCategory(Number(op.payload?.taxYear), op.targetId)
  },
  'taxReliefSharedCap:add': op => saveSharedCap(op, 'POST'),
  'taxReliefSharedCap:update': (op, seen) => saveSharedCap(op, 'PATCH', seen),
  'taxReliefSharedCap:delete': op => saveSharedCap(op, 'DELETE'),
  'vaultDocument:update': async (op) => {
    const documents = await import('./api/documents')
    const payload = withoutUndoSnapshot(op.payload)
    return documents.updateDocument(Number(op.targetId), {
      ...('taxYear' in payload && typeof payload.taxYear === 'number' ? { taxYear: payload.taxYear } : {}),
      ...('transactionId' in payload ? { transactionId: typeof payload.transactionId === 'string' ? payload.transactionId : null } : {}),
      ...('reliefCategory' in payload ? { reliefCategory: typeof payload.reliefCategory === 'string' ? payload.reliefCategory : null } : {}),
      ...('amount' in payload ? { amount: typeof payload.amount === 'number' ? payload.amount : null } : {}),
      ...('amountCurrency' in payload && (payload.amountCurrency === 'MYR' || payload.amountCurrency === 'OTHER') ? { amountCurrency: payload.amountCurrency } : {}),
      ...('amountStatus' in payload && (payload.amountStatus === 'Confirmed' || payload.amountStatus === 'NeedsReview') ? { amountStatus: payload.amountStatus } : {}),
    })
  },
}

/**
 * `undoSnapshot` is local bookkeeping: it feeds the Undo toast (`buildUndoAction`) and is read as
 * projection input off the queued op (`loanProjection`, `accountProjection`). It must never reach
 * the wire inside a body. A nested copy of the record would ship alongside the obfuscated top-level
 * money field, putting the same amount on the wire in cleartext, and for cash flows the nested
 * `amount` keeps the sign the top level normalises away.
 *
 * Taking it off here, at the single dispatch boundary, is what makes that structural: no handler can
 * opt out by forgetting to. A handler whose endpoint compares an edit with what the device had seen
 * gets it as its own argument, for the API call to encode like the rest of the body. Only the object
 * handed to the handler is sanitised -- the queued op itself keeps the snapshot for projection.
 */
export const DISPATCH: Record<string, (op: QueuedOp) => Promise<DispatchResult>> = Object.fromEntries(
  Object.entries(HANDLERS).map(([key, handler]) => [
    key,
    (op: QueuedOp) => op.payload && 'undoSnapshot' in op.payload
      ? handler({ ...op, payload: withoutUndoSnapshot(op.payload) }, op.payload.undoSnapshot)
      : handler(op, undefined),
  ]),
)
