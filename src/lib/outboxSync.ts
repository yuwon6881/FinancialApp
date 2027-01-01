// Outbox drain-loop algorithm, extracted from App.tsx's processQueue().
//
// This is the heart of the offline-sync engine: it drains the pending-op queue
// head-first, dispatching each op, handling success (removal + wishlist id
// remap + success toast/undo), and the full error taxonomy (auth/lock/backoff/
// retry/permanent-failure). All React state, refs and I/O are injected as the
// `DrainQueueDeps` callbacks so the loop logic can be driven with fakes in
// tests -- the behaviour was previously entirely untested and impossible to
// exercise without rendering the whole app.
//
// The loop reads the *live* queue via `getQueue()` on every iteration (App
// backs this with a synchronous ref, not React state) so an op enqueued during
// an `await dispatch` -- e.g. an Undo tap -- is preserved rather than clobbered.

import type { QueuedOp, DispatchResult, OpType } from './outbox'
import type { ToastCopy } from './outboxToasts'
import type { ToastAction } from '../components/ui/ToastViewport'
import {
  getErrorMessage,
  getErrorName,
  getFailedIndex,
  getRetryAfterMs,
  getStatus,
  isAuthError,
  isLockError,
  JUST_LOGGED_IN_WINDOW_MS,
} from './errors'
import {
  AUTH_RACE_BACKOFF_MS,
  MAX_RETRIES,
  RETRYABLE_CLIENT_STATUSES,
  SERVER_ASSIGNED_ID_ENTITIES,
  computeBackoffMs,
} from './outboxRetryConstants'
import {
  type SuccessfulSyncOp,
  accountReviewFlags,
  asBulkAdd,
  collectAddBatch,
  isNetworkFailure,
  isPayEarlyResult,
  isRecurringSettlementResult,
  isServiceWakeFailure,
  mergeCompletedOps,
  describeSyncIssue,
  OFFLINE_SYNC_ISSUE,
  type SyncIssue,
} from './outboxDrainHelpers'
import { isSupersededBy, withRefusedAddCorrected } from './outboxRetry'
import { beginRefreshHintCollection, type RefreshHintSummary } from './refreshSlices'

export * from './outboxRetryConstants'
export * from './outboxDrainHelpers'

export interface DrainQueueDeps {
  token: string | null
  now: () => number

  // --- synchronous queue/ref reads ---
  getQueue: () => QueuedOp[]
  /** Browser/network reachability. Omitted by non-browser callers that are always online. */
  isOnline?: () => boolean
  /** Completed mutations still projected while their server refresh is pending. */
  getRecentlyCompleted?: () => QueuedOp[]
  getEditingPendingId: () => string | null
  getBackoffUntil: () => number
  getLastUnlockedTime: () => number
  isSyncing: () => boolean
  /**
   * Consecutive backoff-inducing failures since the last thing that worked. Kept outside the
   * queue because the paths that need it (connection loss, service wake, a failing post-sync
   * refresh) deliberately have no per-op retry budget to count. Absent deps behave as a
   * single attempt, i.e. the previous flat wait.
   */
  getBackoffAttempt?: () => number
  setBackoffAttempt?: (attempt: number) => void
  /** Injectable for deterministic jitter in tests. */
  random?: () => number

  // --- queue mutation ---
  mutateQueue: (updater: (prev: QueuedOp[]) => QueuedOp[]) => void
  mutateFailedOps?: (updater: (prev: QueuedOp[]) => QueuedOp[]) => void

  // --- dispatch ---
  /** Resolve the dispatcher for an op, or undefined if none is registered. */
  resolveDispatch: (op: QueuedOp) => ((op: QueuedOp) => Promise<DispatchResult>) | undefined

  // --- lifecycle / UI side effects ---
  setSyncing: (v: boolean) => void
  setActiveSyncId: (id: string | null) => void
  setActiveSyncOpIds?: (ids: ReadonlySet<string> | undefined) => void
  setSyncIssue: (issue: SyncIssue | null) => void
  setBackoff: (until: number) => void
  addRecentlyCompleted: (op: QueuedOp) => void
  removeRecentlyCompleted: (ids: Set<string>) => void
  /** A successful server refresh reconciles every retained completed operation. */
  clearRecentlyCompleted?: () => void
  addFailedOp: (op: QueuedOp) => void

