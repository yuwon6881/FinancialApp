import type { LedgerAccount, Transaction } from '../types'
import type { IncomeAllocations } from './incomeSplitProjection'
import { buildIncomeSplitRows } from './incomeSplitProjection'
import { accountAmount } from './accountAttribution'
import { chargeCountsSinceStatement } from './cardStatementDates'
import { financialDate } from './financialDate'
import { roundMoney } from './money'
import type { QueuedOp } from './outbox'
import { incomeAllocationsAt, incomePlanTime } from './outboxProjectionRows'
import type { IncomePlanRevision } from '../types'

function asTransaction(value: unknown, fallbackId?: string): Transaction | null {
  if (!value || typeof value !== 'object') return null
  const raw = value as Record<string, unknown>
  if (typeof (raw.id ?? fallbackId) !== 'string') return null
  if (typeof raw.ledgerCategory !== 'string' || typeof raw.amount !== 'number') return null
  const splitAccountIds = raw.splitAccountIds && typeof raw.splitAccountIds === 'object'
    ? Object.fromEntries(Object.entries(raw.splitAccountIds as Record<string, unknown>)
      .filter(([, accountId]) => typeof accountId === 'string')) as Record<string, string>
    : undefined
  return {
    id: String(raw.id ?? fallbackId),
    date: typeof raw.date === 'string' ? raw.date : '',
    postedAt: typeof raw.postedAt === 'string' ? raw.postedAt : undefined,
    description: typeof raw.description === 'string' ? raw.description : '',
    category: typeof raw.category === 'string' ? raw.category : '',
    ledgerCategory: raw.ledgerCategory,
    amount: raw.amount,
    accountId: typeof raw.accountId === 'string' ? raw.accountId : null,
    counterAccountId: typeof raw.counterAccountId === 'string' ? raw.counterAccountId : null,
    splitAccountIds,
    stabilityRecoveryTopUpAmount: typeof raw.stabilityRecoveryTopUpAmount === 'number'
      ? raw.stabilityRecoveryTopUpAmount
      : null,
    stabilityRepaymentCycles: typeof raw.stabilityRepaymentCycles === 'number'
      ? raw.stabilityRepaymentCycles
      : undefined,
    stabilityReloadIntent: raw.stabilityReloadIntent === 'Required' || raw.stabilityReloadIntent === 'NotRequired'
      ? raw.stabilityReloadIntent
      : undefined,
    isAccountBalanceAdjustment: raw.isAccountBalanceAdjustment === true,
    postsNextStatement: raw.postsNextStatement === true,
    wishlistItemId: typeof raw.wishlistItemId === 'number' ? raw.wishlistItemId : undefined,
  }
}

function addDelta(
  balances: Map<string, number>,
  transaction: Transaction,
  accounts: ReadonlyArray<LedgerAccount>,
  accountsById: ReadonlyMap<string, LedgerAccount>,
  allocations: IncomeAllocations | undefined,
  direction: 1 | -1,
  statementCharges?: Map<string, number>,
) {
  const incomeSplitRows = buildIncomeSplitRows(
    transaction,
    allocations,
  )
  const rows = incomeSplitRows.length > 0 ? incomeSplitRows : [transaction]
  for (const row of rows) {
    for (const account of accounts) {
      const delta = accountAmount(row, account, accountsById)
      balances.set(account.id, (balances.get(account.id) ?? 0) + direction * delta)
      // Mirrors CardStatementService: a charge dated after the close, or marked as posted after
      // it, belongs to the next statement.
      if (delta < 0 && statementCharges?.has(account.id)
        && chargeCountsSinceStatement(account, { date: row.date, postsNextStatement: transaction.postsNextStatement }))
        statementCharges.set(account.id, (statementCharges.get(account.id) ?? 0) - direction * delta)
    }
  }
}

function snapshotTransactions(op: QueuedOp, base: ReadonlyArray<Transaction>): Transaction[] {
  if (op.entity !== 'transaction') return []
  if (op.type === 'bulkDelete' || op.type === 'bulkRestore' || op.type === 'bulkMove') {
    return (Array.isArray(op.payload?.transactions) ? op.payload.transactions : [])
      .map(value => asTransaction(value))
      .filter((value): value is Transaction => value !== null)
  }
  const fromUndo = asTransaction(op.payload?.undoSnapshot, op.targetId)
  if (fromUndo) return [fromUndo]
  const fromBase = base.find(transaction => String(transaction.id) === op.targetId)
  return fromBase ? [fromBase] : []
}

function currentTransaction(op: QueuedOp): Transaction | null {
  if (op.entity !== 'transaction' || op.type === 'delete' || op.type === 'bulkDelete') return null
  if (op.type === 'bulkRestore') return null
  return asTransaction({ ...(op.payload ?? {}), id: op.targetId }, op.targetId)
}

/**
 * Projects queued transaction effects onto the server's cumulative account snapshot. The client
 * only has the selected-cycle ledger, so recomputing from local rows would undercount history.
 */
