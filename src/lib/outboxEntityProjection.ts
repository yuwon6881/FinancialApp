import { moveIncomeSplitRows, preserveHistoricalIncomeSplitRows, projectIncomeSplitRows } from './incomeSplitProjection'
import { getCurrentCycleYearAndMonth, getCycleYearAndMonthForDate } from './cycle'
import type { Transaction } from '../types'
import { financialDate } from './financialDate'
import type { EntityKind, QueuedOp } from './outboxTypes'
import { getOptimisticTransactionPostedAt } from './outboxTypes'
import { OPTIMISTIC_LIST_ORDER_POLICIES } from './outboxItemOrder'
import { splitRowState, type ApplyOpsOptions, type ProjectionRow, type ProjectionRows } from './outboxProjectionRows'

/** A reward claimed today for an earlier day was bought on that day, whenever it was recorded. */
function claimedAt(payload: QueuedOp['payload']): string {
  const { postedAt, date } = payload ?? {}
  if (postedAt && (!date || financialDate(new Date(postedAt)) === date)) return postedAt
  return date || payload?.purchasedAt || new Date().toISOString()
}

/** Projection for an op acting on the list it belongs to, plus the wishlist-to-ledger casts. */
export function applyEntityOp<T extends ProjectionRow>(
  rows: ProjectionRows<T>,
  op: QueuedOp,
  entity: EntityKind,
  options?: ApplyOpsOptions,
): void {
  const targetStr = String(op.targetId)

  if (op.type === 'add') {
    // Wishlist items and savings goals have server-generated int PKs, so an offline add carries
    // a numeric placeholder outside that range. Keep it numeric: leaving it a string breaks id
    // comparisons and the numeric ordering these lists rely on. Older negative ids remain valid.
    const parsedId = entity === 'wishlistItem' || entity === 'savingsGoal' ? Number(op.targetId) : op.targetId
    const newItem = {
      ...op.payload,
      ...(entity === 'transaction' && !op.payload?.postedAt
        ? { postedAt: getOptimisticTransactionPostedAt(op.createdAt) }
        : {}),
      id: parsedId,
      isPendingSync: !op.isCompleted,
      pendingSyncOperationId: op.isCompleted ? undefined : op.id,
    } as unknown as T

    if (entity === 'wishlistItem' && op.payload?.isActive === true) {
      rows.rows = rows.rows.map(item => ({ ...item, isActive: false }))
    }
    const existingIndex = rows.findIndex(targetStr)
    if (existingIndex >= 0) {
      rows.rows[existingIndex] = newItem
    } else {
      rows.rows = OPTIMISTIC_LIST_ORDER_POLICIES[entity]?.addPlacement === 'append'
        ? [...rows.rows, newItem]
        : [newItem, ...rows.rows]
    }
    if (entity === 'transaction') {
      rows.rows = projectIncomeSplitRows(
        rows.rows,
        targetStr,
        options?.incomeAllocations,
        splitRowState(op),
      )
    }
  } else if (op.type === 'update') {
    const existingIndex = rows.findIndex(targetStr)
    const before = entity === 'transaction' && existingIndex >= 0
      ? { ...rows.rows[existingIndex] } as Partial<Transaction>
      : undefined
    if (existingIndex < 0 && op.insertFallbackPayload) {
      // The targeted row is not in this list — an undone move whose parent has scrolled out of
      // the visible cycle. Insert the carried row rather than dropping the operation.
      rows.rows = [
        ...rows.rows,
        {
          ...op.insertFallbackPayload,
          isPendingSync: !op.isCompleted,
          pendingSyncOperationId: op.isCompleted ? undefined : op.id,
        } as unknown as T,
      ]
    } else if (existingIndex >= 0) {
      // Undoing a focus hands it back to the reward that had it, as long as that one is still open.
      const focusReturnsTo = entity === 'wishlistItem' && op.payload?.focusReturnsTo != null
        ? rows.findIndex(String(op.payload.focusReturnsTo))
        : -1
      if (focusReturnsTo >= 0 && !(rows.rows[focusReturnsTo] as T & { isPurchased?: boolean }).isPurchased) {
        rows.rows = rows.rows.map((item, index) => index === focusReturnsTo ? { ...item, isActive: true } : item)
      }
      if (entity === 'wishlistItem' && op.payload && op.payload.isActive === true) {
        rows.rows = rows.rows.map((item, idx) => {
          if (idx === existingIndex) {
            return {
              ...item,
              ...op.payload,
              isPendingSync: !op.isCompleted,
              pendingSyncOperationId: op.isCompleted ? undefined : op.id,
            } as unknown as T
          }
          return {
            ...item,
            isActive: false,
          } as unknown as T
        })
      } else {
        const current = rows.rows[existingIndex] as T & {
          earmarkedAmount?: number
          targetAmount?: number
          cycleFundedAmount?: number
          cycleFundedKey?: string | null
        }
        // Same cast as `current` above: these savings-goal fields reach the row through
        // OutboxPayload's index signature, and spreading an optional payload drops that
        // signature from the inferred type.
        const projected = {
          ...rows.rows[existingIndex],
          ...op.payload,
          // An edit never moves money: the server keeps the commitment's own earmark and cycle
          // tally whatever the body carries, so an Undo snapshot must not show them coming back.
          ...(entity === 'savingsGoal' && op.type === 'update' ? {
            earmarkedAmount: current.earmarkedAmount,
            cycleFundedAmount: current.cycleFundedAmount,
            cycleFundedKey: current.cycleFundedKey,
          } : {}),
          isPendingSync: !op.isCompleted,
          pendingSyncOperationId: op.isCompleted ? undefined : op.id,
        } as T & {
          earmarkedAmount?: number
          targetAmount?: number
          cycleFundedAmount?: number
          isPendingSync: boolean
          pendingSyncOperationId?: string
        }
        if (entity === 'savingsGoal'
            && typeof projected.targetAmount === 'number'
            && typeof current.earmarkedAmount === 'number'
            && current.earmarkedAmount > projected.targetAmount) {
          const released = current.earmarkedAmount - projected.targetAmount
          projected.earmarkedAmount = projected.targetAmount
          if (typeof current.cycleFundedAmount === 'number') {
            projected.cycleFundedAmount = Math.max(0, current.cycleFundedAmount - released)
          }
        }
        rows.rows[existingIndex] = projected
      }
    }
    const cycleDay = options?.cycleDay
    // A move to another date changes that date and nothing else, the bucket rows included. Splitting
    // the salary again here showed today's plan on it until the next refresh.
    const moved = entity === 'transaction' && op.payload?.date !== undefined && op.payload.amount === undefined
      ? moveIncomeSplitRows(rows.rows, targetStr, String(op.payload.date), splitRowState(op))
      : null
    const preserved = moved ?? (entity === 'transaction' && cycleDay
      ? preserveHistoricalIncomeSplitRows(
          rows.rows,
          before,
          targetStr,
          date => {
            const parsed = new Date(`${date}T12:00:00`)
            if (!Number.isFinite(parsed.getTime())) return false
            const cycle = getCycleYearAndMonthForDate(parsed, cycleDay)
            const current = getCurrentCycleYearAndMonth(cycleDay)
            return cycle.year !== current.year || cycle.monthIndex !== current.monthIndex
          },
          splitRowState(op),
          op.payload?.splitAccountIds && typeof op.payload.splitAccountIds === 'object'
            ? op.payload.splitAccountIds as Record<string, string>
            : undefined,
        )
      : null)
    if (preserved) {
      rows.rows = preserved
    } else if (entity === 'transaction') {
      // Editing a salary rewrites its bucket rows server-side, and editing income into an
      // expense removes them, so re-derive rather than leaving the old set beside the new row.
      rows.rows = projectIncomeSplitRows(
        rows.rows,
        targetStr,
        options?.incomeAllocations,
        splitRowState(op),
      )
    }
  } else if (op.type === 'delete') {
    if (entity === 'transaction' && op.entity === 'wishlistItem') {
      // Deleting a purchased wishlist item cascades to its linked ledger transaction
      // server-side (see WishlistService.DeleteWishlistItemAsync). Mirror that here so
      // the ledger row disappears immediately instead of lingering until the next
      // refresh -- the linked transaction keys off wishlistItemId, not the op targetId.
      if (op.isCompleted) {
        rows.rows = rows.rows.filter(item => {
          const wishlistItemId = (item as T & { wishlistItemId?: number | null }).wishlistItemId
          return !(wishlistItemId != null && String(wishlistItemId) === targetStr)
        })
      } else {
        rows.rows = rows.rows.map(item => {
          const wishlistItemId = (item as T & { wishlistItemId?: number | null }).wishlistItemId
          return wishlistItemId != null && String(wishlistItemId) === targetStr
            ? { ...item, isPendingDelete: true, isPendingSync: !op.isCompleted, pendingSyncOperationId: op.isCompleted ? undefined : op.id }
            : item
        })
      }
    } else {
      if (op.isCompleted) {
        rows.rows = rows.rows.filter(item => {
          const itemStr = String(item.id)
          return !(itemStr === targetStr || itemStr.startsWith(`${targetStr}-split-`) || (itemStr.includes('-split-') && itemStr.split('-split-')[0] === targetStr))
        })
      } else {
        rows.rows = rows.rows.map(item => {
          const itemStr = String(item.id)
          if (itemStr === targetStr || itemStr.startsWith(`${targetStr}-split-`) || (itemStr.includes('-split-') && itemStr.split('-split-')[0] === targetStr)) {
            return {
              ...item,
              isPendingDelete: true,
              isPendingSync: !op.isCompleted,
              pendingSyncOperationId: op.isCompleted ? undefined : op.id,
            }
          }
          return item
        })
      }
    }
  } else if (op.type === 'toggle') {
    const existingIndex = rows.findIndex(targetStr)
    if (existingIndex >= 0) {
      const item = rows.rows[existingIndex] as T & { active?: boolean }
      // Prefer the absolute desired state captured at click time; only fall back to a
      // relative flip for legacy queued ops (e.g. persisted from before this fix) that
      // have no payload. A relative flip here would double-apply against a refreshed
      // base list and flicker the toggle back to the old state.
      const nextActive = op.payload && typeof op.payload.active === 'boolean' ? op.payload.active : !item.active
      rows.rows[existingIndex] = {
        ...item,
        active: nextActive,
        ...(op.payload && Object.prototype.hasOwnProperty.call(op.payload, 'nextDueDate')
          ? { nextDueDate: op.payload.nextDueDate }
          : {}),
        ...(op.payload?.trackedFrom ? { trackedFrom: op.payload.trackedFrom } : {}),
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      }
    }
  } else if (entity === 'transaction' && op.entity === 'wishlistItem' && op.type === 'purchase') {
    const syntheticId = op.payload?.purchaseTransactionId || `wishlist-purchase-${op.targetId}`
    const newItem = {
      id: syntheticId,
      date: op.payload?.date || financialDate(new Date(op.createdAt)),
      postedAt: op.payload?.postedAt || new Date(op.createdAt).toISOString(),
      description: `Purchased: ${op.payload?.name || 'Wishlist item'} (Wish List)`,
      category: 'Other',
      ledgerCategory: 'Rewards',
      amount: -Math.abs(Number(op.payload?.price || 0)),
      // The claim's Rewards account, mirroring what WishlistService writes. Without it this row
      // is a bucket leg belonging to no account, so the projected account balance under-counts
      // until the post-sync refresh lands and then jumps -- and the accounts drift detector
      // reports a genuine-looking mismatch for the whole window.
      accountId: typeof op.payload?.accountId === 'string' ? op.payload.accountId : undefined,
      wishlistItemId: Number(op.targetId),
      excludeFromAutocomplete: true,
      isPendingSync: !op.isCompleted,
      pendingSyncOperationId: op.isCompleted ? undefined : op.id,
    } as unknown as T

    const existingIndex = rows.findIndex(String(syntheticId))
    if (existingIndex >= 0) {
      rows.rows[existingIndex] = {
        ...rows.rows[existingIndex],
        ...newItem,
      }
    } else {
      rows.rows = [newItem, ...rows.rows]
    }
  } else if (entity === 'transaction' && op.entity === 'wishlistItem' && op.type === 'unpurchase') {
    const purchaseTransactionId = op.payload?.purchaseTransactionId
    if (purchaseTransactionId) {
      if (op.isCompleted) {
        rows.rows = rows.rows.filter(item => String(item.id) !== String(purchaseTransactionId))
      } else {
        rows.rows = rows.rows.map(item => String(item.id) === String(purchaseTransactionId)
          ? {
              ...item,
              isPendingDelete: true,
              isPendingSync: !op.isCompleted,
              pendingSyncOperationId: op.isCompleted ? undefined : op.id,
            }
          : item)
      }
    }
  } else if (op.type === 'purchase') {
    const existingIndex = rows.findIndex(targetStr)
    if (existingIndex >= 0) {
      const item = rows.rows[existingIndex] as T & { isPurchased?: boolean; purchasedAt?: string; purchaseTransactionId?: string | null }
      rows.rows[existingIndex] = {
        ...item,
        isPurchased: true,
        isActive: false,
        purchasedAt: claimedAt(op.payload),
        purchaseTransactionId: op.payload?.purchaseTransactionId ?? item.purchaseTransactionId ?? null,
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      }
      const candidates = rows.rows
        .map((candidate, index) => ({ candidate: candidate as T & { isPurchased?: boolean; isActive?: boolean; createdAt?: string }, index }))
        .filter(({ candidate, index }) => index !== existingIndex && !candidate.isPurchased)
        .sort((left, right) => String(right.candidate.createdAt ?? '').localeCompare(String(left.candidate.createdAt ?? '')))
      const focused = candidates.find(({ candidate }) => candidate.isActive) ?? candidates[0]
      rows.rows = rows.rows.map((candidate, index) => ({
        ...candidate,
        isActive: index === focused?.index,
      }))
    }
  } else if (op.type === 'unpurchase') {
    const existingIndex = rows.findIndex(targetStr)
    if (existingIndex >= 0) {
      const item = rows.rows[existingIndex] as T & { isPurchased?: boolean; purchasedAt?: string; purchaseTransactionId?: string | null }
      rows.rows[existingIndex] = {
        ...item,
        isPurchased: false,
        isActive: !rows.rows.some((candidate, index) => index !== existingIndex && Boolean((candidate as T & { isActive?: boolean; isPurchased?: boolean }).isActive) && !(candidate as T & { isPurchased?: boolean }).isPurchased),
        purchasedAt: undefined,
        purchaseTransactionId: null,
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      }
    }
  } else if (op.type === 'restore') {
    // Investment activity/cash-flow undo uses a dedicated restore endpoint rather than
    // re-adding a record. Project the snapshot back into the visible list immediately so an
    // undo followed by navigation does not leave the user staring at a missing row.
    const snapshots = entity === 'savingsGoal' && op.payload
      ? [op.payload]
      : entity === 'investmentActivity' && Array.isArray(op.payload?.transactions)
      ? op.payload.transactions
      : entity === 'investmentCashFlow' && op.payload
        ? [op.payload]
        : []
    for (const snapshot of snapshots) {
      if (!snapshot || typeof snapshot !== 'object') continue
      const snapshotId = entity === 'savingsGoal'
        ? targetStr
        : 'id' in snapshot ? String(snapshot.id) : targetStr
      if (!snapshotId) continue
      const restored = {
        ...snapshot,
        id: entity === 'savingsGoal' ? Number(snapshotId) : snapshotId,
        isPendingDelete: false,
        isPendingSync: !op.isCompleted,
        pendingSyncOperationId: op.isCompleted ? undefined : op.id,
      } as unknown as T
      const existingIndex = rows.findIndex(snapshotId)
      if (existingIndex >= 0) rows.rows[existingIndex] = restored
      else rows.rows = [restored, ...rows.rows]
    }
  }
}
