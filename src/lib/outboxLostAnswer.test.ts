import { describe, expect, it, vi } from 'vitest'
import { drainQueue, type DrainQueueDeps } from './outboxSync'
import { enqueue } from './outboxEnqueue'
import type { DispatchResult, QueuedOp } from './outbox'

/**
 * A server that saves the first copy of a new entry it gets and answers a repeat of the same id
 * with what it has, as the real one does, behind a connection that can drop the answer.
 */
function phoneAndServer(refuses: (row: Record<string, unknown>) => string | undefined = () => undefined) {
  const saved = new Map<string, Record<string, unknown>>()
  const refused: QueuedOp[] = []
  let queue: QueuedOp[] = []
  let dropsAnswer = false
  const send = vi.fn(async (op: QueuedOp): Promise<DispatchResult> => {
    if (op.type === 'delete') saved.delete(op.targetId)
    else if (op.type === 'update') {
      if (!saved.has(op.targetId)) throw Object.assign(new Error('Not found'), { status: 404 })
      saved.set(op.targetId, { ...saved.get(op.targetId), ...op.payload })
    } else {
      const reason = refuses(op.payload ?? {})
      if (reason && !saved.has(op.targetId)) throw Object.assign(new Error(reason), { status: 400 })
      if (!saved.has(op.targetId)) saved.set(op.targetId, { ...op.payload })
    }
    if (dropsAnswer) throw new TypeError('Failed to fetch')
    return { id: op.targetId }
  })
  const drain = () => {
    let backoff = 0
    const deps: DrainQueueDeps = {
      token: 'tok', now: () => 1_000_000, getQueue: () => queue, isOnline: () => true, random: () => 0.5,
      getEditingPendingId: () => null, getBackoffUntil: () => backoff, getLastUnlockedTime: () => 0, isSyncing: () => false,
      mutateQueue: updater => { queue = updater(queue) },
      resolveDispatch: op => op.type === 'bulkAdd' ? undefined : send,
      setSyncing: () => {}, setActiveSyncId: () => {}, setSyncIssue: () => {}, setBackoff: until => { backoff = until },
      addRecentlyCompleted: () => {}, removeRecentlyCompleted: () => {}, addFailedOp: op => { refused.push(op) },
      getSyncSuccessToast: () => null, buildUndoAction: () => undefined, emitToast: () => {}, emitFailureToast: () => {},
      onAuthError: () => {}, onLockError: () => {}, refresh: async () => {}, onSettled: () => {}, reTrigger: () => {},
    }
    return drainQueue(deps)
  }
  return {
    saved, refused, send, drain,
    get queue() { return queue },
    loseTheAnswer: async () => { dropsAnswer = true; await drain(); dropsAnswer = false },
    change: (type: QueuedOp['type'], payload?: Record<string, unknown>) => { queue = enqueue(queue, 'transaction', type, 'tx-1', payload) },
  }
}

describe('a new entry whose answer got lost on the way back', () => {
  it('still takes the correction made before the retry', async () => {
    const phone = phoneAndServer()
    phone.change('add', { description: 'Lunch', amount: -12 })
    await phone.loseTheAnswer()
    expect(phone.saved.get('tx-1')).toMatchObject({ amount: -12 })

    phone.change('update', { description: 'Lunch', amount: -21 })
    phone.change('update', { description: 'Lunch with Mei', amount: -21 })
    expect(phone.queue.map(op => op.type)).toEqual(['add', 'update'])
    await phone.drain()

    expect(phone.saved.get('tx-1')).toMatchObject({ description: 'Lunch with Mei', amount: -21 })
    expect(phone.queue).toEqual([])
  })

  it('stays deleted when it was deleted before the retry', async () => {
    const phone = phoneAndServer()
    phone.change('add', { description: 'Lunch', amount: -12 })
    await phone.loseTheAnswer()
    phone.change('update', { amount: -21 })
    phone.change('delete')
    await phone.drain()

    expect(phone.saved.size).toBe(0)
    expect(phone.queue).toEqual([])
  })

  it('is still one simple change while the entry never left the phone', () => {
    const phone = phoneAndServer()
    phone.change('add', { description: 'Lunch', amount: -12 })
    phone.change('update', { amount: -21 })
    expect(phone.queue).toHaveLength(1)
    expect(phone.queue[0].payload).toMatchObject({ amount: -21 })
    phone.change('delete')
    expect(phone.queue).toEqual([])
  })
})

