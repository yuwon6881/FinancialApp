import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { useFinancialCatchUp } from './useFinancialCatchUp'
import { subscribeToFinancialRevision } from '../../lib/subscribeToFinancialRevision'
import { beginRefreshHintCollection, FINANCIAL_CATCH_UP_EVENT, REFRESH_SLICES, type RefreshSlice } from '../../lib/refreshSlices'
import { forgetFreshness, noteBootstrap, noteRefresh } from '../../lib/financialFreshness'
import * as apiClient from '../../lib/api/client'

vi.mock('../../lib/subscribeToFinancialRevision', () => ({ subscribeToFinancialRevision: vi.fn() }))

afterEach(() => {
  forgetFreshness()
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

const mark = (revision: number) => `${revision}.20260710.500.abcd1234.Jul2026`

/** Installs the live connection over `loadAll` and returns what the server would call back with. */
async function connectLive(loadAll: () => Promise<true | undefined>, getActiveLoad: () => Promise<unknown> | null = () => null) {
  vi.stubEnv('VITE_NEON_REALTIME_URL', 'wss://live.neon.tech/test')
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible')
  const subscribe = vi.mocked(subscribeToFinancialRevision).mockResolvedValue(undefined)
  const hook = renderHook(() => useFinancialCatchUp({
    token: 'test-session', isLocked: false, selectedMonth: 'Jul', selectedYear: 2026, getActiveLoad, loadAll,
  }))
  await waitFor(() => expect(subscribe).toHaveBeenCalledTimes(1))
  const announced: Array<RefreshSlice[] | null> = []
  const onCatchUp = (event: Event) => announced.push((event as CustomEvent<RefreshSlice[] | null>).detail)
  window.addEventListener(FINANCIAL_CATCH_UP_EVENT, onCatchUp)
  return {
    onRevision: subscribe.mock.calls[0][2],
    announced,
    stop: () => {
      window.removeEventListener(FINANCIAL_CATCH_UP_EVENT, onCatchUp)
      hook.unmount()
    },
  }
}

it('does not load again for the revision the launch already brought', async () => {
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(true)
  const live = await connectLive(loadAll)
  noteBootstrap(mark(7))

  await act(async () => { live.onRevision('7') })
  expect(loadAll).not.toHaveBeenCalled()
  expect(live.announced).toEqual([])

  // Another device's change is not in it, and only the parts never loaded have to come back.
  loadAll.mockImplementation(async () => {
    noteRefresh(mark(8), ['wishlist', 'loans', 'investments', 'documents'], ['wishlist'])
    return true
  })
  await act(async () => { live.onRevision('8') })
  expect(loadAll).toHaveBeenCalledTimes(1)
  expect(loadAll).toHaveBeenLastCalledWith('Jul', 2026, true, false, expect.any(Function), ['loans', 'investments', 'documents'])
  expect(live.announced).toEqual([['wishlist']])
  live.stop()
})

it('lets a save finish its own refresh instead of loading beside it', async () => {
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(true)
  const live = await connectLive(loadAll)
  noteBootstrap(mark(7))

  vi.useFakeTimers()
  try {
    // The live connection hears about the save before the save has its answer.
    const save = beginRefreshHintCollection()
    await act(async () => { live.onRevision('8') })
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(loadAll).not.toHaveBeenCalled()

    noteRefresh(mark(8), ['core'], ['core'])
    save.dispose()
    await act(async () => { await vi.advanceTimersByTimeAsync(100) })
    expect(loadAll).not.toHaveBeenCalled()
    // Views outside the shared refresh still hear what moved.
    expect(live.announced).toEqual([['core']])
  } finally {
    vi.useRealTimers()
    live.stop()
  }
})

it('does not wait forever for a save that cannot finish', async () => {
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(true)
  const live = await connectLive(loadAll)
  noteBootstrap(mark(7))
  vi.useFakeTimers()
  const save = beginRefreshHintCollection()
  try {
    await act(async () => { live.onRevision('8') })
    await act(async () => { await vi.advanceTimersByTimeAsync(16_000) })
    expect(loadAll).toHaveBeenCalledTimes(1)
  } finally {
    save.dispose()
    vi.useRealTimers()
    live.stop()
  }
})

it.each([
  { covers: true, loads: 1 },
  { covers: false, loads: 2 },
])('goes on without a retry when a save cancels the refresh (save brings the change: $covers)', async ({ covers, loads }) => {
  let activeLoad: Promise<unknown> | null = null
  let finishSave = () => {}
  let cancelRefresh = () => {}
  const loadAll = vi.fn<() => Promise<true | undefined>>()
    .mockReturnValueOnce(new Promise(resolve => { cancelRefresh = () => resolve(undefined) }))
    .mockImplementation(async () => {
      noteRefresh(mark(9), REFRESH_SLICES, ['core'])
      return true
    })
  const live = await connectLive(loadAll, () => activeLoad)
  noteBootstrap(mark(7))
  vi.useFakeTimers()
  try {
    await act(async () => { live.onRevision('9') })
    expect(loadAll).toHaveBeenCalledTimes(1)

    // The save's own load takes over, which aborts this one.
    activeLoad = new Promise<void>(resolve => { finishSave = resolve })
    await act(async () => { cancelRefresh() })
    expect(loadAll).toHaveBeenCalledTimes(1)

    noteRefresh(mark(covers ? 9 : 8), ['core'], ['core'])
    activeLoad = null
    await act(async () => { finishSave(); await vi.advanceTimersByTimeAsync(0) })
    // At once, not after the two seconds a failed refresh waits.
    expect(loadAll).toHaveBeenCalledTimes(loads)
    await act(async () => { await vi.advanceTimersByTimeAsync(120_000) })
    expect(loadAll).toHaveBeenCalledTimes(loads)
  } finally {
    vi.useRealTimers()
    live.stop()
  }
})

it('still retries a refresh that failed after comparing', async () => {
  const loadAll = vi.fn<() => Promise<true | undefined>>().mockResolvedValue(undefined)
  const live = await connectLive(loadAll)
  noteBootstrap(mark(7))
  vi.useFakeTimers()
  try {
    await act(async () => { live.onRevision('8') })
    expect(loadAll).toHaveBeenCalledTimes(1)
    // Nobody knows what moved, so every view outside the refresh tries for itself.
    expect(live.announced).toEqual([null])
    await act(async () => { await vi.advanceTimersByTimeAsync(2_000) })
    expect(loadAll).toHaveBeenCalledTimes(2)
  } finally {
    vi.useRealTimers()
    live.stop()
  }
})