export function projectAccountBalances(
  accounts: ReadonlyArray<LedgerAccount>,
  activeOps: ReadonlyArray<QueuedOp>,
  baseTransactions: ReadonlyArray<Transaction> = [],
  incomeAllocations?: IncomeAllocations,
  incomePlanHistory?: ReadonlyArray<IncomePlanRevision>,
): LedgerAccount[] {
  // Reconciliation is intentionally replayed in the same chronological stream as ledger
  // mutations. A target is a final balance at the point the user confirmed the setup; applying
  // it in a separate pass would either double-count an earlier queued transaction or overwrite a
  // later one.
  const projectedAccounts = accounts.map(account => ({ ...account }))
  const accountsById = new Map(projectedAccounts.map(account => [account.id, account]))
  const balances = new Map(projectedAccounts.map(account => [account.id, account.remaining]))
  const confirmedTransactionIds = new Set(baseTransactions.map(transaction => String(transaction.id)))
  // Only cards whose statement the server has worked out; an unknown figure stays unknown.
  const statementCharges = new Map(projectedAccounts
    .filter(account => typeof account.statementDate === 'string' && typeof account.chargedSinceStatement === 'number')
    .map(account => [account.id, account.chargedSinceStatement as number]))
  const operations = activeOps
    .filter(operation =>
      operation.entity === 'transaction'
      || operation.entity === 'ledgerAccountReconcile'
      || (operation.entity === 'recurringOccurrence' && operation.type === 'settle')
      || (operation.entity === 'recurringPayment' && operation.type === 'payEarly')
      || (operation.entity === 'wishlistItem' && ['purchase', 'unpurchase', 'delete'].includes(operation.type)))
    .sort((left, right) => left.createdAt - right.createdAt)
  const projectedById = new Map<string, Transaction>()

  for (const operation of operations) {
    // A salary is split by the plan in force when it was posted: an edit keeps its original time.
    const planFor = (postedAt?: string) =>
      incomeAllocationsAt(incomeAllocations, activeOps, incomePlanTime(operation, postedAt), incomePlanHistory)
    const apply = (transaction: Transaction, direction: 1 | -1, plannedAt = transaction.postedAt) =>
      addDelta(balances, transaction, projectedAccounts, accountsById, planFor(plannedAt), direction, statementCharges)
    const addOnce = (transaction: Transaction | null) => {
      if (!transaction || confirmedTransactionIds.has(transaction.id) || projectedById.has(transaction.id)) return
      apply(transaction, 1)
      projectedById.set(transaction.id, transaction)
    }
    const findRow = (matches: (transaction: Transaction) => boolean) =>
      [...projectedById.values()].find(matches) ?? baseTransactions.find(matches)
    const takeBack = (transaction?: Transaction) => {
      if (!transaction) return
      apply(transaction, -1)
      projectedById.delete(transaction.id)
    }
    if (operation.entity === 'ledgerAccountReconcile') {
      if (operation.type !== 'add') continue
      applyReconciliation(operation, projectedAccounts, accountsById, balances)
      continue
    }
    if ((operation.entity === 'recurringOccurrence' && operation.type === 'settle')
      || (operation.entity === 'recurringPayment' && operation.type === 'payEarly')) {
      if (operation.payload?.status === 'Discarded') continue
      addOnce(asTransaction((operation.isCompleted ? operation.payload?.resultTransaction : undefined)
        ?? operation.payload?.optimisticTransaction))
      continue
    }
    if (operation.entity === 'wishlistItem') {
      if (operation.type === 'purchase') {
        const price = Math.abs(Number(operation.payload?.price ?? 0))
        const queuedAt = new Date(operation.createdAt)
        // What the balances read from it; the row shown in the Ledger is built with the other rows.
        if (price > 0) addOnce(asTransaction({
          ...operation.payload,
          date: operation.payload?.date ?? financialDate(queuedAt),
          postedAt: operation.payload?.postedAt ?? queuedAt.toISOString(),
          id: operation.payload?.purchaseTransactionId ?? `wishlist-purchase-${operation.targetId}`,
          ledgerCategory: 'Rewards',
          amount: -price,
          wishlistItemId: Number(operation.targetId),
        }))
      } else {
        const wasDeleted = operation.type === 'delete'
        const source = (wasDeleted ? operation.payload?.undoSnapshot : operation.payload) as { purchaseTransactionId?: unknown } | undefined
        const paidAs = (row: Transaction) => String(row.id) === source?.purchaseTransactionId
        takeBack((wasDeleted ? findRow(row => row.wishlistItemId != null && String(row.wishlistItemId) === operation.targetId) : undefined)
          ?? findRow(paidAs))
      }
      continue
    }
    if (operation.type === 'add') {
      addOnce(currentTransaction(operation))
      continue
    }
    if (operation.type === 'bulkAdd') {
      const rows = Array.isArray(operation.payload?.transactions) ? operation.payload.transactions : []
      for (const row of rows) {
        const transaction = asTransaction(row)
        // A failed bulk request can already have committed its first rows. Their effects are in
        // the canonical snapshot; replaying their stable IDs on retry must not add them again.
        if (transaction && !confirmedTransactionIds.has(transaction.id))
          apply(transaction, 1)
      }
      continue
    }
    if (operation.type === 'update') {
      const previousRows = snapshotTransactions(operation, baseTransactions)
      for (const previous of previousRows)
        apply(previous, -1)
      const next = currentTransaction(operation)
      // The server keeps an edited row's original posting time, and so its plan.
      if (next) apply(next, 1, previousRows[0]?.postedAt ?? next.postedAt)
      continue
    }
    if (operation.type === 'bulkMove' && statementCharges.size > 0) {
      const moves = new Map((Array.isArray(operation.payload?.moves) ? operation.payload.moves : [])
        .flatMap(move => move && typeof move === 'object' && 'id' in move && typeof move.targetDate === 'string'
          ? [[String(move.id), move.targetDate] as const] : []))
      for (const previous of snapshotTransactions(operation, baseTransactions)) {
        const date = moves.get(previous.id)
        if (!date || date === previous.date) continue
        // Changing the date leaves account balances intact but can move a charge across the close.
        apply(previous, -1)
        apply({ ...previous, date }, 1)
      }
      continue
    }
    if (operation.type === 'delete' || operation.type === 'bulkDelete') {
      for (const previous of snapshotTransactions(operation, baseTransactions))
        apply(previous, -1)
      continue
    }
    if (operation.type === 'bulkRestore') {
      for (const restored of snapshotTransactions(operation, baseTransactions))
        apply(restored, 1)
    }
  }

  return projectedAccounts.map(account => ({
    ...account,
    remaining: roundMoney(balances.get(account.id) ?? account.remaining),
    ...(statementCharges.has(account.id)
      ? { chargedSinceStatement: roundMoney(Math.max(0, statementCharges.get(account.id) ?? 0)) }
      : {}),
  }))
}