describe('a new entry the server refuses after it was corrected', () => {
  const noFood = (row: Record<string, unknown>) => row.category === 'Food' ? 'That category is gone.' : undefined

  /** The request goes out, never arrives, and the entry is changed before the retry. */
  const unreached = async (phone: ReturnType<typeof phoneAndServer>) => {
    phone.change('add', { description: 'Lunch', category: 'Food', amount: -12 })
    phone.send.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await phone.drain()
    expect(phone.queue[0].wasSent).toBe(true)
  }

  it('is sent again as corrected, since the correction may be what puts it right', async () => {
    const phone = phoneAndServer(noFood)
    await unreached(phone)
    phone.change('update', { category: 'Dining', undoSnapshot: { id: 'tx-1' } })
    await phone.drain()

    expect(phone.refused).toEqual([])
    expect(phone.saved.get('tx-1')).toEqual(expect.objectContaining({ description: 'Lunch', category: 'Dining' }))
    expect(phone.saved.get('tx-1')).not.toHaveProperty('undoSnapshot')
  })

  it('is set aside once, with the newest details, when the correction does not help', async () => {
    const phone = phoneAndServer(noFood)
    await unreached(phone)
    phone.change('update', { amount: -21 })
    await phone.drain()

    expect(phone.queue).toEqual([])
    expect(phone.refused).toHaveLength(1)
    expect(phone.refused[0]).toMatchObject({ type: 'add', payload: { category: 'Food', amount: -21 } })
  })

  it('says nothing when it was deleted in the meantime', async () => {
    const phone = phoneAndServer(noFood)
    await unreached(phone)
    phone.change('delete')
    await phone.drain()

    expect(phone.queue).toEqual([])
    expect(phone.refused).toEqual([])
  })
})

describe('cancelling an operation whose answer got lost on the way back', () => {
  const runLostAnswer = async (initial: QueuedOp[]) => {
    let queue = [...initial]
    const send = vi.fn(async (): Promise<DispatchResult> => {
      throw new TypeError('Failed to fetch')
    })
    let backoff = 0
    await drainQueue({
      token: 'tok', now: () => 1_000_000, getQueue: () => queue, isOnline: () => true, random: () => 0.5,
      getEditingPendingId: () => null, getBackoffUntil: () => backoff, getLastUnlockedTime: () => 0, isSyncing: () => false,
      mutateQueue: updater => { queue = updater(queue) },
      resolveDispatch: op => op.type === 'bulkAdd' ? undefined : send,
      setSyncing: () => {}, setActiveSyncId: () => {}, setSyncIssue: () => {}, setBackoff: until => { backoff = until },
      addRecentlyCompleted: () => {}, removeRecentlyCompleted: () => {}, addFailedOp: () => {},
      getSyncSuccessToast: () => null, buildUndoAction: () => undefined, emitToast: () => {}, emitFailureToast: () => {},
      onAuthError: () => {}, onLockError: () => {}, refresh: async () => {}, onSettled: () => {}, reTrigger: () => {},
    })
    return queue
  }

  it('marks a skipped bill as sent so undoing it after a lost answer still deletes the server skip', async () => {
    const marker = { id: 'skip-tx-1', amount: 0, ledgerCategory: 'Discarded', recurringPaymentId: 'rec-1', recurringOccurrenceDate: '2026-09-15' }
    const queued = enqueue([], 'recurringOccurrence', 'settle', 'rec-1:2026-09-15', {
      recurringPaymentId: 'rec-1', occurrenceDate: '2026-09-15', status: 'Discarded', optimisticTransaction: marker,
    })

    const afterDrop = await runLostAnswer(queued)
    expect(afterDrop[0].wasSent).toBe(true)

    const afterUndo = enqueue(afterDrop, 'transaction', 'delete', 'skip-tx-1', { name: 'Gym', undoSnapshot: marker }, true)
    expect(afterUndo.map(op => `${op.entity}:${op.type}`)).toEqual(['recurringOccurrence:settle', 'transaction:delete'])
  })

  it('marks a reward claim as sent so unclaiming after a lost answer still sends unpurchase', async () => {
    const queued = enqueue([], 'wishlistItem', 'purchase', '42', { name: 'Headphones', price: 200 })

    const afterDrop = await runLostAnswer(queued)
    expect(afterDrop[0].wasSent).toBe(true)

    const afterUnclaim = enqueue(afterDrop, 'wishlistItem', 'unpurchase', '42', { name: 'Headphones' }, true)
    expect(afterUnclaim.map(op => `${op.entity}:${op.type}`)).toEqual(['wishlistItem:purchase', 'wishlistItem:unpurchase'])
  })

  it('marks a delete as sent so re-adding the same id after a lost answer still sends the add', async () => {
    const queued = enqueue([], 'transaction', 'delete', 'tx-9', { description: 'Lunch' })

    const afterDrop = await runLostAnswer(queued)
    expect(afterDrop[0].wasSent).toBe(true)

    const afterRestore = enqueue(afterDrop, 'transaction', 'add', 'tx-9', { description: 'Lunch', amount: -12 }, true)
    expect(afterRestore.map(op => `${op.entity}:${op.type}`)).toEqual(['transaction:delete', 'transaction:add'])
  })
})
