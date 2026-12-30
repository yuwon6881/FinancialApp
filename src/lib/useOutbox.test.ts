import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useOutbox } from './useOutbox'

describe('useOutbox', () => {
  beforeEach(() => localStorage.clear())

  it('persists a durable mutation before reporting success and fails without changing the queue', () => {
    const { result } = renderHook(() => useOutbox({
      token: null, lastUnlockedTimeRef: { current: 0 }, showToast: vi.fn(),
      onAuthError: vi.fn(), onLockError: vi.fn(), refresh: vi.fn(async () => undefined),
    }))
    act(() => result.current.mutateQueueDurably(previous => result.current.enqueue(previous, 'transaction', 'add', 'capture', { description: 'Cafe' })))
    expect(localStorage.getItem('pending_operations')).toContain('capture')
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('Full') })
    expect(() => result.current.mutateQueueDurably(() => [])).toThrow()
    expect(result.current.getPendingOps()).toHaveLength(1)
    spy.mockRestore()
  })

  it('applies consecutive mutations to the synchronous live queue', () => {
    const lastUnlockedTimeRef = { current: 0 }
    const { result } = renderHook(() => useOutbox({
      token: null,
      lastUnlockedTimeRef,
      showToast: vi.fn(),
      onAuthError: vi.fn(),
      onLockError: vi.fn(),
      refresh: vi.fn(async () => undefined),
    }))

    act(() => {
      result.current.mutateQueue(previous => result.current.enqueue(previous, 'transaction', 'add', 'one', { description: 'One' }))
      result.current.mutateQueue(previous => result.current.enqueue(previous, 'transaction', 'add', 'two', { description: 'Two' }))
    })

    expect(result.current.pendingOps.map(operation => operation.targetId)).toEqual(['one', 'two'])
    expect(result.current.getPendingOps()).toHaveLength(2)
  })

  it('resets queue and failed-state ownership together', () => {
    const { result } = renderHook(() => useOutbox({
      token: null,
      lastUnlockedTimeRef: { current: 0 },
      showToast: vi.fn(),
      onAuthError: vi.fn(),
      onLockError: vi.fn(),
      refresh: vi.fn(async () => undefined),
    }))

    act(() => {
      result.current.mutateQueue(previous => result.current.enqueue(previous, 'category', 'delete', 'one'))
      result.current.setEditingPendingId('one')
      result.current.setDeletingId('one')
      result.current.reset()
    })

    expect(result.current.pendingOps).toEqual([])
    expect(result.current.editingPendingId).toBeNull()
    expect(result.current.deletingId).toBeNull()
  })

  it('surfaces an outbox storage failure without throwing from the effect', async () => {
    const showToast = vi.fn()
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Quota exceeded', 'QuotaExceededError')
    })

    renderHook(() => useOutbox({
      token: null,
      lastUnlockedTimeRef: { current: 0 },
      showToast,
      onAuthError: vi.fn(),
      onLockError: vi.fn(),
      refresh: vi.fn(async () => undefined),
    }))

    await waitFor(() => expect(showToast).toHaveBeenCalledWith(
      expect.stringContaining('could not be saved'),
      'Storage Full',
      'error',
    ))
    setItem.mockRestore()
  })

  describe('with the same account open in two windows', () => {
    const openWindow = (token: string | null = null) => renderHook(() => useOutbox({
      token, lastUnlockedTimeRef: { current: 0 }, showToast: vi.fn(),
      onAuthError: vi.fn(), onLockError: vi.fn(), refresh: vi.fn(async () => undefined),
    })).result
    const hear = (key: string) => act(() => { window.dispatchEvent(new StorageEvent('storage', { key })) })
    const add = (outbox: ReturnType<typeof openWindow>, id: string) => act(() => outbox.current.mutateQueue(previous =>
      outbox.current.enqueue(previous, 'transaction', 'add', id, { description: id })))
    const storedTargets = () => JSON.parse(localStorage.getItem('pending_operations') ?? '[]').map((op: { targetId: string }) => op.targetId)

    it('keeps what each of them entered, even when one never heard of the other', () => {
      const first = openWindow()
      const second = openWindow()
      add(first, 'one')
      add(second, 'two')
      expect(storedTargets()).toEqual(['one', 'two'])
      hear('pending_operations')
      expect(first.current.pendingOps.map(op => op.targetId)).toEqual(['one', 'two'])
    })

    it('shows a change the other window sent until this one has refreshed', () => {
      const first = openWindow()
      const second = openWindow()
      add(first, 'one')
      hear('pending_operations')
      act(() => first.current.mutateQueue(() => []))
      hear('pending_operations')
      expect(second.current.pendingOps).toEqual([])
      expect(second.current.activeOps).toMatchObject([{ targetId: 'one', isCompleted: true }])
    })

    it('shows a change the other window had refused as refused, not as saved', () => {
      const first = openWindow()
      const second = openWindow()
      add(first, 'one')
      hear('pending_operations')
      const refused = first.current.getPendingOps()
      act(() => first.current.mutateQueue(() => []))
      hear('pending_operations')
      act(() => first.current.mutateFailedOps(() => refused))
      hear('failed_operations')
      expect(second.current.activeOps).toEqual([])
      expect(second.current.failedOps).toMatchObject([{ targetId: 'one' }])
    })

    it('leaves the queue in memory alone when the stored one was cleared', () => {
      const first = openWindow()
      add(first, 'one')
      localStorage.removeItem('pending_operations')
      hear('pending_operations')
      expect(first.current.pendingOps).toHaveLength(1)
    })

    it('neither reads nor writes the queue of an account signed in from the other window', () => {
      localStorage.setItem('auth_username', 'first')
      const first = openWindow('token')
      localStorage.setItem('auth_username', 'second')
      localStorage.setItem('pending_operations', JSON.stringify([
        { id: 'op', entity: 'transaction', type: 'add', targetId: 'theirs', payload: {}, createdAt: 1, retryCount: 0 },
      ]))
      hear('pending_operations')
      add(first, 'mine')
      expect(first.current.pendingOps.map(op => op.targetId)).toEqual(['mine'])
      expect(storedTargets()).toEqual(['theirs'])
      expect(() => first.current.mutateQueueDurably(previous => previous)).toThrow('Another account')
    })
  })
})
