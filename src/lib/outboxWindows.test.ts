import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { QueuedOp } from './outbox'
import { adoptOperations, IN_FLIGHT_KEY, inFlightOperationIds, noteInFlightOperations, withDrainTurn } from './outboxWindows'
import { enqueue } from './outboxEnqueue'

const op = (id: string, extra: Partial<QueuedOp> = {}): QueuedOp => ({
  id, entity: 'transaction', type: 'add', targetId: id, payload: { description: id }, createdAt: 1, retryCount: 0, ...extra,
})

beforeEach(() => localStorage.clear())

describe('adoptOperations', () => {
  it('takes the stored queue, keeps what this window could not store and names what is finished', () => {
    expect(adoptOperations([op('sent'), op('unstored'), op('kept')], [op('sent'), op('kept')], [op('kept'), op('new')])).toEqual({
      ops: [op('kept'), op('new'), op('unstored')],
      finished: [op('sent')],
    })
  })
})

describe('operations the other window is sending', () => {
  it('queues an edit of one behind it instead of folding it in, where it would be lost', () => {
    noteInFlightOperations(new Set(['one']))
    const next = enqueue([op('one')], 'transaction', 'update', 'one', { description: 'edited' }, false, inFlightOperationIds())
    expect(next.map(item => [item.type, item.payload?.description])).toEqual([['add', 'one'], ['update', 'edited']])

    noteInFlightOperations(undefined)
    expect(inFlightOperationIds()).toBeUndefined()
    expect(enqueue([op('one')], 'transaction', 'update', 'one', { description: 'edited' }, false, inFlightOperationIds())).toHaveLength(1)
  })

  it('reads a damaged note as none', () => {
    localStorage.setItem(IN_FLIGHT_KEY, '{')
    expect(inFlightOperationIds(new Set(['own']))).toEqual(new Set(['own']))
  })
})

describe('withDrainTurn', () => {
  /** One lock with a queue, as the browser keeps for all windows of one origin. */
  const installLocks = () => {
    let last: Promise<unknown> = Promise.resolve()
    const request = vi.fn((_name: string, options: { signal: AbortSignal }, work: () => Promise<void>) => {
      const turn = last
      const result = new Promise<void>((resolve, reject) => {
        options.signal.addEventListener('abort', () => reject(new DOMException('waited', 'AbortError')))
        void turn.then(() => { if (!options.signal.aborted) work().then(resolve, reject) })
      })
      last = Promise.all([turn, result.catch(() => undefined)])
      return result
    })
    vi.stubGlobal('navigator', { ...navigator, locks: { request } })
    return request
  }
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

  it('lets only one window send at a time', async () => {
    installLocks()
    const order: string[] = []
    let release = () => {}
    const first = withDrainTurn(async () => {
      order.push('first starts')
      await new Promise<void>(resolve => { release = resolve })
      order.push('first ends')
    })
    const second = withDrainTurn(async () => { order.push('second') })
    await vi.waitFor(() => expect(order).toEqual(['first starts']))
    release()
    await Promise.all([first, second])
    expect(order).toEqual(['first starts', 'first ends', 'second'])
  })

  it('goes ahead once the window holding the turn has gone silent, and not while it is still sending', async () => {
    vi.useFakeTimers()
    installLocks()
    void withDrainTurn(() => new Promise<void>(() => {}))
    const second = vi.fn(async () => undefined)
    void withDrainTurn(second)
    await vi.advanceTimersByTimeAsync(50_000)
    noteInFlightOperations(new Set(['still sending']))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(second).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(second).toHaveBeenCalledTimes(1)
  })

  it('simply runs where the browser has no locks, and passes a failure on', async () => {
    vi.stubGlobal('navigator', { ...navigator, locks: undefined })
    await expect(withDrainTurn(async () => { throw new Error('broken') })).rejects.toThrow('broken')
  })
})
