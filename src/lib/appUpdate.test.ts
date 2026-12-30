import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { whenPageIdle } = vi.hoisted(() => ({ whenPageIdle: vi.fn((_callback: () => void) => () => undefined) }))
vi.mock('./pageIdle', () => ({ whenPageIdle }))

class FakeWorker extends EventTarget {
  state: ServiceWorkerState
  postMessage = vi.fn()
  constructor(state: ServiceWorkerState) {
    super()
    this.state = state
  }
  become(state: ServiceWorkerState) {
    this.state = state
    this.dispatchEvent(new Event('statechange'))
  }
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe('moving to the newest version', () => {
  const reload = vi.fn()
  let container: EventTarget & { controller: object | null; getRegistration: () => Promise<unknown> }
  let registration: { installing: FakeWorker | null; waiting: FakeWorker | null; update: ReturnType<typeof vi.fn> }
  let update: typeof import('./appUpdate')
  let stopWatching: () => void

  const takeOver = () => container.dispatchEvent(new Event('controllerchange'))

  beforeEach(async () => {
    vi.resetModules()
    reload.mockReset()
    whenPageIdle.mockClear()
    vi.stubGlobal('location', { pathname: '/today', reload })
    document.head.innerHTML = '<script type="module" src="https://app.test/assets/index-one.js"></script>'
    registration = { installing: null, waiting: null, update: vi.fn().mockResolvedValue(undefined) }
    container = Object.assign(new EventTarget(), { controller: {}, getRegistration: async () => registration })
    Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: container })
    update = await import('./appUpdate')
    // Every test loads the module anew, and the window outlives them all.
    const listen = vi.spyOn(window, 'addEventListener')
    update.watchForUpdates()
    const added = listen.mock.calls.map(([type, listener]) => [type, listener] as const)
    listen.mockRestore()
    stopWatching = () => added.forEach(([type, listener]) => window.removeEventListener(type, listener))
  })

  afterEach(() => {
    stopWatching()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'serviceWorker')
    document.head.innerHTML = ''
  })

  it('replaces the worker before the page, and reloads only once it has taken over', async () => {
    const next = new FakeWorker('installing')
    registration.update.mockImplementation(async () => { registration.installing = next })

    const move = update.moveToNewestVersion(() => true)
    await settle()
    expect(next.postMessage).not.toHaveBeenCalled()

    registration.installing = null
    registration.waiting = next
    next.become('installed')
    await settle()
    expect(next.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(reload).not.toHaveBeenCalled()

    takeOver()
    await expect(move).resolves.toBe('opening')
    expect(reload).toHaveBeenCalledOnce()
  })

  it('asks the server first, so a worker that is already waiting but outdated is not the one to open', async () => {
    const outdated = new FakeWorker('installed')
    const newest = new FakeWorker('installing')
    registration.waiting = outdated
    registration.update.mockImplementation(async () => { registration.installing = newest })

    const move = update.moveToNewestVersion(() => true)
    await settle()
    registration.installing = null
    registration.waiting = newest
    newest.become('installed')
    await settle()
    takeOver()
    await move

    expect(outdated.postMessage).not.toHaveBeenCalled()
    expect(newest.postMessage).toHaveBeenCalledOnce()
  })

  it('never reloads when there is nothing newer: the same version would miss the same file again', async () => {
    await expect(update.moveToNewestVersion(() => true)).resolves.toBe('none')
    await expect(update.moveToNewestVersion(() => true)).resolves.toBe('none')
    expect(reload).not.toHaveBeenCalled()
    expect(whenPageIdle).not.toHaveBeenCalled()
  })

  it('still opens a worker that is waiting when the server cannot be reached', async () => {
    const waiting = new FakeWorker('installed')
    registration.waiting = waiting
    registration.update.mockRejectedValue(new TypeError('Failed to update a ServiceWorker'))

    const move = update.moveToNewestVersion(() => true)
    await settle()
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    takeOver()
    await expect(move).resolves.toBe('opening')
  })

  it('waits for an idle page while something is being typed', async () => {
    registration.waiting = new FakeWorker('installed')
    const move = update.moveToNewestVersion(() => false)
    await settle()
    takeOver()

    await expect(move).resolves.toBe('ready')
    expect(reload).not.toHaveBeenCalled()
    whenPageIdle.mock.calls.at(-1)?.[0]()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads at once when another tab already brought in the newer worker', async () => {
    takeOver()
    await expect(update.moveToNewestVersion(() => true)).resolves.toBe('opening')
    expect(registration.update).not.toHaveBeenCalled()
    expect(reload).toHaveBeenCalledOnce()
  })

  it('reloads once per version when no worker is in charge', async () => {
    container.controller = null
    await expect(update.moveToNewestVersion(() => true)).resolves.toBe('opening')
    await expect(update.moveToNewestVersion(() => true)).resolves.toBe('none')
    expect(reload).toHaveBeenCalledOnce()

    // The next release may miss a file of its own one day.
    document.head.innerHTML = '<script type="module" src="https://app.test/assets/index-two.js"></script>'
    await expect(update.moveToNewestVersion(() => true)).resolves.toBe('opening')
    expect(reload).toHaveBeenCalledTimes(2)
  })

  it('looks for a newer version whenever any on-demand file is missing', async () => {
    window.dispatchEvent(new Event('vite:preloadError'))
    await settle()
    expect(registration.update).toHaveBeenCalledOnce()
    expect(reload).not.toHaveBeenCalled()
  })

  it('leaves a crashed screen only for a newer version', async () => {
    await update.leaveForNewerVersion()
    expect(reload).not.toHaveBeenCalled()

    registration.waiting = new FakeWorker('installed')
    const leave = update.leaveForNewerVersion()
    await settle()
    takeOver()
    await leave
    expect(reload).toHaveBeenCalledOnce()
  })

  it('always answers a reload button, with the newest version when there is one', async () => {
    await update.openNewestVersion()
    expect(registration.update).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
  })
})
