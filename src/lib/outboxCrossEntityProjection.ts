import type { RecurringPayment } from '../types'

function projectBillHistory(bill: RecurringPayment, payload?: Record<string, unknown> | null) {
  if (!payload?.confirmVariable || typeof payload.occurrenceDate !== 'string' || typeof payload.confirmedTotal !== 'number') return {}
  const samples = Object.entries({ ...bill.recentBills, [payload.occurrenceDate]: Math.round(payload.confirmedTotal * 100) / 100 })
    .sort(([a], [b]) => b.localeCompare(a)).slice(0, 3)
  const cents = samples.reduce((sum, [, value]) => sum + Math.round(value * 100), 0)
  const estimate = bill.amountMode === 'Last' ? samples[0][1] : Math.round(cents / samples.length) / 100
  return { recentBills: Object.fromEntries(samples),
    amount: bill.amountMode === 'Manual' ? bill.amount : Math.sign(bill.amount) * estimate }
}

/**
 * What the next bill has taken once this payment is counted. A part payment adds to it and starts it
 * from its account; one that finishes the bill moves on to the next, which has taken nothing.
 */
function projectNextPaid(bill: RecurringPayment, payload: Record<string, unknown> | null | undefined, staysOpen: boolean) {
  if (payload?.occurrenceDate !== bill.nextDueDate) return {}
  if (!staysOpen) return { nextPaidAmount: undefined, nextAccountId: undefined, nextScheduledAmount: undefined }
  const row = payload?.optimisticTransaction as { amount?: unknown } | undefined
  const paid = typeof row?.amount === 'number' ? Math.abs(row.amount) : 0
  return {
    nextPaidAmount: Math.round(((bill.nextPaidAmount ?? 0) + paid) * 100) / 100,
    nextAccountId: bill.nextAccountId ?? (typeof payload?.accountId === 'string' ? payload.accountId : undefined),
    nextScheduledAmount: bill.nextScheduledAmount ?? Math.abs(bill.amount),
  }
}

import { buildAccountReconcileTransactions } from './accountReconcileTransactionProjection'
import { financialDate } from './financialDate'
import type { EntityKind, QueuedOp } from './outboxTypes'
import type { ApplyOpsOptions, ProjectionRow, ProjectionRows } from './outboxProjectionRows'

/**
 * Ops whose optimistic effect lands on a list they do not belong to -- a wishlist purchase that
 * writes a ledger row, a settled occurrence that moves a bill's next due date, a category cleanup
 * that recategorises transactions. Returning `true` means the op is fully projected and the
 * same-entity pass must not see it.
 */
