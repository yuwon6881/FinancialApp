import type { EntityKind, OutboxPayload, QueuedOp } from './outboxTypes'

/** Records other changes in the queue can be made on: entries on an account, trades of a holding. */
const USED_BY_ID: ReadonlySet<EntityKind> = new Set(['ledgerAccount', 'investmentAccount', 'investmentInstrument'])

function mentions(value: unknown, matches: (text: string) => boolean): boolean {
  if (typeof value === 'string') return matches(value)
  if (!value || typeof value !== 'object') return false
  return Object.entries(value).some(([key, inner]) => key !== 'undoSnapshot' && mentions(inner, matches))
}

/** An entry and a bill name their category; so does a delete that moves entries to another one. */
function namesCategory(payload: OutboxPayload | undefined, name: string): boolean {
  const rows = [payload, ...(Array.isArray(payload?.transactions) ? payload.transactions : [])]
  return rows.some(row => row && typeof row === 'object' && 'category' in row
    && typeof row.category === 'string' && row.category.trim().toLowerCase() === name)
}

/**
 * The changes waiting in the queue that were made on this record as it was then. A later change to
 * the record has to go out after them: folded into the record's own unsent add it went ahead, so a
 * corrected balance met an account already renamed and was refused, and deleting a new account took
 * it away from under the entries still waiting to be saved on it.
 */
export function changesMadeOn(queue: readonly QueuedOp[], entity: EntityKind, targetId: string): QueuedOp[] {
  if (entity === 'recurringPayment') {
    return queue.filter(op => op.entity === 'recurringOccurrence' && op.type === 'settle' && op.payload?.recurringPaymentId === targetId)
  }
  // A corrected balance is worked out with the entries as they were, and the server refuses it when
  // the bucket holds anything else by the time it arrives.
  if (entity === 'transaction') return queue.filter(op => op.entity === 'ledgerAccountReconcile')
  if (entity === 'category') {
    const added = queue.find(op => op.entity === 'category' && op.type === 'add' && op.targetId === targetId)
    const name = typeof added?.payload?.name === 'string' ? added.payload.name.trim().toLowerCase() : ''
    return name ? queue.filter(op => op.entity !== 'category' && namesCategory(op.payload, name)) : []
  }
  if (!USED_BY_ID.has(entity)) return []
  return queue.filter(op => op.entity !== entity && mentions(op.payload, text => text === targetId))
}

/** How many entries waiting in the queue use this category that the server does not know of yet. */
export function unsentEntriesIn(queue: readonly QueuedOp[], categoryName: string): number {
  const name = categoryName.trim().toLowerCase()
  const uses = (row: unknown) => Number(namesCategory({ transactions: [row] } as OutboxPayload, name))
  return queue.filter(op => op.entity === 'transaction').reduce((count, op) => {
    if (op.type === 'add') return count + uses(op.payload)
    if (op.type === 'bulkAdd' && Array.isArray(op.payload?.transactions)) return count + op.payload.transactions.reduce((sum: number, row: unknown) => sum + uses(row), 0)
    // An entry moved into the category; one that was there already is counted by the server.
    if (op.type === 'update' && !uses(op.payload?.undoSnapshot)) return count + uses(op.payload)
    return count
  }, 0)
}

/**
 * Whether a change names something that only comes to be further down the queue, such as an entry
 * moved to a category added after it. Folded into the entry's own place it would arrive first, and
 * the server would not know the category yet.
 */
export function needsSomethingAddedAfter(queue: readonly QueuedOp[], op: QueuedOp, payload: OutboxPayload | undefined): boolean {
  return queue.slice(queue.indexOf(op) + 1).some(later => {
    if (later.type !== 'add' || later.entity === op.entity && later.targetId === op.targetId) return false
    if (later.entity !== 'category') return mentions(payload, text => text === later.targetId)
    const name = typeof later.payload?.name === 'string' ? later.payload.name.trim().toLowerCase() : ''
    return name !== '' && namesCategory(payload, name)
  })
}
