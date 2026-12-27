import { afterEach, describe, expect, it, vi } from 'vitest'
import { claimForegroundPushes, openFromNotification, showUnclaimedPush } from './foregroundHandoff'

const reminder = {
  data: { kind: 'recurring-payment', title: 'Rent', body: 'Due tomorrow', recurringPaymentId: 'rent', occurrenceDate: '2026-12-28' },
}

/** A window as the worker sees it, wired to whatever this page has listening. */
const openWindow = (visibilityState: DocumentVisibilityState, listeners: Set<(event: MessageEvent) => void> = new Set()) => ({
  visibilityState,
  postMessage: vi.fn((data: unknown, ports: Transferable[]) => {
    for (const listener of listeners) listener({ data, ports } as unknown as MessageEvent)
  }),
})

describe('pushes that arrive while the app is on screen', () => {
  afterEach(() => { vi.useRealTimers() })

  const pageListeners = () => {
    const listeners = new Set<(event: MessageEvent) => void>()
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        addEventListener: (_: string, listener: (event: MessageEvent) => void) => listeners.add(listener),
        removeEventListener: (_: string, listener: (event: MessageEvent) => void) => listeners.delete(listener),
      },
    })
    return listeners
  }

  it('leaves the notification to a window that says it will show it', async () => {
    const listeners = pageListeners()
    const release = claimForegroundPushes()
    const show = vi.fn(async () => undefined)
    await showUnclaimedPush(reminder, [openWindow('visible', listeners) as never], show)
    expect(show).not.toHaveBeenCalled()

    release()
    expect(listeners.size).toBe(0)
  })

  it('shows it when the visible window is locked or signed out and so never answers', async () => {
    vi.useFakeTimers()
    const show = vi.fn(async () => undefined)
    const work = showUnclaimedPush(reminder, [openWindow('visible') as never, openWindow('hidden') as never], show)
    await vi.advanceTimersByTimeAsync(2_000)
    await work
    expect(show).toHaveBeenCalledWith('Rent', expect.objectContaining({
      body: 'Due tomorrow', tag: 'recurring-reminder-rent-2026-12-28', badge: '/badge-96.png',
    }))
  })

  it('stays out of the way when nothing is visible, which Firebase handles', async () => {
    const show = vi.fn(async () => undefined)
    const hidden = openWindow('hidden')
    await showUnclaimedPush(reminder, [hidden as never], show)
    await showUnclaimedPush(undefined, [openWindow('visible') as never], show)
    expect(hidden.postMessage).not.toHaveBeenCalled()
    expect(show).not.toHaveBeenCalled()
  })
})

describe('tapping a web notification', () => {
  const target = 'https://app.test/recurring?subscription=rent'
  const client = (url: string, navigate: () => Promise<unknown>) => ({ url, navigate: vi.fn(navigate) })

  it('steers the most recent window and brings it forward', async () => {
    const focus = vi.fn(async () => 'focused')
    const recent = client('https://app.test/', async () => ({ focus }))
    const older = client('https://app.test/reports', async () => ({ focus }))
    const open = vi.fn()
    await openFromNotification(target, [recent, older] as never, open)
    expect(recent.navigate).toHaveBeenCalledWith(target)
    expect(older.navigate).not.toHaveBeenCalled()
    expect(focus).toHaveBeenCalledTimes(1)
    expect(open).not.toHaveBeenCalled()
  })

  it('opens a new window when the open one refuses to be steered', async () => {
    const refused = client('https://app.test/', async () => { throw new TypeError('This service worker is not the client\'s active service worker') })
    const foreign = client('https://other.test/', async () => ({ focus: vi.fn() }))
    const open = vi.fn(async () => null)
    await openFromNotification(target, [foreign, refused] as never, open)
    expect(foreign.navigate).not.toHaveBeenCalled()
    expect(open).toHaveBeenCalledWith(target)
  })
})
