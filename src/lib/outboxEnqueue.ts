import type { EntityKind, OpType, OutboxPayload, QueuedOp } from './outboxTypes'
import { getOptimisticTransactionPostedAt } from './outboxTypes'
import { createOpId } from './outboxIds'
import { changesMadeOn, needsSomethingAddedAfter } from './outboxDependents'
import { settledTransactionId } from './skippedBills'

/**
 * Keep the first `undoSnapshot` when a follow-up mutation collapses into an already-queued op.
 * Undo has to return the row to the state before the user's first offline edit; a later edit's
 * snapshot is an intermediate state they never asked to keep. The `reminder` branch below has
 * always done this -- `update` and `toggle` did not, so repeated offline edits walked the snapshot
 * forward and Undo became a no-op.
 */
const withFirstUndoSnapshot = (
  merged: OutboxPayload,
  existing: OutboxPayload | undefined,
  incoming: OutboxPayload | undefined,
): OutboxPayload => {
  const first = existing?.undoSnapshot ?? incoming?.undoSnapshot
  if (first === undefined) return withoutUndoSnapshot(merged)
  return { ...merged, undoSnapshot: first }
}

/**
 * An unsent add has no "before" state -- undoing it is a delete, not a restore -- so a snapshot
 * merged in from a follow-up edit is dead weight in the cached queue.
 */
const withoutUndoSnapshot = (merged: OutboxPayload): OutboxPayload => {
  const next = { ...merged }
  delete next.undoSnapshot
  return next
}

/**
 * What the edits a delete takes the place of had made of the record. The server never sees them, so
 * the row it answers the delete with is older than what was on screen, and Undo needs both.
 */
const unsentEdit = (dropped: QueuedOp[]): { unsentEdit?: { from: unknown; to: unknown } } => {
  const edits = dropped.filter(op => (op.type === 'update' || op.type === 'toggle') && op.payload?.undoSnapshot)
  const from = edits[0]?.payload?.undoSnapshot
  if (!from || typeof from !== 'object') return {}
  return { unsentEdit: { from, to: withoutUndoSnapshot(Object.assign({}, from, ...edits.map(op => op.payload)) as OutboxPayload) } }
}

/**
 * Strip optimistic projection markers off a persisted snapshot. Callers hand us the row straight
 * out of `applyOpsToList`, which stamps these flags, and a snapshot is a *server* state: restoring
 * one after a reload would otherwise send `isPendingSync: true` back to the API. Cleaning here
 * rather than at each enqueue site keeps it true for every entity, present and future.
 *
 * Only the markers go. Projection reads this field as input (see `loanProjection`,
 * `accountProjection`), and both depend on the money and identity fields, which are untouched.
 */
const cleanEnqueuedUndoSnapshot = (payload: OutboxPayload | undefined): OutboxPayload | undefined => {
  const snapshot = payload?.undoSnapshot
  if (!payload || !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) return payload
  const cleaned = { ...(snapshot as Record<string, unknown>) }
  delete cleaned.isPendingSync
  delete cleaned.isPendingDelete
  delete cleaned.pendingSyncOperationId
  delete cleaned.isRecalculating
  return { ...payload, undoSnapshot: cleaned as OutboxPayload['undoSnapshot'] }
}

