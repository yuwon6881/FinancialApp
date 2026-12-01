import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { CashFlowForecast } from '../../../types'
import { fetchCashFlowForecast } from '../../../lib/api/forecast'
import { FINANCIAL_CATCH_UP_EVENT } from '../../../lib/refreshSlices'
import { useForecastView } from './useForecastView'

vi.mock('../../../lib/api/forecast', () => ({ fetchCashFlowForecast: vi.fn() }))

afterEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
})

const forecastWith = (marker: number) => ({ marker } as unknown as CashFlowForecast)

it('clears a failed first load once a background recalculation succeeds', async () => {
  const fetchForecast = vi.mocked(fetchCashFlowForecast).mockRejectedValue(new Error('offline'))
  const { result } = renderHook(() => useForecastView('account', 'MYR'))
  await waitFor(() => expect(result.current.error).not.toBeNull())

  fetchForecast.mockResolvedValue(forecastWith(3))
  act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })
  await waitFor(() => expect(result.current.forecast).toEqual(forecastWith(3)))
  expect(result.current.error).toBeNull()
})

it('recalculates the open forecast quietly when another device changes the account', async () => {
  const fetchForecast = vi.mocked(fetchCashFlowForecast).mockResolvedValue(forecastWith(1))
  const { result } = renderHook(() => useForecastView('account', 'MYR'))
  await waitFor(() => expect(result.current.forecast).toEqual(forecastWith(1)))

  fetchForecast.mockResolvedValue(forecastWith(2))
  act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })

  // The current forecast stays visible while the new one is calculated.
  expect(result.current.isLoading).toBe(false)
  await waitFor(() => expect(result.current.forecast).toEqual(forecastWith(2)))
  expect(fetchForecast).toHaveBeenLastCalledWith(result.current.scenario, expect.any(AbortSignal))

  // A failed refresh keeps the last forecast rather than replacing it with an error.
  fetchForecast.mockRejectedValue(new Error('offline'))
  act(() => { window.dispatchEvent(new Event(FINANCIAL_CATCH_UP_EVENT)) })
  await waitFor(() => expect(fetchForecast).toHaveBeenCalledTimes(3))
  await act(async () => { await Promise.resolve() })
  expect(result.current.forecast).toEqual(forecastWith(2))
  expect(result.current.error).toBeNull()
})
