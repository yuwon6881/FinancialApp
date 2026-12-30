import { act, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { MissingSheet } from './MissingScreen'

const { showToast, moveToNewestVersion, openNewestVersion, retryFailedScreens } = vi.hoisted(() => ({
  showToast: vi.fn(),
  moveToNewestVersion: vi.fn(),
  openNewestVersion: vi.fn(),
  retryFailedScreens: vi.fn(),
}))
vi.mock('../contexts/AppContext', () => ({ useAppUi: () => ({ showToast }) }))
vi.mock('../lib/appUpdate', () => ({ moveToNewestVersion, openNewestVersion }))
vi.mock('../lib/lazyScreen', () => ({ retryFailedScreens }))

const titles = () => showToast.mock.calls.map(call => call[1])

beforeEach(() => { vi.clearAllMocks() })
afterEach(() => { vi.restoreAllMocks() })

it('does nothing while its sheet is closed', () => {
  render(<MissingSheet isOpen={false} onClose={vi.fn()} />)
  expect(showToast).not.toHaveBeenCalled()
  expect(moveToNewestVersion).not.toHaveBeenCalled()
})

it('closes the sheet and offers a reload once the update is ready, without taking typed work', async () => {
  moveToNewestVersion.mockResolvedValue('ready')
  const onClose = vi.fn()
  await act(async () => { render(<><input defaultValue="12.50" /><MissingSheet isOpen onClose={onClose} /></>) })

  expect(onClose).toHaveBeenCalledOnce()
  expect(document.querySelector('input')?.value).toBe('12.50')
  expect(titles()).toEqual(['Update ready'])
  showToast.mock.calls[0]?.[3].onAction()
  expect(openNewestVersion).toHaveBeenCalledOnce()
})

it('offers a reload when nothing newer exists, and lets the next opening fetch the file', async () => {
  moveToNewestVersion.mockResolvedValue('none')
  await act(async () => { render(<MissingSheet onClose={vi.fn()} />) })
  expect(titles()).toEqual(['That did not load'])
  expect(retryFailedScreens).toHaveBeenCalledOnce()
  showToast.mock.calls[0]?.[3].onAction()
  expect(openNewestVersion).toHaveBeenCalledOnce()
})

it('names the missing connection when offline, and drops the question Ask AI was opened with', async () => {
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
  const onInvocationConsumed = vi.fn()
  await act(async () => { render(<MissingSheet isOpen onClose={vi.fn()} onInvocationConsumed={onInvocationConsumed} />) })
  expect(titles()).toEqual(['You are offline'])
  expect(onInvocationConsumed).toHaveBeenCalledOnce()
  expect(moveToNewestVersion).not.toHaveBeenCalled()
})

it('says it is on its way when the check takes a while', async () => {
  vi.useFakeTimers()
  try {
    let finish = (_update: string) => {}
    moveToNewestVersion.mockReturnValue(new Promise(resolve => { finish = resolve }))
    await act(async () => { render(<MissingSheet onClose={vi.fn()} />) })
    expect(showToast).not.toHaveBeenCalled()
    await act(async () => { await vi.advanceTimersByTimeAsync(1_000) })
    expect(titles()).toEqual(['One moment'])
    await act(async () => { finish('opening') })
    expect(titles()).toEqual(['One moment'])
  } finally {
    vi.useRealTimers()
  }
})
