import type { QueuedOp } from './outboxTypes'

const sameRecord = (left: QueuedOp, right: QueuedOp) =>
  left.entity === right.entity
  && left.targetId === right.targetId
  // A relief or shared cap keeps its id from year to year.
  && (!left.entity.startsWith('taxRelief') || left.payload?.taxYear === right.payload?.taxYear)

/**
 * Whether a refused change no longer matters because a later one to the same record was saved:
 * a delete, or an edit that set everything the refused one did. Sending it after all would put the
 * older values back over the newer ones.
 */
export function isSupersededBy(refused: QueuedOp, saved: QueuedOp): boolean {
  if (!sameRecord(refused, saved) || refused.id === saved.id || refused.createdAt > saved.createdAt) return false
  if (saved.type === 'delete') return true
  return refused.type === saved.type && saved.type === 'update'
    && Object.entries(refused.payload ?? {}).every(([key, value]) => key === 'undoSnapshot' || value === undefined || saved.payload?.[key] !== undefined)
}

/** Refused changes back in the queue, each ahead of any newer change waiting for the same record. */
export function requeueRefused(queue: readonly QueuedOp[], refused: readonly QueuedOp[]): QueuedOp[] {
  const next = [...queue]
  for (const op of refused) {
    if (next.some(item => item.id === op.id)) continue
    const newer = next.findIndex(item => sameRecord(item, op) && item.createdAt >= op.createdAt)
    next.splice(newer < 0 ? next.length : newer, 0, { ...op, retryCount: 0, lastError: undefined })
  }
  return next
}

/** A new entry the server refused that can go back to the drafts, where what was wrong can be put right. */
export function canReturnToDrafts(op: QueuedOp): boolean {
  return op.entity === 'transaction' && op.type === 'add'
    && op.payload?.recurringPaymentId == null
    && op.payload?.wishlistItemId == null
    && op.payload?.savingsGoalId == null
    && op.payload?.isAccountBalanceAdjustment !== true
}
