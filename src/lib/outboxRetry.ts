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

/**
 * The queue after the server turned a new record down while a later change to it still waits, or
 * nothing when none does. The record was never saved, so an edit made since is part of the add, and
 * may well be what puts it right; a delete made since leaves nothing to report.
 */
export function withRefusedAddCorrected(queue: readonly QueuedOp[], add: QueuedOp): QueuedOp[] | undefined {
  if (add.type !== 'add') return undefined
  const at = queue.findIndex(op => op.id !== add.id && sameRecord(op, add))
  const later = queue[at]
  if (later?.type !== 'update' && later?.type !== 'delete') return undefined
  if (later.type === 'delete') return queue.filter(op => op !== later && op.id !== add.id)
  const payload = { ...add.payload, ...later.payload }
  delete payload.undoSnapshot
  return queue.flatMap(op => op === later ? [] : op.id === add.id ? [{ ...add, payload, wasSent: undefined }] : [op])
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