export function enqueue(
  queue: QueuedOp[],
  entity: EntityKind,
  type: OpType,
  targetId: string,
  rawPayload?: OutboxPayload,
  isUndo?: boolean,
  activeSyncOpIds?: ReadonlySet<string>
): QueuedOp[] {
  const targetIdStr = String(targetId)
  const createdAt = Date.now()
  // Cleaned once, up front, so every branch below (and the op we queue) carries a snapshot free of
  // optimistic markers.
  const payload = cleanEnqueuedUndoSnapshot(rawPayload)
  const timestampedPayload = entity === 'transaction' && type === 'add' && !payload?.postedAt
    ? { ...payload, postedAt: getOptimisticTransactionPostedAt(createdAt) }
    : (entity === 'investmentActivity' || entity === 'investmentCashFlow') && type === 'add' && !payload?.createdAt
      ? { ...payload, createdAt: getOptimisticTransactionPostedAt(createdAt) }
      : payload
  const newOp: QueuedOp = {
    id: createOpId(),
    entity,
    type,
    targetId: targetIdStr,
    payload: timestampedPayload,
    createdAt,
    retryCount: 0,
    isUndo
  }

  // A relief or shared cap keeps its id from year to year, so the id alone names one row per tax year.
  // Matched without the year, an edit to 2025's limit was merged into the one still waiting for
  // 2026, and whichever was typed second replaced the first.
  const sameTarget = (op: QueuedOp) => op.entity === entity && op.targetId === targetIdStr
    && (!entity.startsWith('taxRelief') || op.payload?.taxYear === payload?.taxYear)
  const queuedAdd = queue.find(op => sameTarget(op) && op.type === 'add')
  const queuedAddNotInFlight = queuedAdd !== undefined && !activeSyncOpIds?.has(queuedAdd.id)
  // An add whose answer got lost may be saved already. The server answers a repeat with the row it
  // has, so a correction merged into it was dropped, and a delete that only cleared the queue let
  // the entry come back. Both go out after it instead, as they do while it is on its way.
  const addStaysHere = queuedAddNotInFlight && !queuedAdd.wasSent
  const queuedGoalRestore = entity === 'savingsGoal'
    ? queue.find(op => sameTarget(op) && op.type === 'restore')
    : undefined

  const queuedDelete = queue.find(op => sameTarget(op) && op.type === 'delete')
  const hasQueuedDelete = queuedDelete !== undefined

  // A bill's payments wait in the same queue under their own name, as do the entries on an account,
  // the trades of a holding and the corrected balances. One is recorded against the record as it
  // stands when its turn comes, so a later change to the record may not be moved ahead of it: a new
  // due date sent first made the payment one for a day the bill no longer falls on.
  const madeOnThis = type === 'delete' || type === 'update' || type === 'toggle' ? changesMadeOn(queue, entity, targetIdStr) : []
  const usedSince = (op: QueuedOp) => madeOnThis.some(change => queue.indexOf(change) > queue.indexOf(op))

  if (type === 'delete') {
    if (hasQueuedDelete) {
      // Already queued for deletion: collapse the duplicate so we never fire a
      // second DELETE at a row the first one already removed (would 404).
      return queue
    }
    // Undoing a skip the server has not heard of: neither has anything to tell it.
    const unsentSkip = entity === 'transaction' && queue.find(op => op.entity === 'recurringOccurrence' && op.type === 'settle'
      && op.payload?.status === 'Discarded' && settledTransactionId(op.payload) === targetIdStr)
    if (unsentSkip && !unsentSkip.wasSent && !activeSyncOpIds?.has(unsentSkip.id)) {
      return queue.filter(op => op !== unsentSkip)
    }
    // Money already paid towards an unsent bill stays in the Ledger, as it does for any deleted bill,
    // and only the bill can bring it there. So the bill is still sent, and deleted right after. The
    // same goes for an account or a category that entries wait on: the server then answers as it
    // does for any other that is in use.
    const madeSinceAdded = queuedAdd ? madeOnThis.filter(op => queue.indexOf(op) > queue.indexOf(queuedAdd)) : []
    const isUsed = madeSinceAdded.some(op => op.payload?.status !== 'Discarded')
    if (!isUsed && (addStaysHere || queuedGoalRestore && !queuedGoalRestore.wasSent && !activeSyncOpIds?.has(queuedGoalRestore.id))) {
      // Delete against a target with an unsent add: drop every op for that target. Historical
      // ledger transactions are independent records, including rows linked to recurring payments.
      return queue.filter(op => !sameTarget(op) && !madeSinceAdded.includes(op))
    } else {
      // Delete against existing entity: drop queued update/toggle/purchase/unpurchase (not in-flight) for that target & append delete
      const dropped = queue.filter(op => sameTarget(op) && (op.type === 'update' && !usedSince(op) || op.type === 'toggle' || op.type === 'purchase' || op.type === 'unpurchase') && !activeSyncOpIds?.has(op.id))
      return [
        ...queue.filter(op => !dropped.includes(op)),
        { ...newOp, payload: newOp.payload && { ...newOp.payload, ...unsentEdit(dropped) } },
      ]
    }
  }

  // A record already queued for deletion can't be meaningfully mutated further:
  // any update/toggle/purchase would replay against a row the delete removes.
  // Drop it (delete wins) rather than queue an op destined to 404.
  if (hasQueuedDelete && (type === 'update' || type === 'toggle' || type === 'purchase' || type === 'unpurchase')) {
    return queue
  }

  if (type === 'update') {
    const canTake = (op: QueuedOp) => !usedSince(op) && !needsSomethingAddedAfter(queue, op, payload)
    if (addStaysHere && canTake(queuedAdd)) {
      // Update against an unsent add: merge into the add op's payload
      return queue.map(op => {
        if (sameTarget(op) && op.type === 'add') {
          return {
            ...op,
            payload: withoutUndoSnapshot({ ...op.payload, ...payload })
          }
        }
        return op
      })
    } else {
      // Update against existing entity: replace existing queued update payload or append
      const existingUpdateIndex = queue.findIndex(op => sameTarget(op) && op.type === 'update' && !activeSyncOpIds?.has(op.id) && canTake(op))
      if (existingUpdateIndex >= 0) {
        const next = [...queue]
        const existingPayload = next[existingUpdateIndex].payload
        next[existingUpdateIndex] = {
          ...next[existingUpdateIndex],
          payload: withFirstUndoSnapshot({ ...existingPayload, ...payload }, existingPayload, payload)
        }
        return next
      }
      return [...queue, newOp]
    }
  }

  if (type === 'toggle') {
    // payload carries the desired absolute { active } state (mirrors 'update'),
    // so replaying this op against a stale or freshly-refetched base list is idempotent.
    if (addStaysHere && !queue.some(op => sameTarget(op) && op.type === 'update')) {
      // Toggle against an unsent add: set active in place on add payload
      return queue.map(op => {
        if (sameTarget(op) && op.type === 'add') {
          const nextActive = payload && typeof payload.active === 'boolean' ? payload.active : op.payload?.active !== true
          return {
            ...op,
            payload: {
              ...op.payload,
              active: nextActive,
              ...(payload && 'nextDueDate' in payload ? { nextDueDate: payload.nextDueDate } : {}),
              ...(payload && 'trackedFrom' in payload ? { trackedFrom: payload.trackedFrom } : {}),
            },
          }
        }
        return op
      })
    } else {
      // Toggle against an existing entity: replace the queued toggle, or append. The payload is the
      // absolute desired state, so the newer one takes over -- but at the end of the queue: left in
      // the older one's place, an edit queued between the two put the older state back after it.
      const existingToggle = queue.find(op => sameTarget(op) && op.type === 'toggle' && !activeSyncOpIds?.has(op.id))
      if (!existingToggle) return [...queue, newOp]
      return [
        ...queue.filter(op => op !== existingToggle),
        // The first snapshot still has to survive for Undo.
        { ...newOp, payload: withFirstUndoSnapshot({ ...payload }, existingToggle.payload, payload) },
      ]
    }
  }

  if (type === 'add') {
    if (hasQueuedDelete) {
      // A queued delete + a re-add of the same id cancel out (e.g. undoing a
      // not-yet-synced delete). Once the delete has left the device it may have
      // already removed the row server-side, so the re-add must go out after it.
      const deleteNotInFlight = queuedDelete !== undefined && !queuedDelete.wasSent && !activeSyncOpIds?.has(queuedDelete.id)
      if (deleteNotInFlight) {
        return queue.filter(op => !(sameTarget(op) && op.type === 'delete'))
      }
    }
    if (queuedAddNotInFlight) {
      // Defensive: never queue two adds for the same id -- merge the payloads.
      return queue.map(op => (sameTarget(op) && op.type === 'add')
        ? { ...op, payload: { ...op.payload, ...payload } }
        : op)
    }
    return [...queue, newOp]
  }

  if (type === 'reminder') {
    if (hasQueuedDelete) return queue
    const existingReminder = queue.find(op => sameTarget(op) && op.type === 'reminder')
    if (existingReminder && !activeSyncOpIds?.has(existingReminder.id)) {
      return queue.map(op => op.id === existingReminder.id
        ? {
            ...op,
            payload: {
              ...op.payload,
              ...payload,
              // Keep the first pre-change snapshot so Undo always returns to the state before
              // the user's first edit, even if the control is changed several times offline.
              undoSnapshot: op.payload?.undoSnapshot ?? payload?.undoSnapshot,
            },
          }
        : op)
    }
    return [...queue, newOp]
  }

  if (type === 'payEarly') {
    if (hasQueuedDelete || queue.some(op => sameTarget(op) && op.type === 'payEarly')) return queue
    return [...queue, newOp]
  }

  if (type === 'settle') {
    // Part payments can be equal. Only the same transaction identifies a repeat submission.
    const id = settledTransactionId(payload)
    // One taken back further down the queue leaves the bill open to be settled afresh.
    const isUndone = (op: QueuedOp) => queue.some(later => later.entity === 'transaction' && later.type === 'delete'
      && later.targetId === settledTransactionId(op.payload))
    const duplicate = queue.some(op => sameTarget(op)
      && op.type === 'settle'
      && !isUndone(op)
      && (id !== undefined && settledTransactionId(op.payload) === id
        || typeof payload?.amount !== 'number' && typeof op.payload?.amount !== 'number'
          && op.payload?.status === payload?.status))
    if (duplicate) return queue
    return [...queue, newOp]
  }

  if (type === 'cleanup') {
    if (queue.some(op => sameTarget(op) && op.type === 'cleanup')) return queue
    return [...queue, newOp]
  }

  if (type === 'purchase') {
    // Collapse duplicate purchases so a double-tap can't fire two calls.
    if (queue.some(op => sameTarget(op) && op.type === 'purchase')) {
      return queue
    }
    return [...queue, newOp]
  }

  if (type === 'unpurchase') {
    const queuedPurchase = queue.find(op => sameTarget(op) && op.type === 'purchase')
    if (queuedPurchase && !queuedPurchase.wasSent && !activeSyncOpIds?.has(queuedPurchase.id)) {
      return queue.filter(op => !(sameTarget(op) && op.type === 'purchase'))
    }
    if (queue.some(op => sameTarget(op) && op.type === 'unpurchase')) {
      return queue
    }
    return [...queue, newOp]
  }

  return [...queue, newOp]
}

