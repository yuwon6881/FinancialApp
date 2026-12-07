import type { IncomeAllocations } from './incomeSplitProjection'
import type { IncomePlanRevision } from '../types'
import { historicalIncomePlan } from './incomePlanHistory'
import type { QueuedOp } from './outboxTypes'

/** Generated bucket rows share their parent's sync state; nothing dispatches them on their own. */
export const splitRowState = (op: QueuedOp) => ({
  isPendingSync: !op.isCompleted,
  pendingSyncOperationId: op.isCompleted ? undefined : op.id,
})

export interface ApplyOpsOptions {
  /**
   * The stability-plan percentages, used only to project the bucket rows the server generates
   * for a plain `Income` save (an `IncomeSplit:` row carries its own). Omitted, an income row
   * still projects itself; only its four generated siblings wait for the refresh.
   *
   * Pass the server's plan, before queued settings changes: the replay advances it through each
   * queued settings update in order, so a salary is split by the plan in force when it was queued.
   */
  incomeAllocations?: IncomeAllocations
  /** The server's plan history, so an edited older salary re-splits with its own time's plan. */
  incomePlanHistory?: ReadonlyArray<IncomePlanRevision>
  /**
   * The cycle start day. With it, editing an earlier cycle's salary without changing its amount,
   * date or reimbursement keeps its generated rows, as the server does; without it they re-derive.
   */
  cycleDay?: number
  ledgerAccounts?: ReadonlyArray<{ id: string; bucket: string }>
  /** Inclusive visible Ledger range. Omitted callers retain the existing projection behavior. */
  transactionDateRange?: { start: string; end: string }
}

const ALLOCATION_KEYS = ['essentialsAlloc', 'growthAlloc', 'stabilityAlloc', 'rewardsAlloc'] as const

/**
 * The plan a salary posted at `postedAt` (ms) is split by. Before the newest recorded plan, that is
 * the server's history. From it on, it is the server's plan advanced through every queued settings
 * update made by then: a queued change takes effect when the user made it (never before the newest
 * recorded plan), so a salary queued before it keeps the old plan and one queued after gets the new.
 */
export function incomeAllocationsAt(
  base: IncomeAllocations | undefined,
  ops: ReadonlyArray<QueuedOp>,
  postedAt: number,
  history?: ReadonlyArray<IncomePlanRevision>,
): IncomeAllocations | undefined {
  if (!base) return base
  const historical = historicalIncomePlan(base, history, postedAt)
  if (historical) {
    const { essentialsAlloc, growthAlloc, stabilityAlloc, rewardsAlloc } = historical
    return { essentialsAlloc, growthAlloc, stabilityAlloc, rewardsAlloc }
  }
  const allocations = { ...base }
  const settingsOps = ops
    .filter(op => op.entity === 'settings' && op.type === 'update' && op.createdAt <= postedAt)
    .sort((left, right) => left.createdAt - right.createdAt)
  for (const op of settingsOps) {
    const payload = op.payload as Partial<Record<keyof IncomeAllocations, unknown>> | undefined
    for (const key of ALLOCATION_KEYS) {
      const value = payload?.[key]
      if (typeof value === 'number' && Number.isFinite(value)) allocations[key] = value
    }
  }
  return allocations
}

/**
 * When a transaction op's salary was posted, for choosing its plan: an add carries its own
 * `postedAt`; an edit keeps the posting time of the row it changes, as the server does.
 */
export function incomePlanTime(op: QueuedOp, existingPostedAt?: string): number {
  const own = op.type === 'add' && typeof op.payload?.postedAt === 'string' ? op.payload.postedAt : existingPostedAt
  const parsed = own ? Date.parse(own) : Number.NaN
  return Number.isFinite(parsed) ? parsed : op.createdAt
}

/** The shape every projected list row shares, whatever entity it belongs to. */
export interface ProjectionRow {
  id: string | number
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

/**
 * The row set one projection pass mutates, plus the id index the replay looks rows up through.
 * A single pass touches the same server-generated row many times and is split across the
 * cross-entity and same-entity projection modules, so the rows and their index have to travel
 * together. The index is repaired lazily rather than rebuilt whenever the rows are replaced: a
 * structural change validates a cached entry against the current rows and re-finds it only when
 * it went stale, which keeps list ordering and every existing projection semantic unchanged.
 */
export class ProjectionRows<T extends ProjectionRow> {
  private indexes = new Map<string, number>()
  private list: T[]

  constructor(list: T[]) {
    this.list = list
    list.forEach((item, index) => this.indexes.set(String(item.id), index))
  }

  get rows(): T[] {
    return this.list
  }

  set rows(next: T[]) {
    this.list = next
  }

  findIndex(id: string | number): number {
    const key = String(id)
    const cached = this.indexes.get(key)
    if (cached !== undefined && String(this.list[cached]?.id) === key) return cached
    const index = this.list.findIndex(item => String(item.id) === key)
    if (index >= 0) this.indexes.set(key, index)
    else this.indexes.delete(key)
    return index
  }
}
