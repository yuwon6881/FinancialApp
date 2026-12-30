import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import type { ToastAction, ToastTone } from '../components/ui/ToastViewport'
import { CACHE_KEYS, getCachedJSON, getCachedOps, setCachedJSON } from './cache'
import {
  enqueue as enqueueOperation,
  sanitizeQueuedOps,
  type DispatchResult,
  type EntityKind,
  type OpType,
  type OutboxPayload,
  type QueuedOp,
} from './outbox'
import { computeBackoffMs } from './outboxRetryConstants'
import { describeSyncIssue, type SuccessfulSyncOp, type SyncIssue } from './outboxDrainHelpers'
import { adoptOperations, inFlightOperationIds, noteInFlightOperations, withDrainTurn } from './outboxWindows'
import type { RefreshHintSummary } from './refreshSlices'
import { releaseUndoSnapshot, remapUndoSnapshotTarget, snapshotForUndo, type RequestSensitiveReveal, type UndoSnapshot } from './undoSnapshots'
import { Eye } from 'lucide-react'
import { triggerHaptic } from './haptics'

const TOAST_STAGGER_MS = 350
const FAILED_OPERATIONS_KEY = 'failed_operations'
/** How long another window gets to send what was entered in it, so its message and Undo show there. */
const OTHER_WINDOW_GRACE_MS = 3_000

const parseOps = (stored: string | null): QueuedOp[] => {
  try {
    return stored ? sanitizeQueuedOps(JSON.parse(stored)) : []
  } catch {
    return []
  }
}

interface UseOutboxOptions {
  token: string | null
  lastUnlockedTimeRef: MutableRefObject<number>
  showToast: (message: string, title?: string, tone?: ToastTone, action?: ToastAction) => void
  onAuthError: () => void
  onLockError: () => void
  onRequestSensitiveReveal?: RequestSensitiveReveal
  /** An Undo of a preference changes the screen at once: no refresh follows these writes. */
  onUndoPreference?: (payload: OutboxPayload) => void
  shouldRefresh?: (successfulOps: ReadonlyArray<SuccessfulSyncOp>) => boolean
  refresh: (successfulOps: ReadonlyArray<SuccessfulSyncOp>, hints?: RefreshHintSummary) => Promise<void>
  onViewFailedOps?: (operation: QueuedOp) => void
}

export interface UseOutboxResult {
  pendingOps: QueuedOp[]
  failedOps: QueuedOp[]
  activeOps: QueuedOp[]
  isBackgroundSyncing: boolean
  activeSyncId: string | null
  deletingId: string | null
  syncCountdownMs: number
  syncIssue: SyncIssue | null
  retrySync: () => void
  editingPendingId: string | null
  enqueue: (
    queue: QueuedOp[],
    entity: EntityKind,
    type: OpType,
    targetId: string,
    payload?: OutboxPayload,
    isUndo?: boolean,
  ) => QueuedOp[]
  mutateQueue: (updater: (previous: QueuedOp[]) => QueuedOp[]) => void
  mutateQueueDurably: (updater: (previous: QueuedOp[]) => QueuedOp[]) => void
  snapshotForUndo: (entity: EntityKind, targetId: string, value: UndoSnapshot | undefined) => void
  processQueue: () => Promise<void>
  setBackgroundSyncing: (value: boolean) => void
  setDeletingId: (id: string | null) => void
  setEditingPendingId: (id: string | null) => void
  discardFailedOp: (id: string) => void
  discardAllFailedOps: () => void
  mutateFailedOps: (updater: (previous: QueuedOp[]) => QueuedOp[]) => void
  getPendingOps: () => QueuedOp[]
  getActiveOps: () => QueuedOp[]
  getFailedOps: () => QueuedOp[]
  reset: () => void
}

