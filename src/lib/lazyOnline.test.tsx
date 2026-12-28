import { Suspense } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { lazyOnline } from './lazyOnline'

const missingChunk = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
const Real = ({ name }: { name: string }) => <p>Real {name}</p>
const Offline = ({ name }: { name: string }) => <p>{name} needs an internet connection</p>
const loadOffline = () => Promise.resolve({ default: Offline })

afterEach(() => { vi.restoreAllMocks() })

it('explains itself offline and fetches the real screen once the connection is back', async () => {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const load = vi.fn<() => Promise<{ default: typeof Real }>>().mockImplementationOnce(missingChunk)
    .mockResolvedValue({ default: Real })
  const Screen = lazyOnline(load, loadOffline)
  render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Tokens needs an internet connection')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(1)

  onLine.mockReturnValue(true)
  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(await screen.findByText('Real Tokens')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(2)
})

it('tries again when it is next opened, if the connection came back while it was closed', async () => {
  const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const load = vi.fn<() => Promise<{ default: typeof Real }>>().mockImplementationOnce(missingChunk)
    .mockResolvedValue({ default: Real })
  const Screen = lazyOnline(load, loadOffline)
  const first = render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Tokens needs an internet connection')).toBeTruthy()
  first.unmount()

  onLine.mockReturnValue(true)
  render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Real Tokens')).toBeTruthy()
})

it('shows a screen this device already has even with no connection', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const Screen = lazyOnline(() => Promise.resolve({ default: Real }), loadOffline)
  render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Real Tokens')).toBeTruthy()
})