  // --- toasts / undo ---
  getSyncSuccessToast: (op: QueuedOp) => ToastCopy | null
  buildUndoAction: (op: QueuedOp, result: DispatchResult) => ToastAction | undefined
  // Optional, matching setActiveSyncOpIds: the drain is exercised by harnesses that do not model
  // undo state at all, and a missing remap only costs an Undo button, never correctness.
  remapUndoSnapshot?: (entity: QueuedOp['entity'], fromTargetId: string, toTargetId: string) => void
  emitToast: (copy: ToastCopy, action: ToastAction | undefined) => void
  emitFailureToast: (op: QueuedOp, err: unknown) => void

  // --- terminal transitions ---
  onAuthError: () => void
  onLockError: () => void

  // --- post-drain ---
  /** Defaults to refreshing. Preference-only batches can opt out. */
  shouldRefresh?: (successfulOps: ReadonlyArray<SuccessfulSyncOp>) => boolean
  refresh: (successfulOps: ReadonlyArray<SuccessfulSyncOp>, hints?: RefreshHintSummary) => Promise<void>
  onSettled: () => void
  reTrigger: () => void
}

/**
 * Drain the pending-op queue. Mirrors the original processQueue() exactly;
 * safe to call re-entrantly (guards on `isSyncing()`).
 */