export function useOutbox(options: UseOutboxOptions): UseOutboxResult {
  const [pendingOps, setPendingOps] = useState<QueuedOp[]>(() => getCachedOps())
  const [failedOps, setFailedOps] = useState<QueuedOp[]>(() => {
    const raw = getCachedJSON<unknown>(FAILED_OPERATIONS_KEY, [])
    const sanitized = sanitizeQueuedOps(raw)
    if (Array.isArray(raw) && sanitized.length !== raw.length) {
      setCachedJSON(FAILED_OPERATIONS_KEY, sanitized)
    }
    return sanitized
  })
  const [recentlyCompletedOps, setRecentlyCompletedOps] = useState<QueuedOp[]>([])
  const [isBackgroundSyncing, setIsBackgroundSyncing] = useState(false)
  const [activeSyncId, setActiveSyncId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [syncBackoffUntil, setSyncBackoffUntil] = useState(0)
  const [syncCountdownMs, setSyncCountdownMs] = useState(0)
  const [syncIssue, setSyncIssue] = useState<SyncIssue | null>(null)
  const [editingPendingId, setEditingPendingIdState] = useState<string | null>(null)

  const optionsRef = useRef(options)
  const pendingOpsRef = useRef(pendingOps)
  const failedOpsRef = useRef(failedOps)
  const recentlyCompletedOpsRef = useRef(recentlyCompletedOps)
  const editingPendingIdRef = useRef(editingPendingId)
  const syncBackoffUntilRef = useRef(syncBackoffUntil)
  // Consecutive retryable failures, driving the escalating wait. A ref, not state: nothing
  // renders from it, and it must survive the re-renders each backoff change causes.
  const backoffAttemptRef = useRef(0)
  const isSyncingRef = useRef(false)
  const activeSyncOpIdsRef = useRef<ReadonlySet<string> | undefined>(undefined)
  const nextToastAtRef = useRef(0)
  const undoSnapshotsRef = useRef<Map<string, UndoSnapshot>>(new Map())
  const senderRef = useRef<Promise<typeof import('./outboxSender')> | null>(null)
  const mountedRef = useRef(true)
  // What this window last read from or wrote to the device. Anything else found there was put
  // there by another window.
  const storedPendingRef = useRef(localStorage.getItem(CACHE_KEYS.pendingOperations))
  const storedFailedRef = useRef(localStorage.getItem(FAILED_OPERATIONS_KEY))
  /** Whose queue this is. Another window can have signed someone else in since. */
  const ownerRef = useRef<string | null>(null)
  const otherWindowUntilRef = useRef(0)

  useEffect(() => {
    ownerRef.current = options.token ? localStorage.getItem('auth_username') : null
  }, [options.token])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  useEffect(() => {
    optionsRef.current = options
  }, [options])

  const belongsToSomeoneElse = useCallback(() => {
    const signedIn = localStorage.getItem('auth_username')
    return Boolean(ownerRef.current && signedIn && signedIn !== ownerRef.current)
  }, [])

  const store = useCallback((key: string, ops: readonly QueuedOp[], storedRef: MutableRefObject<string | null>) => {
    if (belongsToSomeoneElse()) return true
    const serialized = JSON.stringify(ops)
    if (serialized === storedRef.current && localStorage.getItem(key) === serialized) return true
    if (!setCachedJSON(key, ops)) return false
    storedRef.current = serialized
    return true
  }, [belongsToSomeoneElse])

  /**
   * Takes in what another window stored since this one last looked. Each window used to write back
   * the whole queue it had opened with, so an old one could drop entries made in the other, or send
   * the same ones again.
   */
  const adoptStored = useCallback(() => {
    if (belongsToSomeoneElse()) return
    const failed = localStorage.getItem(FAILED_OPERATIONS_KEY)
    if (failed !== null && failed !== storedFailedRef.current) {
      const next = adoptOperations(failedOpsRef.current, parseOps(storedFailedRef.current), parseOps(failed)).ops
      storedFailedRef.current = failed
      failedOpsRef.current = next
      setFailedOps(next)
    }
    const pending = localStorage.getItem(CACHE_KEYS.pendingOperations)
    if (pending !== null && pending !== storedPendingRef.current) {
      const { ops, finished } = adoptOperations(pendingOpsRef.current, parseOps(storedPendingRef.current), parseOps(pending))
      storedPendingRef.current = pending
      pendingOpsRef.current = ops
      setPendingOps(ops)
      if (ops.length > 0) otherWindowUntilRef.current = Date.now() + OTHER_WINDOW_GRACE_MS
      // Sent by the other window: the rows stay on screen until this one has refreshed too.
      if (finished.length > 0 && navigator.onLine !== false) {
        const next = [...recentlyCompletedOpsRef.current, ...finished.map(op => ({ ...op, isCompleted: true }))]
        recentlyCompletedOpsRef.current = next
        setRecentlyCompletedOps(next)
      }
    }
    // Refused rather than sent.
    const failedIds = new Set(failedOpsRef.current.map(op => op.id))
    if (recentlyCompletedOpsRef.current.some(op => failedIds.has(op.id))) {
      const next = recentlyCompletedOpsRef.current.filter(op => !failedIds.has(op.id))
      recentlyCompletedOpsRef.current = next
      setRecentlyCompletedOps(next)
    }
  }, [belongsToSomeoneElse])

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      const isQueue = event.key === CACHE_KEYS.pendingOperations || event.key === FAILED_OPERATIONS_KEY
      if (isQueue && document.visibilityState !== 'hidden') adoptStored()
    }
    // A window in the background leaves the sending to the one in use, and catches up once it is looked at.
    const onVisible = () => { if (document.visibilityState === 'visible') adoptStored() }
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [adoptStored])

  useEffect(() => {
    pendingOpsRef.current = pendingOps
    if (!store(CACHE_KEYS.pendingOperations, pendingOps, storedPendingRef)) {
      optionsRef.current.showToast(
        'Pending changes could not be saved on this device. Free some storage and try again.',
        'Storage Full',
        'error',
      )
    }
  }, [pendingOps, store])

  useEffect(() => {
    failedOpsRef.current = failedOps
    if (!store(FAILED_OPERATIONS_KEY, failedOps, storedFailedRef)) {
      optionsRef.current.showToast(
        'Failed sync items could not be saved on this device. Free some storage and try again.',
        'Storage Full',
        'error',
      )
    }
  }, [failedOps, store])

  useEffect(() => {
    editingPendingIdRef.current = editingPendingId
  }, [editingPendingId])

  useEffect(() => {
    syncBackoffUntilRef.current = syncBackoffUntil
    if (!syncBackoffUntil) {
      setSyncCountdownMs(0)
      return
    }
    let id = 0
    const tick = () => {
      const remaining = Math.max(0, syncBackoffUntil - Date.now())
      setSyncCountdownMs(remaining)
      if (!remaining && id) { window.clearInterval(id); id = 0 }
    }
    id = syncBackoffUntil > Date.now() ? window.setInterval(tick, 1000) : 0
    tick()
    return () => window.clearInterval(id)
  }, [syncBackoffUntil])

  const enqueue = useCallback<UseOutboxResult['enqueue']>((queue, entity, type, targetId, payload, isUndo) => {
    return enqueueOperation(queue, entity, type, targetId, payload, isUndo, inFlightOperationIds(activeSyncOpIdsRef.current))
  }, [])

  // Stored in the same step, so another window never sees a queue older than the one on this screen.
  // A device with no room left is reported by the effect above, which tries once more.
  const mutateQueue = useCallback((updater: (previous: QueuedOp[]) => QueuedOp[]) => {
    adoptStored()
    const next = updater(pendingOpsRef.current)
    pendingOpsRef.current = next
    store(CACHE_KEYS.pendingOperations, next, storedPendingRef)
    setPendingOps(next)
  }, [adoptStored, store])

  const mutateQueueDurably = useCallback((updater: (previous: QueuedOp[]) => QueuedOp[]) => {
    adoptStored()
    if (belongsToSomeoneElse()) throw new Error('Another account is signed in on this device now. Reload the app to continue.')
    const next = updater(pendingOpsRef.current)
    if (!store(CACHE_KEYS.pendingOperations, next, storedPendingRef)) throw new Error('Could not store this transaction on the device. Free some space and try again.')
    pendingOpsRef.current = next
    setPendingOps(next)
  }, [adoptStored, belongsToSomeoneElse, store])

  const mutateFailedOps = useCallback((updater: (previous: QueuedOp[]) => QueuedOp[]) => {
    adoptStored()
    const next = updater(failedOpsRef.current)
    failedOpsRef.current = next
    store(FAILED_OPERATIONS_KEY, next, storedFailedRef)
    setFailedOps(next)
  }, [adoptStored, store])

  const setEditingPendingId = useCallback((id: string | null) => {
    editingPendingIdRef.current = id
    setEditingPendingIdState(id)
  }, [])

  const captureUndo = useCallback((entity: EntityKind, targetId: string, value: UndoSnapshot | undefined) => {
    snapshotForUndo(undoSnapshotsRef.current, entity, targetId, value)
  }, [])

  const createUndo = useCallback((
    buildUndoAction: typeof import('./undo').buildUndoAction, op: QueuedOp, result: DispatchResult,
  ) => {
    return buildUndoAction(undoSnapshotsRef.current, op, result, (entity, type, targetId, payload) => {
      mutateQueue(previous => enqueue(previous, entity, type, targetId, payload, true))
      if (payload && (targetId === 'darkMode' || targetId === 'hideSensitive')) optionsRef.current.onUndoPreference?.(payload)
    }, options.onRequestSensitiveReveal)
  }, [enqueue, mutateQueue, options.onRequestSensitiveReveal])

  const sessionGenRef = useRef(0)
  const isWaitingForTurnRef = useRef(false)
  const processQueueRef = useRef<() => void>(() => undefined)
  const processQueue = useCallback(async () => {
    const current = optionsRef.current
    if (!current.token) return
    const drainGen = sessionGenRef.current
    const isCurrentSession = () => mountedRef.current && sessionGenRef.current === drainGen
    let sender: typeof import('./outboxSender')
    try {
      sender = await (senderRef.current ??= import('./outboxSender'))
    } catch (error) {
      // Let go of, so the next try asks for the file again. Kept, one dropped connection would have
      // stopped every later change from being sent until the app was reopened.
      senderRef.current = null
      if (!isCurrentSession()) return
      const until = Date.now() + computeBackoffMs(backoffAttemptRef.current++)
      syncBackoffUntilRef.current = until
      setSyncBackoffUntil(until)
      setSyncIssue(describeSyncIssue(error, navigator.onLine !== false))
      return
    }
    // The turn can take a while to come round; everything below reads the queue as it is by then.
    if (!isCurrentSession() || isSyncingRef.current || isWaitingForTurnRef.current) return
    isWaitingForTurnRef.current = true
    await withDrainTurn(async () => {
      isWaitingForTurnRef.current = false
      if (!isCurrentSession() || belongsToSomeoneElse()) return
      adoptStored()
      await sender.drainQueue({
        token: current.token,
        now: Date.now,
        getQueue: () => (isCurrentSession() ? pendingOpsRef.current : []),
        isOnline: () => typeof navigator === 'undefined' || navigator.onLine !== false,
        getRecentlyCompleted: () => (isCurrentSession() ? recentlyCompletedOpsRef.current : []),
        getEditingPendingId: () => editingPendingIdRef.current,
        getBackoffUntil: () => syncBackoffUntilRef.current,
        getBackoffAttempt: () => backoffAttemptRef.current,
        setBackoffAttempt: attempt => { if (isCurrentSession()) backoffAttemptRef.current = attempt },
        getLastUnlockedTime: () => current.lastUnlockedTimeRef.current,
        isSyncing: () => isSyncingRef.current,
        mutateQueue: updater => { if (isCurrentSession()) mutateQueue(updater) },
        mutateFailedOps: updater => { if (isCurrentSession()) mutateFailedOps(updater) },
        resolveDispatch: op => sender.DISPATCH[`${op.entity}:${op.type}`],
        setSyncing: value => {
          isSyncingRef.current = value
          if (mountedRef.current) setIsBackgroundSyncing(value)
        },
        setActiveSyncId: id => {
          if (isCurrentSession()) setActiveSyncId(id)
        },
        setActiveSyncOpIds: ids => {
          if (!isCurrentSession()) return
          activeSyncOpIdsRef.current = ids
          noteInFlightOperations(ids)
        },
        setSyncIssue: issue => {
          if (isCurrentSession()) setSyncIssue(issue)
        },
        setBackoff: until => {
          if (!isCurrentSession()) return
          syncBackoffUntilRef.current = until
          setSyncBackoffUntil(until)
        },
        addRecentlyCompleted: op => {
          if (!isCurrentSession()) return
          const next = [...recentlyCompletedOpsRef.current, op]
          recentlyCompletedOpsRef.current = next
          setRecentlyCompletedOps(next)
        },
        removeRecentlyCompleted: ids => {
          if (!isCurrentSession()) return
          const next = recentlyCompletedOpsRef.current.filter(op => !ids.has(op.id))
          recentlyCompletedOpsRef.current = next
          setRecentlyCompletedOps(next)
        },
        clearRecentlyCompleted: () => {
          if (!isCurrentSession()) return
          recentlyCompletedOpsRef.current = []
          setRecentlyCompletedOps([])
        },
        addFailedOp: op => {
          if (!isCurrentSession()) return
          // Terminal for this attempt: release the snapshot so it can never be mistaken for a later
          // edit's "before" state. A retry of this op still has its own persisted payload snapshot.
          releaseUndoSnapshot(undoSnapshotsRef.current, op.entity, op.targetId)
          mutateFailedOps(previous => [...previous, op])
        },
        getSyncSuccessToast: sender.getSyncSuccessToast,
        buildUndoAction: (op, result) => createUndo(sender.buildUndoAction, op, result),
        remapUndoSnapshot: (entity, fromTargetId, toTargetId) => {
          if (isCurrentSession()) remapUndoSnapshotTarget(undoSnapshotsRef.current, entity, fromTargetId, toTargetId)
        },
        emitToast: (copy, action) => {
          if (!isCurrentSession()) return
          const now = Date.now()
          const showAt = Math.max(now, nextToastAtRef.current)
          nextToastAtRef.current = showAt + TOAST_STAGGER_MS
          window.setTimeout(() => {
            if (isCurrentSession()) current.showToast(copy.message, copy.title, copy.tone, action)
          }, showAt - now)
        },
        emitFailureToast: (op, err) => {
          if (!isCurrentSession()) return
          // Quote the server's reason. A bulk move is atomic, so one stale row rejects the whole
          // batch; without the reason the user sees every row snap back and cannot tell why.
          const reason = err instanceof Error && err.message.trim() ? ` ${err.message.trim()}` : ''
          void triggerHaptic([25, 45, 25])
          current.showToast(`Couldn't sync ${sender.describeFailedOp(op)} — removed from queue.${reason}`, 'Sync Failed', 'error', {
            label: 'View',
            icon: Eye,
            onAction: () => current.onViewFailedOps?.(op),
          })
        },
        onAuthError: () => { if (isCurrentSession()) current.onAuthError() },
        onLockError: () => {
          if (!isCurrentSession()) return
          syncBackoffUntilRef.current = 0
          setSyncBackoffUntil(0)
          setSyncIssue(null)
          current.onLockError()
        },
        shouldRefresh: current.shouldRefresh ?? (successfulOps => successfulOps.some(({ op }) =>
          op.entity !== 'settings' || !['darkMode', 'hideSensitive', 'summarySeen', 'selectedPeriod'].includes(op.targetId)
        )),
        refresh: async (successfulOps, hints) => {
          if (!isCurrentSession()) return
          await current.refresh(successfulOps, hints)
        },
        onSettled: () => {
          if (!mountedRef.current) return
          setActiveSyncId(null)
          setDeletingId(null)
        },
        reTrigger: () => { if (isCurrentSession()) processQueueRef.current() },
      })
    }).finally(() => { isWaitingForTurnRef.current = false })
  }, [adoptStored, belongsToSomeoneElse, createUndo, mutateFailedOps, mutateQueue])

  const retrySync = useCallback(() => {
    if (navigator.onLine === false || isSyncingRef.current || editingPendingIdRef.current) return
    if (syncIssue?.waitForServer && Date.now() < syncBackoffUntilRef.current) return
    syncBackoffUntilRef.current = 0
    setSyncBackoffUntil(0)
    void processQueue()
  }, [processQueue, syncIssue])

  useEffect(() => {
    processQueueRef.current = () => { void processQueue() }
  }, [processQueue])

  useEffect(() => {
    if (!options.token || (pendingOps.length === 0 && recentlyCompletedOps.length === 0)) return
    if (editingPendingId) return
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return
    if (Date.now() < syncBackoffUntil) {
      const timer = window.setTimeout(() => {
        syncBackoffUntilRef.current = 0
        setSyncBackoffUntil(0)
      }, syncBackoffUntil - Date.now())
      return () => window.clearTimeout(timer)
    }
    const wait = otherWindowUntilRef.current - Date.now()
    if (wait > 0) {
      const timer = window.setTimeout(() => processQueueRef.current(), wait)
      return () => window.clearTimeout(timer)
    }
    void processQueue()
  }, [options.token, pendingOps, recentlyCompletedOps, syncBackoffUntil, editingPendingId, processQueue])

  useEffect(() => {
    const handleOnline = () => {
      syncBackoffUntilRef.current = 0
      setSyncBackoffUntil(0)
      // Connectivity returning is new information, so the escalated wait built up while
      // offline must not be charged to the first attempt after it.
      backoffAttemptRef.current = 0
      processQueueRef.current()
    }
    window.addEventListener('online', handleOnline)
    return () => window.removeEventListener('online', handleOnline)
  }, [])

  const discardFailedOp = useCallback((id: string) => {
    mutateFailedOps(previous => previous.filter(op => op.id !== id))
  }, [mutateFailedOps])
  const discardAllFailedOps = useCallback(() => mutateFailedOps(() => []), [mutateFailedOps])
  const getPendingOps = useCallback(() => pendingOpsRef.current, [])
  const getActiveOps = useCallback(
    () => [...pendingOpsRef.current, ...recentlyCompletedOpsRef.current],
    [],
  )
  const getFailedOps = useCallback(() => failedOpsRef.current, [])
  const reset = useCallback(() => {
    sessionGenRef.current += 1
    isWaitingForTurnRef.current = false
    activeSyncOpIdsRef.current = undefined
    noteInFlightOperations(undefined)
    mutateQueue(() => [])
    mutateFailedOps(() => [])
    recentlyCompletedOpsRef.current = []
    setRecentlyCompletedOps([])
    setEditingPendingId(null)
    setDeletingId(null)
    syncBackoffUntilRef.current = 0
    setSyncBackoffUntil(0)
    setSyncIssue(null)
    backoffAttemptRef.current = 0
    undoSnapshotsRef.current.clear()
  }, [mutateFailedOps, mutateQueue, setEditingPendingId])
  const activeOps = useMemo(() => [...pendingOps, ...recentlyCompletedOps], [pendingOps, recentlyCompletedOps])

  return {
    mutateQueueDurably,
    pendingOps,
    failedOps,
    activeOps,
    isBackgroundSyncing,
    activeSyncId,
    deletingId,
    syncCountdownMs,
    syncIssue,
    retrySync,
    editingPendingId,
    enqueue,
    mutateQueue,
    snapshotForUndo: captureUndo,
    processQueue,
    setBackgroundSyncing: setIsBackgroundSyncing,
    setDeletingId,
    setEditingPendingId,
    discardFailedOp,
    discardAllFailedOps,
    mutateFailedOps,
    getPendingOps,
    getActiveOps,
    getFailedOps,
    reset,
  }
}