export function applyCrossEntityOp<T extends ProjectionRow>(
  rows: ProjectionRows<T>,
  op: QueuedOp,
  entity: EntityKind,
  options?: ApplyOpsOptions,
): boolean {
  const targetStr = String(op.targetId)

  if (entity === 'transaction' && op.entity === 'ledgerAccount' && op.type === 'add') {
    const openingAmount = Number(op.payload?.openingAmount ?? 0)
    const bucket = typeof op.payload?.bucket === 'string' ? op.payload.bucket : ''
    if (!Number.isFinite(openingAmount) || Math.abs(openingAmount) < 0.005 || !bucket) return true
    const date = financialDate(new Date(op.createdAt))
    const visibleRange = options?.transactionDateRange
    if (visibleRange && (date < visibleRange.start || date > visibleRange.end)) return true
    const id = `${op.targetId}-opening`
    if (rows.findIndex(id) < 0) {
      const name = typeof op.payload?.name === 'string' && op.payload.name.trim() ? op.payload.name.trim() : 'Account'
      rows.rows = [{
        id,
        date,
        postedAt: new Date(op.createdAt).toISOString(),
        description: `Opening Balance — ${name}`,
        category: 'Adjustment',
        ledgerCategory: bucket,
        amount: Math.round(openingAmount * 100) / 100,
        accountId: op.targetId,
        excludeFromAutocomplete: true,
        isAccountBalanceAdjustment: true,
        stabilityReloadIntent: 'NotRequired',
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      } as unknown as T, ...rows.rows]
    }
    return true
  }

  if (entity === 'transaction' && op.entity === 'ledgerAccountReconcile' && op.type === 'add') {
    const reconciliation = op.payload?.reconciliation as {
      bucket?: string
      expectedBucketTotal?: number
      targets?: Array<{ id?: string | null; expectedCurrent?: number; target?: number; isArchived?: boolean }>
    } | undefined
    const projectedRows = buildAccountReconcileTransactions({
      operationId: op.targetId,
      createdAt: op.createdAt,
      ...reconciliation,
    })
    for (const row of projectedRows) {
      const visibleRange = options?.transactionDateRange
      if (visibleRange && (row.date < visibleRange.start || row.date > visibleRange.end)) continue
      if (rows.findIndex(row.id) < 0) {
        rows.rows = [{ ...row, isPendingSync: !op.isCompleted, pendingSyncOperationId: op.isCompleted ? undefined : op.id } as unknown as T, ...rows.rows]
      }
    }
    return true
  }

  if (entity === 'wishlistItem' && op.entity === 'transaction' && (op.type === 'add' || op.type === 'delete')) {
    const nestedSnapshot = op.payload?.undoSnapshot && typeof op.payload.undoSnapshot === 'object'
      ? op.payload.undoSnapshot as Record<string, unknown>
      : undefined
    const rawWishlistItemId = op.payload?.wishlistItemId ?? nestedSnapshot?.wishlistItemId
    const wishlistItemId = rawWishlistItemId == null ? '' : String(rawWishlistItemId)
    const existingIndex = wishlistItemId
      ? rows.findIndex(wishlistItemId)
      : -1
    if (existingIndex >= 0) {
      rows.rows[existingIndex] = op.type === 'delete'
        ? {
            ...rows.rows[existingIndex],
            isPurchased: false,
            purchasedAt: null,
            purchaseTransactionId: null,
            isPendingSync: !op.isCompleted,
            pendingSyncOperationId: op.isCompleted ? undefined : op.id,
          } as unknown as T
        : {
            ...rows.rows[existingIndex],
            isPurchased: true,
            isActive: false,
            purchasedAt: typeof op.payload?.date === 'string' ? op.payload.date : undefined,
            purchaseTransactionId: op.targetId,
            isPendingSync: !op.isCompleted,
            pendingSyncOperationId: op.isCompleted ? undefined : op.id,
          } as unknown as T
    }
    return true
  }

  if (entity === 'recurringPayment' && op.entity === 'transaction' && op.type === 'delete') {
    const snapshot = op.payload?.undoSnapshot && typeof op.payload.undoSnapshot === 'object'
      ? op.payload.undoSnapshot as Record<string, unknown>
      : op.payload as Record<string, unknown> | undefined
    const paymentId = typeof snapshot?.recurringPaymentId === 'string' ? snapshot.recurringPaymentId : ''
    const occurrenceDate = typeof snapshot?.recurringOccurrenceDate === 'string' ? snapshot.recurringOccurrenceDate : ''
    const existingIndex = paymentId ? rows.findIndex(paymentId) : -1
    if (existingIndex >= 0 && occurrenceDate) {
      const currentRow = rows.rows[existingIndex] as unknown as Partial<RecurringPayment>
      const today = financialDate()
      const currentNext = currentRow.nextDueDate ?? null
      const nextDueDate = occurrenceDate >= today
        ? (currentNext && currentNext < occurrenceDate ? currentNext : occurrenceDate)
        : currentNext
      rows.rows[existingIndex] = {
        ...rows.rows[existingIndex],
        nextDueDate,
        ...(nextDueDate !== currentNext
          ? { nextPaidAmount: undefined, nextAccountId: undefined, nextScheduledAmount: undefined }
          : currentRow.nextPaidAmount && occurrenceDate === currentNext && typeof snapshot?.amount === 'number'
            ? { nextPaidAmount: Math.max(0, Math.round((currentRow.nextPaidAmount - Math.abs(snapshot.amount)) * 100) / 100) }
            : {}),
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      } as unknown as T
    }
    return true
  }

  if (op.entity === 'recurringPayment' && op.type === 'reminder' && entity === 'recurringPayment') {
    const existingIndex = rows.findIndex(targetStr)
    if (existingIndex >= 0) {
      rows.rows[existingIndex] = {
        ...rows.rows[existingIndex],
        ...(typeof op.payload?.reminderEnabled === 'boolean' ? { reminderEnabled: op.payload.reminderEnabled } : {}),
        ...(typeof op.payload?.reminderMode === 'string' ? { reminderMode: op.payload.reminderMode } : {}),
        ...(typeof op.payload?.reminderLeadDays === 'number' ? { reminderLeadDays: op.payload.reminderLeadDays } : {}),
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      } as unknown as T
    }
    return true
  }

  if (op.entity === 'recurringPayment' && op.type === 'payEarly') {
    if (entity === 'recurringPayment') {
      const existingIndex = rows.findIndex(targetStr)
      if (existingIndex >= 0) {
        const nextDate = op.isCompleted
          ? (typeof op.payload?.nextOccurrenceDate === 'string'
            ? op.payload.nextOccurrenceDate
            : typeof op.payload?.settledOccurrenceDate === 'string' ? op.payload.settledOccurrenceDate : undefined)
          : typeof op.payload?.optimisticNextOccurrenceDate === 'string'
            ? op.payload.optimisticNextOccurrenceDate
            : undefined
        rows.rows[existingIndex] = {
          ...rows.rows[existingIndex],
          ...(nextDate ? { nextDueDate: nextDate } : {}),
          isPendingSync: !op.isCompleted,
          pendingSyncOperationId: op.isCompleted ? undefined : op.id,
        } as unknown as T
      }
    } else if (entity === 'transaction') {
      const rawTransaction = op.isCompleted ? op.payload?.resultTransaction : op.payload?.optimisticTransaction
      if (rawTransaction && typeof rawTransaction === 'object') {
        const transaction = rawTransaction as Record<string, unknown>
        const transactionId = typeof transaction.id === 'string' ? transaction.id : undefined
        const recurringPaymentId = typeof transaction.recurringPaymentId === 'string'
          ? transaction.recurringPaymentId
          : targetStr
        const occurrenceDate = typeof transaction.recurringOccurrenceDate === 'string'
          ? transaction.recurringOccurrenceDate
          : typeof op.payload?.occurrenceDate === 'string' ? op.payload.occurrenceDate : undefined
        const existingIndex = transactionId
          ? rows.findIndex(transactionId)
          : rows.rows.findIndex(item =>
          (String((item as T & { recurringPaymentId?: string | null }).recurringPaymentId) === recurringPaymentId &&
            occurrenceDate != null && (item as T & { recurringOccurrenceDate?: string | null }).recurringOccurrenceDate === occurrenceDate)
          )
        const projected = {
          ...transaction,
          ...(transactionId ? { id: transactionId } : {}),
          isPendingDelete: false,
          isPendingSync: !op.isCompleted,
          pendingSyncOperationId: op.isCompleted ? undefined : op.id,
        } as unknown as T
        if (existingIndex >= 0) rows.rows[existingIndex] = { ...rows.rows[existingIndex], ...projected }
        else rows.rows = [projected, ...rows.rows]
      }
    }
    return true
  }

  if (op.entity === 'recurringOccurrence' && op.type === 'settle') {
    if (entity === 'recurringPayment') {
      const paymentId = typeof op.payload?.recurringPaymentId === 'string' ? op.payload.recurringPaymentId : ''
      const existingIndex = rows.findIndex(paymentId)
      if (existingIndex >= 0) {
        const nextDate = op.isCompleted
          ? op.payload?.nextOccurrenceDate
          : op.payload?.optimisticNextOccurrenceDate
        const current = (rows.rows[existingIndex] as T & { nextDueDate?: string | null }).nextDueDate ?? null
        // A queued part payment carries no next date because the occurrence stays open; that means
        // "unchanged", not "no next bill", so the current due date stays until the server answers.
        const keepCurrent = !op.isCompleted && op.payload?.optimisticNextOccurrenceDate === undefined
        rows.rows[existingIndex] = {
          ...rows.rows[existingIndex],
          ...projectBillHistory(rows.rows[existingIndex] as unknown as RecurringPayment, op.payload),
          ...projectNextPaid(rows.rows[existingIndex] as unknown as RecurringPayment, op.payload, keepCurrent || nextDate === op.payload?.occurrenceDate),
          nextDueDate: keepCurrent ? current : typeof nextDate === 'string' ? nextDate : null,
          isPendingSync: !op.isCompleted,
          pendingSyncOperationId: op.isCompleted ? undefined : op.id,
        } as unknown as T
      }
    } else if (entity === 'transaction') {
      const rawTransaction = op.isCompleted ? op.payload?.resultTransaction : op.payload?.optimisticTransaction
      if (rawTransaction && typeof rawTransaction === 'object') {
        const transaction = rawTransaction as Record<string, unknown>
        const transactionId = typeof transaction.id === 'string' ? transaction.id : `tx-${op.id}`
        const existingIndex = rows.findIndex(transactionId)
        const projected = {
          ...transaction,
          id: transactionId,
          isPendingDelete: false,
          isPendingSync: !op.isCompleted,
          pendingSyncOperationId: op.isCompleted ? undefined : op.id,
        } as unknown as T
        if (existingIndex >= 0) rows.rows[existingIndex] = { ...rows.rows[existingIndex], ...projected }
        else rows.rows = [projected, ...rows.rows]
      }
    }
    return true
  }

  if (op.entity === 'category' && op.type === 'cleanup') {
    const rawActions = Array.isArray(op.payload?.actions) ? op.payload.actions : []
    const actions = rawActions.filter((value): value is Record<string, unknown> => Boolean(value && typeof value === 'object'))
    if (entity === 'category') {
      for (const action of actions) {
        const actionType = typeof action.type === 'string' ? action.type : ''
        const categories = Array.isArray(action.categories)
          ? action.categories.filter((value): value is string => typeof value === 'string')
          : []
        const sourceNames = new Set(categories.map(name => name.trim().toLowerCase()).filter(Boolean))
        if (actionType === 'add' && typeof action.newCategoryName === 'string' && action.newCategoryName.trim()) {
          const name = action.newCategoryName.trim()
          const categoryId = typeof action.categoryId === 'string' && action.categoryId ? action.categoryId : `${op.targetId}:${name}`
          const existingIndex = rows.rows.findIndex(item => {
            const itemName = (item as T & { name?: string }).name
            return String(item.id) === categoryId || (typeof itemName === 'string' && itemName.toLowerCase() === name.toLowerCase())
          })
          const projected = {
            ...(existingIndex >= 0 ? rows.rows[existingIndex] : {}),
            id: categoryId,
            name,
            ...(typeof action.categoryType === 'string' ? { type: action.categoryType } : {}),
            cycleLimit: typeof action.cycleLimit === 'number' ? action.cycleLimit
              : existingIndex >= 0 ? (rows.rows[existingIndex] as T & { cycleLimit?: number | null }).cycleLimit ?? null : null,
            isPendingSync: !op.isCompleted,
            isPendingDelete: false,
          } as unknown as T
          if (existingIndex >= 0) rows.rows[existingIndex] = projected
          else rows.rows = [projected, ...rows.rows]
        } else if (sourceNames.size > 0 && (actionType === 'delete' || actionType === 'deleteByName' || actionType === 'merge')) {
          rows.rows = op.isCompleted
            ? rows.rows.filter(item => {
                const itemName = (item as T & { name?: string }).name
                return !(typeof itemName === 'string' && sourceNames.has(itemName.trim().toLowerCase()))
              })
            : rows.rows.map(item => {
              const itemName = (item as T & { name?: string }).name
              return typeof itemName === 'string' && sourceNames.has(itemName.trim().toLowerCase())
              ? { ...item, isPendingDelete: true, isPendingSync: true, pendingSyncOperationId: op.id } as unknown as T
              : item
            })
        }
      }
    } else if (entity === 'transaction' || entity === 'recurringPayment') {
      for (const action of actions) {
        const actionType = typeof action.type === 'string' ? action.type : ''
        const targetCategory = typeof action.targetCategory === 'string' ? action.targetCategory : ''
        if ((actionType === 'merge' || actionType === 'restoreTransactions' || actionType === 'restoreRecurringPayments') && targetCategory) {
          const rawIds = actionType === 'restoreTransactions'
            ? action.transactionIds
            : actionType === 'restoreRecurringPayments' ? action.recurringPaymentIds : undefined
          const ids = new Set(Array.isArray(rawIds)
            ? rawIds.filter((value): value is string => typeof value === 'string')
            : [])
          const sourceNames = new Set((Array.isArray(action.categories) ? action.categories : [])
            .filter((value): value is string => typeof value === 'string')
            .map(value => value.trim().toLowerCase()))
          rows.rows = rows.rows.map(item => {
            const itemId = String(item.id)
            const itemCategory = (item as T & { category?: string }).category
            const matches = actionType === 'merge'
              ? typeof itemCategory === 'string' && sourceNames.has(itemCategory.trim().toLowerCase())
              : ids.has(itemId)
            return matches
              ? { ...item, category: targetCategory, isPendingSync: !op.isCompleted, pendingSyncOperationId: op.isCompleted ? undefined : op.id } as unknown as T
              : item
          })
        }
      }
    }
    return true
  }

  if (op.entity === 'category' && op.type === 'delete' && (entity === 'transaction' || entity === 'recurringPayment')) {
    // The API moves both ledger transactions and recurring payments to the selected replacement
    // category in the same request. Keep those dependent records visibly pending too.
    const sourceName = typeof op.payload?.name === 'string' ? op.payload.name.trim().toLowerCase() : ''
    const replacementName = typeof op.payload?.replacementCategoryName === 'string'
      ? op.payload.replacementCategoryName
      : ''
    if (sourceName && replacementName) {
      rows.rows = rows.rows.map(item => {
        const category = (item as T & { category?: string }).category
        return typeof category === 'string' && category.trim().toLowerCase() === sourceName
          ? { ...item, category: replacementName, isPendingSync: !op.isCompleted, pendingSyncOperationId: op.isCompleted ? undefined : op.id }
          : item
      })
    }
    return true
  }

  return false
}
