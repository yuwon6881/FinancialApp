import { Suspense } from 'react'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { lazyScreen, retryFailedScreens } from './lazyScreen'

const missingFile = () => Promise.reject(new TypeError('Failed to fetch dynamically imported module'))
const Real = ({ name }: { name: string }) => <p>Real {name}</p>
const StandIn = ({ name }: { name: string }) => <p>{name} is missing</p>
const Sheet = ({ isOpen }: { isOpen: boolean }) => isOpen ? <p>Real sheet</p> : null
const MissingSheetStandIn = ({ isOpen }: { isOpen: boolean }) => isOpen ? <p>Sheet is missing</p> : null
const failOnce = () => vi.fn<() => Promise<{ default: typeof Real }>>()
  .mockImplementationOnce(missingFile)
  .mockResolvedValue({ default: Real })

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => undefined) })
afterEach(() => { vi.restoreAllMocks() })

it('keeps the rest of the page when a file is gone, and asks only once', async () => {
  const load = vi.fn<() => Promise<{ default: typeof Real }>>().mockImplementation(missingFile)
  const Screen = lazyScreen(load, StandIn)
  render(<><p>The ledger</p><Suspense fallback="loading"><Screen name="Tokens" /></Suspense></>)

  expect(await screen.findByText('Tokens is missing')).toBeTruthy()
  expect(screen.getByText('The ledger')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(1)
})

it('fetches the real screen in place once it may try again', async () => {
  const load = failOnce()
  const Screen = lazyScreen(load, StandIn)
  render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Tokens is missing')).toBeTruthy()

  await act(async () => { window.dispatchEvent(new Event('online')) })
  expect(await screen.findByText('Real Tokens')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(2)
})

it('tries again when it is next opened, if it was closed in the meantime', async () => {
  const load = failOnce()
  const Screen = lazyScreen(load, StandIn)
  const first = render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Tokens is missing')).toBeTruthy()
  first.unmount()

  retryFailedScreens()
  render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Real Tokens')).toBeTruthy()
})

it('leaves a screen that did load alone', async () => {
  const load = vi.fn(() => Promise.resolve({ default: Real }))
  const Screen = lazyScreen(load, StandIn)
  render(<Suspense fallback="loading"><Screen name="Tokens" /></Suspense>)
  expect(await screen.findByText('Real Tokens')).toBeTruthy()

  act(() => retryFailedScreens())
  expect(screen.getByText('Real Tokens')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(1)
})

it('opens on the first try once the file is back, for a sheet that stays mounted while closed', async () => {
  const load = vi.fn<() => Promise<{ default: typeof Sheet }>>()
    .mockImplementationOnce(missingFile)
    .mockImplementationOnce(missingFile)
    .mockResolvedValue({ default: Sheet })
  const Screen = lazyScreen(load, MissingSheetStandIn)
  const show = (isOpen: boolean) => <Suspense fallback="loading"><Screen isOpen={isOpen} /></Suspense>
  const view = render(show(true))
  expect(await screen.findByText('Sheet is missing')).toBeTruthy()

  view.rerender(show(false))
  await act(async () => retryFailedScreens())
  expect(load).toHaveBeenCalledTimes(1)
  view.rerender(show(true))
  expect(await screen.findByText('Sheet is missing')).toBeTruthy()
  expect(load).toHaveBeenCalledTimes(2)

  view.rerender(show(false))
  await act(async () => retryFailedScreens())
  view.rerender(show(true))
  expect(screen.queryByText('Sheet is missing')).toBeNull()
  expect(await screen.findByText('Real sheet')).toBeTruthy()
})
