import type { ToastAction } from '../components/ui/ToastViewport'
import type { InvestmentAccount, InvestmentActivity, InvestmentCashFlow, InvestmentInstrument, LedgerAccount, Loan, RecurringPayment, SavingsGoal, TaxReliefCategoryDefinition, TaxReliefSharedCap, Transaction, TransactionCategory, VaultDocument, WishlistItem } from '../types'
import { financialDate } from './financialDate'
import { computeOccurrenceOnOrAfter, DEFAULT_REMINDER_SETTINGS } from './recurringPayments'
import { settingWrites } from './outboxSettingProjection'
import { createFinalId, createLocalNumericId, type DispatchResult, type EntityKind, type OutboxPayload, type QueuedOp } from './outbox'

/**
 * Note this union does NOT police which entities have undo support: its loosest member only
 * requires `{ id: string, name: string }`, so almost any domain record is structurally assignable
 * and a missing entity type-checks silently. `Loan` was absent here for as long as it was absent
 * from `buildUndoAction`, and `tsc` never flagged either. The switch below is the real registry --
 * adding a member here buys documentation, not enforcement.
 */
export type UndoSnapshot = (Transaction | RecurringPayment | TransactionCategory | WishlistItem | SavingsGoal | LedgerAccount | Loan | InvestmentAccount | InvestmentInstrument | InvestmentActivity | InvestmentCashFlow | TaxReliefCategoryDefinition | TaxReliefSharedCap | VaultDocument) & {
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

export type EnqueueUndo = (
  entity: EntityKind,
  type: QueuedOp['type'],
  targetId: string,
  payload?: OutboxPayload,
) => void

export type RequestSensitiveReveal = () => void

const snapshotKey = (entity: EntityKind, targetId: string) => `${entity}:${targetId}`
const toPayload = (value: object): OutboxPayload => ({ ...value })

export function snapshotForUndo(
  snapshots: Map<string, UndoSnapshot>,
  entity: EntityKind,
  targetId: string,
  value: UndoSnapshot | undefined,
): void {
  if (!value) return
  const key = snapshotKey(entity, targetId)
  if (snapshots.has(key)) return
  const clean = { ...value }
  delete clean.isPendingSync
  delete clean.isPendingDelete
  snapshots.set(key, clean)
}

/**
 * A deleted entry as the server held it, which can be newer than the copy this device had on screen.
 * The copy still answers for a salary's buckets that received nothing, which the server has no row for.
 */
function deletedTransaction(deleted: Transaction, loaded: UndoSnapshot | undefined): OutboxPayload {
  const loadedAccounts = loaded && 'splitAccountIds' in loaded ? loaded.splitAccountIds : undefined
  const splitAccountIds = deleted.splitAccountIds || loadedAccounts
    ? { ...loadedAccounts, ...deleted.splitAccountIds }
    : undefined
  return { ...loaded, ...deleted, splitAccountIds }
}

const isTransactionResult = (result: DispatchResult): result is Transaction =>
  Boolean(result && typeof result === 'object' && 'ledgerCategory' in result && 'date' in result && 'id' in result)

const isBillResult = (result: DispatchResult): result is RecurringPayment =>
  Boolean(result && typeof result === 'object' && 'frequency' in result && 'startDate' in result && 'id' in result)

const isLoanResult = (result: DispatchResult): result is Loan =>
  Boolean(result && typeof result === 'object' && 'openingPrincipal' in result && 'id' in result)

const isCommitmentResult = (result: DispatchResult): result is SavingsGoal =>
  Boolean(result && typeof result === 'object' && 'earmarkedAmount' in result && 'id' in result)

const isAccountResult = (result: DispatchResult): result is LedgerAccount =>
  Boolean(result && typeof result === 'object' && 'bucket' in result && 'kind' in result && 'id' in result)

const isRewardResult = (result: DispatchResult): result is WishlistItem =>
  Boolean(result && typeof result === 'object' && 'isPurchased' in result && 'id' in result)

/**
 * What an edit made of a record, for its Undo to send along: only what the edit changed is then
 * taken back, and something another device changed since stays.
 */
function editedState(before: UndoSnapshot, changed: OutboxPayload | undefined): OutboxPayload {
  const edited: OutboxPayload = { ...toPayload(before), ...changed }
  delete edited.undoSnapshot
  return edited
}

/** Puts back only the limit or the kind of money this edit changed, not what the other one was then. */
function categoryUndoPayload(before: TransactionCategory, changed: OutboxPayload | undefined): OutboxPayload {
  return {
    name: before.name,
    ...(changed?.type !== undefined && changed.type !== before.type ? { type: before.type } : {}),
    ...(changed?.cycleLimit !== undefined && changed.cycleLimit !== (before.cycleLimit ?? null) ? { cycleLimit: before.cycleLimit ?? null } : {}),
    undoSnapshot: editedState(before, changed),
  }
}

const DOCUMENT_AMOUNT_FIELDS = ['amount', 'amountCurrency', 'amountStatus'] as const

/**
 * Puts back only what this edit changed. A whole snapshot also carries the document's tax year,
 * category and ledger link as they were then, so undoing a corrected amount moved a document that
 * had been re-filed or re-linked since back to where it used to be.
 */
function documentUndoPayload(before: VaultDocument, changed: OutboxPayload | undefined): OutboxPayload {
  const undo: OutboxPayload = { name: before.originalFileName }
  // An amount, its currency and its status are one fact, and the server files them together.
  if (DOCUMENT_AMOUNT_FIELDS.some(field => changed?.[field] !== undefined)) {
    undo.amount = before.amount ?? null
    undo.amountCurrency = before.amountCurrency
    // The other statuses describe a reading the server made; only these two can be sent to it.
    if (before.amountStatus === 'Confirmed' || before.amountStatus === 'NeedsReview') undo.amountStatus = before.amountStatus
  }
  if (changed?.reliefCategory !== undefined) undo.reliefCategory = before.reliefCategory ?? null
  if (changed?.taxYear !== undefined) undo.taxYear = before.taxYear
  if (changed?.transactionId !== undefined) undo.transactionId = before.transactionId ?? null
  return undo
}

/**
 * Drop a captured snapshot without building an undo from it. `buildUndoAction` consumes the map on
 * the success path only, so every terminal failure has to release its own key: capture is
 * first-write-wins, and a snapshot left behind by a failed op would be handed to the *next* edit of
 * the same row, whose Undo would then revert past the edit the user actually kept.
 */
export function releaseUndoSnapshot(
  snapshots: Map<string, UndoSnapshot>,
  entity: EntityKind,
  targetId: string,
): void {
  snapshots.delete(snapshotKey(entity, targetId))
}

/**
 * Follow a server-assigned id onto the snapshot map. The queue remaps `targetId` when an add
 * resolves, and these keys are built from that same id, so without this the snapshot for an
 * in-flight edit becomes unreachable and the row silently loses its Undo.
 */
export function remapUndoSnapshotTarget(
  snapshots: Map<string, UndoSnapshot>,
  entity: EntityKind,
  fromTargetId: string,
  toTargetId: string,
): void {
  if (fromTargetId === toTargetId) return
  const from = snapshotKey(entity, fromTargetId)
  const existing = snapshots.get(from)
  if (!existing) return
  snapshots.delete(from)
  const to = snapshotKey(entity, toTargetId)
  if (!snapshots.has(to)) snapshots.set(to, existing)
}

export function buildUndoAction(
  snapshots: Map<string, UndoSnapshot>,
  op: QueuedOp,
  result: DispatchResult,
  enqueue: EnqueueUndo,
  onRequestSensitiveReveal?: RequestSensitiveReveal,
): ToastAction | undefined {
  const key = snapshotKey(op.entity, op.targetId)
  const persisted = op.payload?.undoSnapshot
  const before = snapshots.get(key) ?? (persisted && typeof persisted === 'object' && 'id' in persisted
    ? persisted as UndoSnapshot
    : undefined)
  snapshots.delete(key)
  const action = (entity: EntityKind, type: QueuedOp['type'], targetId: string, payload?: OutboxPayload): ToastAction => ({
    label: 'Undo',
    onAction: () => enqueue(entity, type, targetId, payload),
  })

  switch (`${op.entity}:${op.type}`) {
    case 'transaction:bulkAdd': {
      const rows = Array.isArray(op.payload?.transactions) ? op.payload.transactions : []
      const transactions = rows.filter((row): row is Transaction => Boolean(row && typeof row === 'object' && 'id' in row))
      return transactions.length > 0
        ? action('transaction', 'bulkDelete', String(op.targetId), { transactionIds: transactions.map(row => String(row.id)), transactions })
        : undefined
    }
    case 'transaction:bulkDelete': {
      const deleted = result && typeof result === 'object' && 'deleted' in result && Array.isArray(result.deleted)
        ? result.deleted
        : op.payload?.transactions
      if (!Array.isArray(deleted) || deleted.length === 0) return undefined
      const loaded = Array.isArray(op.payload?.transactions) ? op.payload.transactions as Transaction[] : []
      const transactions = deleted.map((row: Transaction) => deletedTransaction(row, loaded.find(item => String(item.id) === String(row.id))))
      return action('transaction', 'bulkRestore', String(op.targetId), { transactions })
    }
    case 'transaction:bulkMove': {
      const snapshots = Array.isArray(op.payload?.beforeSnapshots) ? op.payload.beforeSnapshots : []
      const moves = snapshots.flatMap(snapshot => snapshot && typeof snapshot === 'object' && 'id' in snapshot && 'date' in snapshot
        ? [{ id: String(snapshot.id), targetDate: String(snapshot.date) }]
        : [])
      // The server echoes the rows it moved, which are fresher than what we queued; fall back to
      // the original snapshots so an undo can still re-insert a parent that has left the view.
      const moved = result && typeof result === 'object' && 'moved' in result ? result.moved : []
      const rows = Array.isArray(moved) && moved.length > 0 ? moved : op.payload?.transactions
      return moves.length > 0
        ? action('transaction', 'bulkMove', String(op.targetId), {
            moves,
            beforeSnapshots: moved,
            transactions: rows,
          })
        : undefined
    }
    case 'ledgerAccountReconcile:add': {
      const undo = op.payload?.undoReconciliation
      return undo && typeof undo === 'object'
        ? action('ledgerAccountReconcile', 'add', createFinalId('ledgerAccountReconcile'), {
            name: `Undo ${op.payload?.name || 'account reconciliation'}`,
            description: 'Undo account reconciliation',
            reconciliation: undo,
          })
        : undefined
    }
    case 'recurringOccurrence:settle': {
      const transaction = result && typeof result === 'object' && 'transaction' in result
        ? result.transaction
        : undefined
      return transaction && typeof transaction === 'object' && 'id' in transaction && transaction.id != null
        ? action('transaction', 'delete', String(transaction.id), { undoSnapshot: transaction })
        : undefined
    }
    case 'taxReliefCategory:add': {
      const id = result && 'id' in result && result.id != null ? String(result.id) : String(op.targetId)
      return action('taxReliefCategory', 'delete', id, op.payload)
    }
    case 'wishlistItem:add': {
      const id = result && 'id' in result && result.id != null ? String(result.id) : String(op.targetId)
      return action('wishlistItem', 'delete', id, op.payload)
    }
    case 'savingsGoal:add': {
      // Undo has to target the server-generated int PK, not the negative local placeholder the
      // add was queued under, or the DELETE would 404.
      const id = result && 'id' in result && result.id != null ? String(result.id) : String(op.targetId)
      return action('savingsGoal', 'delete', id, op.payload)
    }
    // For a loan, the API field-scopes both bodies to the authored terms, so the restore only has to be
    // honest for the optimistic projection: `before.snapshot` is the correct pre-edit amortisation
    // state, and `isRecalculating` is stripped from every snapshot at enqueue.
    case 'transaction:delete':
      if (isTransactionResult(result)) return action('transaction', 'add', String(op.targetId), deletedTransaction(result, before))
      return before ? action('transaction', 'add', String(before.id), toPayload(before)) : undefined
    case 'recurringPayment:delete':
      if (isBillResult(result)) {
        // Deleting ends the schedule, so the server's copy no longer says when the next one was due.
        const loaded = before && 'recentBills' in before ? { recentBills: before.recentBills } : {}
        const nextDueDate = before && 'nextDueDate' in before
          ? before.nextDueDate
          : result.active ? computeOccurrenceOnOrAfter(result, financialDate()) : null
        return action('recurringPayment', 'add', String(op.targetId), { ...toPayload(result), ...loaded, nextDueDate })
      }
      return before ? action('recurringPayment', 'add', String(before.id), toPayload(before)) : undefined
    case 'loan:delete': {
      const deleted = isLoanResult(result) ? result : before
      return deleted ? action('loan', 'add', String(op.targetId), toPayload(deleted)) : undefined
    }
    case 'ledgerAccount:delete': {
      const deleted = isAccountResult(result) ? result : before
      return deleted ? action('ledgerAccount', 'add', String(op.targetId), toPayload(deleted)) : undefined
    }
    case 'investmentAccount:delete':
    case 'investmentInstrument:delete':
      return before ? action(op.entity, 'add', String(before.id), toPayload(before)) : undefined
    case 'category:delete':
      return !op.payload?.replacementCategoryId && before
        ? action('category', 'add', String(before.id), toPayload(before))
        : undefined
    case 'taxReliefCategory:delete': {
      if (!before) return undefined
      const payload = { ...toPayload(before), taxYear: op.payload?.taxYear }
      delete payload.id
      return action('taxReliefCategory', 'add', createFinalId('taxReliefCategory'), payload)
    }
    case 'wishlistItem:delete': {
      const deleted = isRewardResult(result) ? result : before
      if (!deleted) return undefined
      const payload = toPayload(deleted)
      delete payload.id
      return action('wishlistItem', 'add', String(createLocalNumericId()), payload)
    }
    case 'savingsGoal:delete': {
      // The dedicated restore endpoint preserves the deleted row's cycle tally and revalidates its
      // earmark under the server's shared-pool lock. A normal add deliberately resets that tally.
      const deleted = isCommitmentResult(result) ? result : before
      if (!deleted) return undefined
      return action('savingsGoal', 'restore', String(createLocalNumericId()), toPayload(deleted))
    }
    case 'investmentActivity:delete':
      return result && typeof result === 'object' && 'transactions' in result
        ? action('investmentActivity', 'restore', String(op.targetId), result as unknown as OutboxPayload)
        : persisted && typeof persisted === 'object'
          ? action('investmentActivity', 'restore', String(op.targetId), persisted as OutboxPayload)
          : undefined
    case 'investmentCashFlow:delete':
      return result && typeof result === 'object' && 'id' in result
        ? action('investmentCashFlow', 'restore', String(op.targetId), result as OutboxPayload)
        : persisted && typeof persisted === 'object'
          ? action('investmentCashFlow', 'restore', String(op.targetId), persisted as OutboxPayload)
        : undefined
    // Advance repayment and full settlement are server-authoritative and already reversible: the
    // server records a repayment action and owns the endpoint that reverses exactly the ledger rows
    // and occurrences it wrote. The Undo here is that endpoint, keyed by the action id the server
    // just returned -- so the toast can offer it without the client reconstructing anything. The
    // loan id travels in the payload because `targetId` is the repayment action, which is what the
    // projection needs to attribute the pending undo to its loan.
    case 'loan:advanceRepayment':
    case 'loan:fullSettlement': {
      const actionId = result && typeof result === 'object' && 'actionId' in result
        ? String((result as { actionId?: unknown }).actionId ?? '').trim()
        : ''
      if (!actionId) return undefined
      return action('loan', 'undoRepayment', actionId, {
        loanId: String(op.targetId),
        name: op.payload?.name,
      })
    }
    case 'recurringPayment:reminder':
      return before ? action('recurringPayment', 'reminder', String(op.targetId), {
        name: (before as any).name,
        reminderEnabled: (before as any).reminderEnabled === true,
        reminderMode: (before as any).reminderMode ?? DEFAULT_REMINDER_SETTINGS.mode,
        reminderLeadDays: (before as any).reminderLeadDays ?? DEFAULT_REMINDER_SETTINGS.leadDays,
        undoSnapshot: before,
      }) : undefined
    case 'taxReliefSharedCap:add':
    case 'transaction:add':
    case 'recurringPayment:add':
    case 'ledgerAccount:add':
    case 'category:add':
    case 'investmentAccount:add':
    case 'investmentInstrument:add':
    case 'investmentActivity:add':
    case 'investmentCashFlow:add':
      return action(op.entity, 'delete', String(op.targetId), op.payload)
    case 'loan:add':
      return action('loan', 'delete', String(op.targetId), {
        ...op.payload,
        ...(op.payload?.billHadNoEnd === true ? { reopenBill: true } : {}),
      })
    case 'taxReliefSharedCap:delete':
    case 'taxReliefSharedCap:update':
    case 'taxReliefCategory:update':
      return before ? action(op.entity, op.type === 'delete' ? 'add' : 'update', String(op.targetId), {
        ...toPayload(before),
        taxYear: op.payload?.taxYear,
        ...(op.type === 'update' ? { undoSnapshot: editedState(before, op.payload) } : {}),
      }) : undefined
    case 'savingsGoal:update': {
      if (!before) return undefined
      // Lowering a target releases what no longer fits. Raising it again moves no money, so the
      // Undo has to say so instead of implying the release came back with it.
      const held = result && typeof result === 'object' && 'earmarkedAmount' in result ? result.earmarkedAmount : undefined
      const released = typeof held === 'number' && 'earmarkedAmount' in before && before.earmarkedAmount - held >= 0.005
      return action('savingsGoal', 'update', String(op.targetId), {
        ...toPayload(before),
        ...(released ? { earmarkedAmount: held, leavesReleasedMoneyFree: true } : {}),
        undoSnapshot: editedState(before, op.payload),
      })
    }
    case 'transaction:update': {
      if (!before) return undefined
      const payload = toPayload(before)
      // Left out, the server keeps what the edit put back into the emergency fund.
      if (payload.ledgerCategory === 'Income') payload.stabilityRecoveryTopUpAmount ??= 0
      payload.undoSnapshot = editedState(before, op.payload)
      return action('transaction', 'update', String(op.targetId), payload)
    }
    case 'recurringPayment:update':
      return before
        ? action('recurringPayment', 'update', String(op.targetId), { ...toPayload(before), undoSnapshot: editedState(before, op.payload) })
        : undefined
    case 'loan:update': {
      if (!before) return undefined
      const leavesBill = 'recurringPaymentId' in before && op.payload?.recurringPaymentId !== undefined
        && op.payload.recurringPaymentId !== before.recurringPaymentId
      return action('loan', 'update', String(op.targetId), {
        ...toPayload(before),
        ...(leavesBill && op.payload?.billHadNoEnd === true ? { reopenBill: true } : {}),
        undoSnapshot: editedState(before, op.payload),
      })
    }
    case 'wishlistItem:update': {
      if (!before) return undefined
      const takesFocusOff = 'isPurchased' in before && !before.isActive && op.payload?.focusTakenFrom != null
      return action('wishlistItem', 'update', String(op.targetId), {
        ...toPayload(before),
        ...(takesFocusOff ? { focusReturnsTo: op.payload?.focusTakenFrom } : {}),
        undoSnapshot: editedState(before, op.payload),
      })
    }
    case 'ledgerAccount:update':
      return before
        ? action('ledgerAccount', 'update', String(op.targetId), { ...toPayload(before), undoSnapshot: editedState(before, op.payload) })
        : undefined
    case 'category:update':
      return before
        ? action('category', 'update', String(op.targetId), categoryUndoPayload(before as TransactionCategory, op.payload))
        : undefined
    case 'investmentAccount:update':
    case 'investmentInstrument:update':
      return before ? action(op.entity, 'update', String(op.targetId), toPayload(before)) : undefined
    case 'investmentActivity:update':
    case 'investmentCashFlow:update':
      return before
        ? action(op.entity, 'update', String(op.targetId), { ...toPayload(before), undoSnapshot: editedState(before, op.payload) })
        : undefined
    case 'vaultDocument:update':
      return before ? action('vaultDocument', 'update', String(op.targetId), documentUndoPayload(before as VaultDocument, op.payload)) : undefined
    case 'investmentPlan:update':
      return persisted && typeof persisted === 'object'
        ? action('investmentPlan', 'update', String(op.targetId), { ...(persisted as object) })
        : undefined
    case 'investmentAllocation:update':
      return persisted && typeof persisted === 'object'
        ? action('investmentAllocation', 'update', String(op.targetId), { ...(persisted as object) })
        : undefined
    case 'investmentAllocationOrder:update':
      return persisted && typeof persisted === 'object'
        ? action('investmentAllocationOrder', 'update', String(op.targetId), { ...(persisted as object) })
        : undefined
    case 'wishlistItem:purchase': {
      const purchase = result && 'item' in result ? result : undefined
      const id = purchase?.item?.id != null ? String(purchase.item.id) : String(op.targetId)
      const purchaseTransactionId = purchase?.item?.purchaseTransactionId || purchase?.transaction?.id
      return action('wishlistItem', 'unpurchase', id, { purchaseTransactionId, name: op.payload?.name })
    }
    case 'wishlistItem:unpurchase': {
      const restoredItem = result && typeof result === 'object' && 'name' in result && 'price' in result
        ? result as WishlistItem & { undoTransaction?: Transaction }
        : undefined
      const transaction = restoredItem?.undoTransaction
      return action('wishlistItem', 'purchase', String(op.targetId), {
        name: restoredItem?.name ?? op.payload?.name,
        price: restoredItem?.price ?? op.payload?.price,
        date: transaction?.date ?? op.payload?.date,
        postedAt: transaction?.postedAt ?? op.payload?.postedAt,
        purchaseTransactionId: transaction?.id ?? op.payload?.purchaseTransactionId,
        accountId: transaction?.accountId ?? op.payload?.accountId,
      })
    }
    case 'recurringPayment:toggle': {
      if (!op.payload || typeof op.payload.active !== 'boolean') return undefined
      const restored = before as RecurringPayment | undefined
      return action('recurringPayment', 'toggle', String(op.targetId), {
        active: !op.payload.active,
        name: op.payload.name,
        // The toggle recomputed nextDueDate, so restoring `active` alone would leave the new date
        // showing. Only send the key when we actually have the old value -- the projection applies
        // it by key presence, so an undefined would blank a date we do not know.
        ...(restored && 'nextDueDate' in restored ? { nextDueDate: restored.nextDueDate } : {}),
      })
    }
    case 'category:cleanup': {
      const undoActions = result && typeof result === 'object' && 'undoActions' in result && Array.isArray(result.undoActions)
        ? result.undoActions
        : []
      return undoActions.length > 0
        ? action('category', 'cleanup', `${op.targetId}:undo`, {
            actions: undoActions,
            description: op.payload?.description || 'AI category cleanup',
          })
        : undefined
    }
    case 'settings:update':
      if (op.targetId === 'hideSensitive' && op.payload?.hideSensitive === true) {
        // Revealing sensitive data must go through the same identity check as the
        // manual toggle. Do not silently queue the inverse privacy setting here.
        return onRequestSensitiveReveal
          ? { label: 'Undo', onAction: onRequestSensitiveReveal }
          : persisted && typeof persisted === 'object'
            ? action('settings', 'update', String(op.targetId), { ...(persisted as object) })
            : undefined
      }
      return op.targetId !== 'summarySeen' && persisted && typeof persisted === 'object'
        ? action('settings', 'update', String(op.targetId), {
            ...(persisted as object),
            // As it stands after the save, so another device's change since then is not undone too.
            ...(op.targetId === 'settings' ? { undoSnapshot: { ...(persisted as object), ...settingWrites('settings', op.payload) } } : {}),
          } as OutboxPayload)
        : undefined
    default:
      return undefined
  }
}
