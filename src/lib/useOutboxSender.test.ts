import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useOutbox } from './useOutbox'

const sending = vi.hoisted(() => ({ isOutOfReach: true, asked: 0 }))
vi.mock('./outboxSender', async importOriginal => {
  sending.asked += 1
  if (sending.isOutOfReach) throw new TypeError('Failed to fetch dynamically imported module')
  const sender = await importOriginal<typeof import('./outboxSender')>()
  return { ...sender, DISPATCH: { ...sender.DISPATCH, 'category:add': async () => ({ id: 'food' }) } }
})

beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers({ shouldAdvanceTime: true })
})
afterEach(() => { vi.useRealTimers() })

it('asks again for the code that sends a change after a dropped connection', async () => {
  const showToast = vi.fn()
  const { result } = renderHook(() => useOutbox({
    token: 'token', lastUnlockedTimeRef: { current: 0 }, showToast,
    onAuthError: vi.fn(), onLockError: vi.fn(), refresh: vi.fn(async () => undefined),
  }))
  act(() => result.current.mutateQueue(previous => result.current.enqueue(previous, 'category', 'add', 'food', { name: 'Food' })))

  await waitFor(() => expect(result.current.syncIssue).not.toBeNull())
  expect(result.current.pendingOps).toHaveLength(1)
  const askedBefore = sending.asked

  sending.isOutOfReach = false
  await act(async () => { await vi.advanceTimersByTimeAsync(20_000) })
  await waitFor(() => expect(result.current.pendingOps).toHaveLength(0))
  expect(sending.asked).toBeGreaterThan(askedBefore)
  expect(result.current.syncIssue).toBeNull()
  await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.stringContaining('Food'), 'Category Added', 'success', expect.anything()))
})
