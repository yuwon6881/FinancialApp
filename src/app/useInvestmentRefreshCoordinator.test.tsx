import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as api from '../lib/api'
import { reconcileInvestmentViews } from '../lib/investmentSync'
import type { QueuedOp } from '../lib/outbox'
import { useInvestmentRefreshCoordinator } from './useInvestmentRefreshCoordinator'

vi.mock('@capacitor/app', () => ({
  App: { addListener: vi.fn(async () => ({ remove: vi.fn() })) },
}))

const freshAllocation = {
  freshness: { isStale: false, hasMissingData: false },
} as Awaited<ReturnType<typeof api.fetchInvestmentAllocation>>

const staleAllocation = {
  freshness: { isStale: true, hasMissingData: false },
} as Awaited<ReturnType<typeof api.fetchInvestmentAllocation>>

describe('useInvestmentRefreshCoordinator', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it('does not spend a market refresh request when allocation data is fresh', async () => {
    vi.spyOn(api, 'fetchInvestmentAllocation').mockResolvedValue(freshAllocation)
    const refresh = vi.spyOn(api, 'refreshInvestmentMarketDataAutomatically')

    renderHook(() => useInvestmentRefreshCoordinator(true, false))

    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalledTimes(1))
    expect(refresh).not.toHaveBeenCalled()
  })

  it('refreshes stale data and coalesces immediate resume events behind a cooldown', async () => {
    vi.spyOn(api, 'fetchInvestmentAllocation')
      .mockResolvedValueOnce(staleAllocation)
      .mockResolvedValue(freshAllocation)
    vi.spyOn(api, 'refreshInvestmentMarketDataAutomatically').mockResolvedValue({
      complete: true,
      updated: 1,
      total: 1,
    } as never)

    renderHook(() => useInvestmentRefreshCoordinator(true, false))

    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalledTimes(2))
    expect(api.refreshInvestmentMarketDataAutomatically).toHaveBeenCalledTimes(1)

    act(() => window.dispatchEvent(new Event('pageshow')))
    await act(async () => Promise.resolve())

    expect(api.fetchInvestmentAllocation).toHaveBeenCalledTimes(2)
    expect(api.refreshInvestmentMarketDataAutomatically).toHaveBeenCalledTimes(1)
  })

  it('lets a save finish while prices wait for the provider, and shows the newest plan', async () => {
    const plan = (name: string, isStale: boolean) => ({ ...staleAllocation, name, freshness: { isStale, hasMissingData: false } }) as never
    const read = vi.spyOn(api, 'fetchInvestmentAllocation').mockResolvedValue(plan('before', true))
    const refresh = vi.spyOn(api, 'refreshInvestmentMarketDataAutomatically').mockResolvedValue({
      complete: false, updated: 0, total: 0, retryAfterSeconds: 3600,
    } as never)
    const { result, unmount } = renderHook(() => useInvestmentRefreshCoordinator(true, false))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))

    read.mockResolvedValue(plan('after', true))
    await act(() => reconcileInvestmentViews())
    expect(result.current).toMatchObject({ name: 'after' })

    // The same while another refresh is already waiting its turn, and neither asks the provider again yet.
    read.mockResolvedValue(plan('latest', true))
    await act(() => reconcileInvestmentViews())
    expect(result.current).toMatchObject({ name: 'latest' })
    expect(refresh).toHaveBeenCalledTimes(1)
    unmount()
    await act(async () => Promise.resolve())
  })

  it('refreshes prices once more for a change saved while they were being read', async () => {
    vi.spyOn(api, 'fetchInvestmentAllocation').mockResolvedValue(staleAllocation)
    let finishFirst: (value: never) => void = () => undefined
    const refresh = vi.spyOn(api, 'refreshInvestmentMarketDataAutomatically')
      .mockReturnValueOnce(new Promise(resolve => { finishFirst = resolve as never }))
      .mockResolvedValue({ complete: true, updated: 1, total: 1 } as never)
    const { unmount } = renderHook(() => useInvestmentRefreshCoordinator(true, false))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1))

    await act(async () => { await Promise.all([reconcileInvestmentViews(), reconcileInvestmentViews()]) })
    expect(refresh).toHaveBeenCalledTimes(1)
    await act(async () => finishFirst({ complete: true, updated: 1, total: 1 } as never))
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(2))
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })
    expect(refresh).toHaveBeenCalledTimes(2)
    unmount()
  })

  it('reads the plan again when the server turns an investment change down', async () => {
    vi.spyOn(api, 'fetchInvestmentAllocation').mockResolvedValue(freshAllocation)
    const forget = vi.spyOn(api, 'forgetInvestmentReads')
    const failure = (id: string, entity: string) =>
      ({ id, entity, type: 'update', targetId: 'three-fund', createdAt: 1, retryCount: 0 }) as QueuedOp
    // One left over from last time says nothing new.
    const { rerender } = renderHook(({ failed }) => useInvestmentRefreshCoordinator(true, false, failed), {
      initialProps: { failed: [failure('old', 'investmentPlan')] },
    })
    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalledTimes(1))

    rerender({ failed: [failure('old', 'investmentPlan'), failure('a', 'transaction')] })
    expect(forget).not.toHaveBeenCalled()

    rerender({ failed: [failure('old', 'investmentPlan'), failure('b', 'investmentPlan')] })
    await waitFor(() => expect(api.fetchInvestmentAllocation).toHaveBeenCalledTimes(2))
    expect(forget).toHaveBeenCalledTimes(1)
  })
})