export async function drainQueue(deps: DrainQueueDeps): Promise<void> {
  if (!deps.token || deps.isSyncing()) return
  const isOnline = () => deps.isOnline?.() ?? true
  if (!isOnline()) {
    deps.setSyncIssue(OFFLINE_SYNC_ISSUE)
    return
  }
  deps.setSyncing(true)
  const hintCollection = beginRefreshHintCollection()

  // One escalating wait shared by every retryable failure in this session, consumed on use
  // and cleared by anything that works, so a run of failures backs away while a recovered
  // server returns to the prompt base wait immediately.
  const scheduleBackoff = (err?: unknown): number => {
    const attempt = deps.getBackoffAttempt?.() ?? 0
    const wait = computeBackoffMs(attempt, getRetryAfterMs(err), deps.random)
    deps.setBackoffAttempt?.(attempt + 1)
    return deps.now() + wait
  }
  const clearBackoffAttempts = () => deps.setBackoffAttempt?.(0)

  let processedAny = false
  let needsCanonicalRefresh = false
  const successfulOps: SuccessfulSyncOp[] = []
  /** Rows of a batch the server refused, which go out one by one from there on. */
  const sentAlone = new Set<string>()

  // Saved before the request leaves, so it still holds if the app is closed before the answer.
  const noteSent = (ops: readonly QueuedOp[]) => {
    const ids = new Set(ops.filter(operation => !operation.wasSent).map(operation => operation.id))
    if (ids.size > 0) deps.mutateQueue(prev => prev.map(item => ids.has(item.id) ? { ...item, wasSent: true } : item))
  }

  const recordBatch = (ops: readonly QueuedOp[]) => {
    const ids = new Set(ops.map(operation => operation.id))
    deps.mutateQueue(prev => prev.filter(item => !ids.has(item.id)))
    for (const operation of ops) {
      deps.addRecentlyCompleted({ ...operation, isCompleted: true })
      successfulOps.push({ op: operation, result: undefined })
    }
    clearBackoffAttempts()
    deps.setSyncIssue(null)
    processedAny = true
    deps.setActiveSyncId(null)
    const recorded = ops.length === 1 ? ops[0] : asBulkAdd(ops)
    const toastMsg = deps.getSyncSuccessToast(recorded)
    if (toastMsg) deps.emitToast(toastMsg, recorded.isUndo ? undefined : deps.buildUndoAction(recorded, undefined))
  }

  try {
    while (true) {
      const queue = deps.getQueue()
      const nextOp = queue[0]
      if (!nextOp) break

      if (!isOnline()) {
        deps.setSyncIssue(OFFLINE_SYNC_ISSUE)
        break
      }

      const editingId = deps.getEditingPendingId()
      if (nextOp.targetId === editingId || nextOp.id === editingId) {
        break
      }

      if (deps.now() < deps.getBackoffUntil()) {
        break
      }

      deps.setActiveSyncId(nextOp.targetId)
      deps.setActiveSyncOpIds?.(new Set([nextOp.id]))

      try {
        const dispatchFn = deps.resolveDispatch(nextOp)
        if (!dispatchFn) {
          console.error(`No dispatch handler for ${nextOp.entity}:${nextOp.type}`)
          const err = new Error(`No sync handler for ${nextOp.entity}:${nextOp.type}`)
          deps.emitFailureToast(nextOp, err)
          deps.mutateQueue(prev => prev.filter(item => item.id !== nextOp.id))
          deps.addFailedOp({
            ...nextOp,
            retryCount: (nextOp.retryCount || 0) + 1,
            lastError: getErrorMessage(err, String(err)),
          })
          deps.setSyncIssue(null)
          deps.setActiveSyncOpIds?.(undefined)
          continue
        }

        // --- Batch consecutive transaction:add ops into a single bulk call ---
        const batchOps = nextOp.entity === 'transaction' && nextOp.type === 'add' && !sentAlone.has(nextOp.id)
          ? collectAddBatch(queue, editingId, sentAlone)
          : []
        const sendBatch = batchOps.length > 1
          ? deps.resolveDispatch({ ...nextOp, type: 'bulkAdd' as OpType })
          : undefined
        if (sendBatch) {
          deps.setActiveSyncOpIds?.(new Set(batchOps.map(operation => operation.id)))
          noteSent(batchOps)
          try {
            await sendBatch(asBulkAdd(batchOps))
            recordBatch(batchOps)
            continue
          } catch (err: unknown) {
            // Never decides anything by itself: batching sits on top of a path that already works, so
            // whatever is wrong is left to come up again on the row it belongs to, sent alone below.
            // The server records a batch in order and names the row it stopped at. The ones before it
            // are in the Ledger, and the ones after it can still travel together.
            const refusedAt = getFailedIndex(err)
            const named = refusedAt === undefined ? undefined : batchOps[refusedAt]
            for (const operation of named ? [named] : batchOps) sentAlone.add(operation.id)
            if (named && refusedAt) {
              recordBatch(batchOps.slice(0, refusedAt))
              continue
            }
          }
        }

        if (nextOp.type === 'add' || nextOp.type === 'restore' || nextOp.type === 'settle' || nextOp.type === 'purchase' || nextOp.type === 'delete') {
          noteSent([nextOp])
        }
        const result = await dispatchFn(nextOp)
        let completedOp = nextOp
        if (nextOp.entity === 'recurringPayment' && nextOp.type === 'payEarly' && isPayEarlyResult(result)) {
          completedOp = {
            ...nextOp,
            payload: {
              ...nextOp.payload,
              resultTransaction: result.transaction,
              settledOccurrenceDate: result.settledOccurrenceDate,
              nextOccurrenceDate: result.nextOccurrenceDate,
            },
          }
        } else if (nextOp.entity === 'recurringOccurrence' && nextOp.type === 'settle' && isRecurringSettlementResult(result)) {
          completedOp = {
            ...nextOp,
            payload: {
              ...nextOp.payload,
              resultOccurrence: result.occurrence,
              resultTransaction: result.transaction,
              nextOccurrenceDate: result.nextOccurrenceDate,
            },
          }
        }
        deps.mutateQueue(prev => {
          let next = prev.filter(item => item.id !== nextOp.id)
          const receivesServerId = SERVER_ASSIGNED_ID_ENTITIES.has(nextOp.entity) && nextOp.type === 'add'
            || nextOp.entity === 'savingsGoal' && nextOp.type === 'restore'
          if (receivesServerId && result && 'id' in result && result.id) {
            const realIdStr = String(result.id)
            const remapOp = (op: QueuedOp): QueuedOp => {
              if (op.entity === nextOp.entity && op.targetId === nextOp.targetId) {
                return { ...op, targetId: realIdStr }
              }
              if (
                nextOp.entity === 'taxReliefCategory'
                && op.entity === 'vaultDocument'
                && op.payload?.reliefCategory === nextOp.targetId
              ) {
                return { ...op, payload: { ...op.payload, reliefCategory: realIdStr } }
              }
              // An edit that moved the focus from a reward names it, for its Undo to give it back.
              if (nextOp.entity === 'wishlistItem' && String(op.payload?.focusTakenFrom) === nextOp.targetId) {
                return { ...op, payload: { ...op.payload, focusTakenFrom: Number(realIdStr) } }
              }
              // Only a shared cap names reliefs this way.
              if (Array.isArray(op.payload?.categoryIds)) {
                return { ...op, payload: { ...op.payload, categoryIds: op.payload.categoryIds.map(id => id === nextOp.targetId ? realIdStr : id) } }
              }
              return op
            }
            completedOp = { ...nextOp, targetId: realIdStr }
            deps.remapUndoSnapshot?.(nextOp.entity, nextOp.targetId, realIdStr)
            next = next.map(remapOp)
            deps.mutateFailedOps?.(failed => failed.map(remapOp))
          }
          return next
        })

        deps.addRecentlyCompleted({ ...completedOp, isCompleted: true })
        if (completedOp.type === 'update' || completedOp.type === 'delete') {
          deps.mutateFailedOps?.(failed => failed.some(refused => isSupersededBy(refused, completedOp))
            ? failed.filter(refused => !isSupersededBy(refused, completedOp))
            : failed)
        }

        clearBackoffAttempts()
        deps.setSyncIssue(null)
        processedAny = true
        successfulOps.push({ op: completedOp, result })

        deps.setActiveSyncId(null)

        const toastMsg = deps.getSyncSuccessToast(nextOp)
        if (toastMsg) {
          const undoAction = nextOp.isUndo ? undefined : deps.buildUndoAction(nextOp, result)
          deps.emitToast(toastMsg, undoAction)
        }
      } catch (err: unknown) {
        deps.setActiveSyncOpIds?.(undefined)
        const status = getStatus(err)
        const authError = isAuthError(err)
        const lockError = isLockError(err)
        const isJustLoggedIn = deps.now() - deps.getLastUnlockedTime() < JUST_LOGGED_IN_WINDOW_MS
        const isIdempotentMissingDelete = status === 404 &&
          (nextOp.type === 'delete' || nextOp.type === 'unpurchase' || nextOp.type === 'bulkDelete' || nextOp.type === 'undoRepayment')

        if (!isIdempotentMissingDelete) {
          console.error(`Failed to sync ${nextOp.entity}:${nextOp.type}:`, err)
        }
        const isPermanentError = status !== undefined && status >= 400 && status < 500
          && status !== 401 && status !== 423 && !RETRYABLE_CLIENT_STATUSES.has(status)
        const online = isOnline()
        const isConnectionFailure = isNetworkFailure(err, online)
        const isServerWaking = isServiceWakeFailure(status) || status === 429

        if (isIdempotentMissingDelete) {
          deps.mutateQueue(prev => prev.filter(item => item.id !== nextOp.id))
          deps.addRecentlyCompleted({ ...nextOp, isCompleted: true })
          deps.setSyncIssue(null)
          deps.setActiveSyncId(null)
          processedAny = true
          successfulOps.push({ op: nextOp, result: undefined })
          const toastMsg = deps.getSyncSuccessToast(nextOp)
          if (toastMsg) deps.emitToast(toastMsg, undefined)
          continue
        } else if (authError && !isJustLoggedIn) {
          deps.onAuthError()
          break
        } else if (lockError) {
          deps.onLockError()
          break
        } else if (authError) {
          deps.setSyncIssue({ message: 'Your session is still reconnecting.', status })
          deps.setBackoff(deps.now() + AUTH_RACE_BACKOFF_MS)
          break
        } else if (isConnectionFailure || isServerWaking) {
          deps.setSyncIssue(describeSyncIssue(err, online))
          deps.setBackoff(online ? scheduleBackoff(err) : 0)
          break
        } else if (isPermanentError && withRefusedAddCorrected(deps.getQueue(), nextOp)) {
          deps.mutateQueue(prev => withRefusedAddCorrected(prev, nextOp) ?? prev)
          deps.setSyncIssue(null)
          continue
        } else if (isPermanentError) {
          // Bulk creation stops at the first invalid row; earlier rows may already be committed.
          // Refresh canonical balances even when the whole operation moves to failed work.
          if ((nextOp.entity === 'transaction' && nextOp.type === 'bulkAdd')
            || (nextOp.entity === 'settings' && ['darkMode', 'hideSensitive'].includes(nextOp.targetId))) {
            processedAny = true
            needsCanonicalRefresh = true
          }
          deps.emitFailureToast(nextOp, err)
          deps.mutateQueue(prev => prev.filter(item => item.id !== nextOp.id))
          deps.addFailedOp({
            ...nextOp,
            retryCount: (nextOp.retryCount || 0) + 1,
            lastError: getErrorMessage(err, String(err)),
            ...accountReviewFlags(err, nextOp),
          })
          deps.setSyncIssue(null)
          continue
        } else {
          const updatedRetryCount = (nextOp.retryCount || 0) + 1
          if (updatedRetryCount >= MAX_RETRIES) {
            if ((nextOp.entity === 'transaction' && nextOp.type === 'bulkAdd')
              || (nextOp.entity === 'settings' && ['darkMode', 'hideSensitive'].includes(nextOp.targetId))) {
              processedAny = true
              needsCanonicalRefresh = true
            }
            deps.emitFailureToast(nextOp, err)
            deps.mutateQueue(prev => prev.filter(item => item.id !== nextOp.id))
            deps.addFailedOp({
              ...nextOp,
              retryCount: updatedRetryCount,
              lastError: getErrorMessage(err, String(err)),
              ...accountReviewFlags(err, nextOp),
            })
            deps.setSyncIssue(null)
            continue
          } else {
            deps.mutateQueue(prev => prev.map(item =>
              item.id === nextOp.id ? { ...item, retryCount: updatedRetryCount } : item
            ))
            deps.setSyncIssue(describeSyncIssue(err, online))
            deps.setBackoff(scheduleBackoff(err))
            break
          }
        }
      }
    }

    const retainedOps = deps.getRecentlyCompleted?.() ?? []
    const completedOps = mergeCompletedOps(retainedOps, successfulOps)
    if ((processedAny || completedOps.length > 0) && deps.now() >= deps.getBackoffUntil()) {
      const shouldRefresh = needsCanonicalRefresh || (deps.shouldRefresh?.(completedOps) ?? true)
      if (!shouldRefresh) {
        deps.removeRecentlyCompleted(new Set(completedOps.map(({ op }) => op.id)))
      } else {
        let refreshSucceeded = false
        try {
          const hints = hintCollection.finish()
          await deps.refresh(completedOps, needsCanonicalRefresh ? { ...hints, requiresFull: true } : hints)
          refreshSucceeded = true
        } catch (refreshErr) {
          const isSuperseded = getErrorName(refreshErr) === 'AbortError'
          const isRefreshAuthError = !isSuperseded && isAuthError(refreshErr)
          const isRefreshLockError = !isSuperseded && isLockError(refreshErr)
          const isJustLoggedIn = deps.now() - deps.getLastUnlockedTime() < JUST_LOGGED_IN_WINDOW_MS
          if (!isSuperseded) console.error('Post-sync dashboard refresh failed:', refreshErr)

          if (isSuperseded) {
            // Superseded by newer load
          } else if (isRefreshAuthError && !isJustLoggedIn) {
            if (deps.clearRecentlyCompleted) deps.clearRecentlyCompleted()
            else deps.removeRecentlyCompleted(new Set(completedOps.map(({ op }) => op.id)))
            deps.onAuthError()
          } else if (isRefreshLockError) {
            if (deps.clearRecentlyCompleted) deps.clearRecentlyCompleted()
            else deps.removeRecentlyCompleted(new Set(completedOps.map(({ op }) => op.id)))
            deps.onLockError()
          } else {
            deps.setSyncIssue(describeSyncIssue(refreshErr, isOnline()))
            deps.setBackoff(isRefreshAuthError
              ? deps.now() + AUTH_RACE_BACKOFF_MS
              : scheduleBackoff(refreshErr))
          }
        }

        if (refreshSucceeded) {
          deps.setSyncIssue(null)
          clearBackoffAttempts()
          if (deps.clearRecentlyCompleted) {
            deps.clearRecentlyCompleted()
          } else {
            deps.removeRecentlyCompleted(new Set(completedOps.map(({ op }) => op.id)))
          }
        }
      }
    }
  } finally {
    hintCollection.dispose()
    deps.setActiveSyncOpIds?.(undefined)
    deps.onSettled()
    deps.setSyncing(false)
    const queue = deps.getQueue()
    const nextOp = queue[0]
    const editingId = deps.getEditingPendingId()
    const isEditing = nextOp && (nextOp.targetId === editingId || nextOp.id === editingId)
    const isBackedOff = deps.now() < deps.getBackoffUntil()
    const hasPendingRefresh = (deps.getRecentlyCompleted?.().length ?? 0) > 0

    if ((queue.length > 0 || hasPendingRefresh) && !isEditing && !isBackedOff && isOnline()) {
      deps.reTrigger()
    }
  }
}
