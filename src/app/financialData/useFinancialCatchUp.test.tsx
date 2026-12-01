import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useFinancialCatchUp } from './useFinancialCatchUp'
import { subscribeToFinancialRevision } from '../../lib/subscribeToFinancialRevision'
import { FINANCIAL_CATCH_UP_EVENT, REFRESH_SLICES } from '../../lib/refreshSlices'
import * as apiClient from '../../lib/api/client'

vi.mock('../../lib/subscribeToFinancialRevision', () => ({ subscribeToFinancialRevision: vi.fn() }))

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

it('refreshes for new revisions, queues changes during a fetch, and disconnects when hidden', async () => {
  vi.stubEnv('VITE_NEON_REALTIME_URL', 'wss://live.neon.tech/test')
  const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const subscribe = vi.mocked(subscribeToFinancialRevision).mockResolvedValue(undefined)
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(true)
  const getActiveLoad = () => null
  const hook = renderHook(() => useFinancialCatchUp({
    token: 'test-session', isLocked: false, selectedMonth: 'Jul', selectedYear: 2026, getActiveLoad, loadAll,
  }))
  await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1))
  const [, signal, onRevision] = subscribe.mock.calls[0]

  let completeFirstRefresh = () => {}
  loadAll.mockReturnValueOnce(new Promise<true>(resolve => { completeFirstRefresh = () => resolve(true) }))
  act(() => {
    onRevision('1')
    onRevision('1')
    onRevision('2')
    onRevision('3')
  })
  expect(loadAll).toHaveBeenCalledTimes(1)
  await act(async () => { completeFirstRefresh() })
  expect(loadAll).toHaveBeenCalledTimes(2)

  visibility.mockReturnValue('hidden')
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  expect(signal.aborted).toBe(true)
  act(() => onRevision('4'))
  expect(loadAll).toHaveBeenCalledTimes(2)

  visibility.mockReturnValue('visible')
  act(() => document.dispatchEvent(new Event('visibilitychange')))
  await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(2))
  expect(loadAll).toHaveBeenCalledTimes(3)
  hook.unmount()
  expect(subscribe.mock.calls[1][1].aborted).toBe(true)
})

it('skips focus refreshes while revisions are live and refreshes every slice once they stop', async () => {
  vi.stubEnv('VITE_NEON_REALTIME_URL', 'wss://live.neon.tech/test')
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const subscribe = vi.mocked(subscribeToFinancialRevision).mockResolvedValue(undefined)
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(true)
  const hook = renderHook(() => useFinancialCatchUp({
    token: 'test-session', isLocked: false, selectedMonth: 'Jul', selectedYear: 2026, getActiveLoad: () => null, loadAll,
  }))
  await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1))
  const [, , onRevision, , onInterrupted] = subscribe.mock.calls[0]

  await act(async () => { onRevision('7') })
  expect(loadAll).toHaveBeenCalledTimes(1)
  expect(loadAll).toHaveBeenLastCalledWith('Jul', 2026, true, false, expect.any(Function), REFRESH_SLICES)

  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(loadAll).toHaveBeenCalledTimes(1)

  act(() => onInterrupted())
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(loadAll).toHaveBeenCalledTimes(2)

  // The same revision after recovery is not a change.
  await act(async () => { onRevision('7') })
  expect(loadAll).toHaveBeenCalledTimes(2)
  hook.unmount()
})

it('retries a revision whose refresh failed instead of treating it as seen', async () => {
  vi.stubEnv('VITE_NEON_REALTIME_URL', 'wss://live.neon.tech/test')
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const subscribe = vi.mocked(subscribeToFinancialRevision).mockResolvedValue(undefined)
  // undefined is what loadAll resolves to when it could not commit (offline, server error).
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(undefined)
  const hook = renderHook(() => useFinancialCatchUp({
    token: 'test-session', isLocked: false, selectedMonth: 'Jul', selectedYear: 2026, getActiveLoad: () => null, loadAll,
  }))
  await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1))
  const [, , onRevision] = subscribe.mock.calls[0]

  vi.useFakeTimers()
  try {
    await act(async () => { onRevision('9') })
    expect(loadAll).toHaveBeenCalledTimes(1)

    // The stream is still live, but this device is behind: focus must try again.
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    expect(loadAll).toHaveBeenCalledTimes(2)

    // Untouched, the device retries on its own and stops once a refresh commits.
    loadAll.mockResolvedValue(true)
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(loadAll).toHaveBeenCalledTimes(3)
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(loadAll).toHaveBeenCalledTimes(3)
  } finally {
    vi.useRealTimers()
    hook.unmount()
  }
})

it('clears reused reads before telling open views to reload', async () => {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const clearCachedReads = vi.spyOn(apiClient, 'clearCachedReads')
  const order: string[] = []
  clearCachedReads.mockImplementation(() => { order.push('clear') })
  const onCatchUp = () => order.push('event')
  window.addEventListener(FINANCIAL_CATCH_UP_EVENT, onCatchUp)
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockImplementation(async () => {
    order.push('load')
    return true
  })
  const hook = renderHook(() => useFinancialCatchUp({
    token: 'test-session', isLocked: false, selectedMonth: 'Jul', selectedYear: 2026, getActiveLoad: () => null, loadAll,
  }))
  // Without Realtime configured, a reconnect is the trigger.
  await waitFor(async () => {
    window.dispatchEvent(new Event('online'))
    expect(loadAll).toHaveBeenCalled()
  })
  expect(order.slice(0, 3)).toEqual(['clear', 'event', 'load'])
  window.removeEventListener(FINANCIAL_CATCH_UP_EVENT, onCatchUp)
  hook.unmount()
})
