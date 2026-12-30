import type { ReactNode } from 'react'
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ErrorBoundary } from './ErrorBoundary'

const { moveToNewestVersion, leaveForNewerVersion, openNewestVersion } = vi.hoisted(() => ({
  moveToNewestVersion: vi.fn(),
  leaveForNewerVersion: vi.fn(),
  openNewestVersion: vi.fn(),
}))
vi.mock('../lib/appUpdate', () => ({
  moveToNewestVersion, leaveForNewerVersion, openNewestVersion, runningBuild: () => 'https://app.test/assets/index-one.js',
}))
vi.mock('../app/LaunchReady', () => ({ LaunchReady: ({ children }: { children: ReactNode }) => children }))

// A one-off crash (a race, a transient fetch failure): the remount renders fine,
// so "Try again" recovers and no escalation copy appears.
let shouldCrash = false
function CrashWhileFlagged() {
  if (shouldCrash) throw new Error('one-off crash')
  return <p>recovered view</p>
}

// A crash driven by something outside the subtree (stale cache, bad payload):
// remounting changes nothing, which is the case that made the button look dead.
function AlwaysCrashes(): never {
  throw new Error('persistent crash')
}

const MISSING = 'Failed to fetch dynamically imported module: https://app.test/assets/AiAssistantPanel-387M2Ct1.js'
function MissesItsFile(): never {
  throw new TypeError(MISSING)
}

const buttons = () => screen.getAllByRole('button').map(button => button.textContent)

describe('ErrorBoundary', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    moveToNewestVersion.mockResolvedValue('none')
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => vi.restoreAllMocks())

  it('remounts the subtree so a transient crash clears on Try again', () => {
    shouldCrash = true
    render(<ErrorBoundary variant="inline"><CrashWhileFlagged /></ErrorBoundary>)
    expect(buttons()).toEqual(['Try again', 'Details'])
    shouldCrash = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(screen.getByText('recovered view')).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('offers a reload instead once trying again brought the same crash back', async () => {
    render(<ErrorBoundary variant="inline"><AlwaysCrashes /></ErrorBoundary>)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(buttons()).toEqual(['Reload', 'Details']))
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(openNewestVersion).toHaveBeenCalledOnce())
  })

  it('looks for a newer version by itself when the whole app is down', () => {
    render(<ErrorBoundary variant="screen"><AlwaysCrashes /></ErrorBoundary>)
    expect(leaveForNewerVersion).toHaveBeenCalledOnce()
    expect(buttons()).toEqual(['Reload', 'Details'])
  })

  it('offers fresh copies when a reload did not help, and keeps what has not synced', async () => {
    localStorage.setItem('pending_operations', JSON.stringify([{ id: 'queued-change' }]))
    localStorage.setItem('cached_dashboard_data', JSON.stringify({ broken: true }))
    const first = render(<ErrorBoundary variant="screen"><AlwaysCrashes /></ErrorBoundary>)
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(openNewestVersion).toHaveBeenCalledOnce())
    first.unmount()

    render(<ErrorBoundary variant="screen"><AlwaysCrashes /></ErrorBoundary>)
    expect(screen.getByRole('heading', { name: 'Still not working' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Load fresh copies' }))

    await waitFor(() => expect(openNewestVersion).toHaveBeenCalledTimes(2))
    expect(JSON.parse(localStorage.getItem('pending_operations') || '[]')).toEqual([{ id: 'queued-change' }])
    expect(localStorage.getItem('cached_dashboard_data')).toBeNull()
  })

  it('resets when resetKey changes', () => {
    shouldCrash = true
    const { rerender } = render(<ErrorBoundary resetKey="tab1" variant="inline"><CrashWhileFlagged /></ErrorBoundary>)
    expect(screen.getByRole('alert')).toBeTruthy()
    shouldCrash = false
    rerender(<ErrorBoundary resetKey="tab2" variant="inline"><CrashWhileFlagged /></ErrorBoundary>)
    expect(screen.getByText('recovered view')).toBeTruthy()
  })

  it('shows an update under way, with nothing to press, while a missing file is dealt with', async () => {
    let finish!: (result: string) => void
    moveToNewestVersion.mockReturnValue(new Promise(resolve => { finish = resolve }))
    render(<ErrorBoundary variant="screen"><MissesItsFile /></ErrorBoundary>)
    expect(screen.getByRole('heading', { name: 'Updating FinancialApp' })).toBeTruthy()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    // Nothing is left on this screen that a reload could take away.
    expect(moveToNewestVersion.mock.calls[0]?.[0]()).toBe(true)

    await act(async () => { finish('none') })
    expect(screen.getByRole('heading', { name: 'FinancialApp did not load' })).toBeTruthy()
    expect(buttons()).toEqual(['Try again', 'Details'])
  })

  it('tries a missing file again by reloading, but never reloads a page that has no connection', async () => {
    moveToNewestVersion.mockResolvedValue('none')
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    render(<ErrorBoundary variant="screen"><MissesItsFile /></ErrorBoundary>)
    expect(await screen.findByRole('heading', { name: 'You are offline' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByRole('heading', { name: 'You are offline' })).toBeTruthy()
    expect(openNewestVersion).not.toHaveBeenCalled()

    onLine.mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(openNewestVersion).toHaveBeenCalledOnce())
  })

  it('leaves the reload to the reader while something is being typed beside a missing page', async () => {
    moveToNewestVersion.mockResolvedValue('ready')
    render(<ErrorBoundary variant="inline"><MissesItsFile /></ErrorBoundary>)
    expect(await screen.findByRole('heading', { name: 'Update ready' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Reload' }))
    await waitFor(() => expect(openNewestVersion).toHaveBeenCalledOnce())
  })

  it('keeps the technical message behind Details, whole and ready to copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    render(<ErrorBoundary variant="screen"><MissesItsFile /></ErrorBoundary>)
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }))
    expect(screen.getByRole('region', { name: 'Error details' }).textContent).toBe(`TypeError: ${MISSING}`)
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy()
    expect(writeText).toHaveBeenCalledWith(`TypeError: ${MISSING}\n/\nindex-one.js`)
  })
})