const ACCOUNT_KINDS: ReadonlyArray<LedgerAccount['kind']> = ['Bank', 'EWallet', 'Cash', 'Card', 'CreditCard', 'Other']

function applyReconciliation(
  operation: QueuedOp,
  accounts: LedgerAccount[],
  accountsById: Map<string, LedgerAccount>,
  balances: Map<string, number>,
): void {
  const raw = operation.payload?.reconciliation
  if (!raw || typeof raw !== 'object') return
  const reconciliation = raw as {
    bucket?: unknown
    targets?: unknown
  }
  if (typeof reconciliation.bucket !== 'string' || !Array.isArray(reconciliation.targets)) return

  for (const rawTarget of reconciliation.targets) {
    if (!rawTarget || typeof rawTarget !== 'object') continue
    const target = rawTarget as Record<string, unknown>
    const id = typeof target.id === 'string' && target.id.trim() ? target.id.trim() : null
    const name = typeof target.name === 'string' ? target.name : ''
    const targetBalance = typeof target.target === 'number' && Number.isFinite(target.target)
      ? roundMoney(target.target)
      : null
    if (!id || targetBalance === null || !name) continue
    const normalizedKind = ACCOUNT_KINDS.find(kind => kind === target.kind)
    let account = accounts.find(candidate => candidate.id === id)
    if (!account) {
      account = {
        ...target,
        id,
        name,
        bucket: reconciliation.bucket as LedgerAccount['bucket'],
        kind: normalizedKind ?? 'Bank',
        isArchived: target.isArchived === true,
        remaining: 0,
        createdAt: new Date(operation.createdAt).toISOString(),
        updatedAt: new Date(operation.createdAt).toISOString(),
        isPendingSync: !operation.isCompleted,
        pendingSyncOperationId: operation.isCompleted ? undefined : operation.id,
      } as unknown as LedgerAccount
      accounts.push(account)
      accountsById.set(id, account)
    } else {
      const isBalanceChanged = Math.abs(account.remaining - targetBalance) >= 0.005
      const isNameChanged = account.name !== name
      const isKindChanged = normalizedKind !== undefined && account.kind !== normalizedKind
      const isArchivedChanged = account.isArchived !== (target.isArchived === true)
      const nextKind = normalizedKind ?? account.kind
      // Mirrors the server: an absent limit keeps the stored one, and only a card keeps any limit.
      const nextCreditLimit = nextKind !== 'CreditCard'
        ? null
        : 'creditLimit' in target ? target.creditLimit as number | null : (account.creditLimit ?? null)
      const isLimitChanged = (account.creditLimit ?? null) !== nextCreditLimit
      const hasChanged = isBalanceChanged || isNameChanged || isKindChanged || isArchivedChanged || isLimitChanged

      account.name = name
      account.kind = nextKind
      account.isArchived = target.isArchived === true
      if (isLimitChanged) account.creditLimit = nextCreditLimit
      if (hasChanged) {
        account.isPendingSync = !operation.isCompleted
        account.pendingSyncOperationId = operation.isCompleted ? undefined : operation.id
      }
    }

    balances.set(id, targetBalance)
  }
}
