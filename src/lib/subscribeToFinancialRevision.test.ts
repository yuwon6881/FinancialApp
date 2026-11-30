import { afterEach, expect, it, vi } from 'vitest'
import { ApiError, apiFetch } from './api/client'
import { subscribeToFinancialRevision } from './subscribeToFinancialRevision'

vi.mock('./api/client', async importOriginal => ({
  ...await importOriginal<typeof import('./api/client')>(),
  apiFetch: vi.fn(),
}))
vi.mock('@neon/realtime/client', () => ({
  createRealtimeClient: vi.fn(),
  QueryRefreshController: vi.fn(),
}))

afterEach(() => vi.clearAllMocks())

it.each([401, 423])('stops at once when the session answers %i instead of retrying', async status => {
  vi.mocked(apiFetch).mockRejectedValue(new ApiError(String(status), status))
  const onUnavailable = vi.fn()

  await expect(subscribeToFinancialRevision(
    'wss://live.neon.tech/test', new AbortController().signal, vi.fn(), onUnavailable, vi.fn(),
  )).rejects.toBeInstanceOf(ApiError)
  expect(onUnavailable).toHaveBeenCalledTimes(1)
})

it('stops when Realtime is not configured for this deployment', async () => {
  vi.mocked(apiFetch).mockResolvedValue(new Response(null, { status: 204 }))
  const onUnavailable = vi.fn()

  await expect(subscribeToFinancialRevision(
    'wss://live.neon.tech/test', new AbortController().signal, vi.fn(), onUnavailable, vi.fn(),
  )).rejects.toThrow('Realtime authorization unavailable')
  expect(onUnavailable).toHaveBeenCalledTimes(1)
})
