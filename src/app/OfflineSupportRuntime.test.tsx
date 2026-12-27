import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OfflineSupportRuntime } from './OfflineSupportRuntime'

const { registerSW } = vi.hoisted(() => ({ registerSW: vi.fn() }))

vi.mock('virtual:pwa-register', () => ({ registerSW }))

describe('OfflineSupportRuntime', () => {
  let messageListeners: Set<(event: MessageEvent) => void>

  const setActivation = (hasBeenActive: boolean) =>
    Object.defineProperty(navigator, 'userActivation', { configurable: true, value: { hasBeenActive } })
  const setVisibility = (value: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const announceActivation = () => {
    for (const listener of messageListeners) {
      listener(new MessageEvent('message', { data: { type: 'PWA_SW_ACTIVATED' } }))
    }
  }

  beforeEach(() => {
    vi.stubEnv('PROD', true)
    registerSW.mockReset()
    messageListeners = new Set()
    setActivation(false)
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: {
        register: vi.fn(),
        controller: {},
        addEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
          if (type === 'message') messageListeners.add(listener)
        }),
        removeEventListener: vi.fn((type: string, listener: (event: MessageEvent) => void) => {
          if (type === 'message') messageListeners.delete(listener)
        }),
      },
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    // Lets any reload still waiting for an idle page settle inside the test that asked for it.
    document.body.innerHTML = ''
    setVisibility('hidden')
    setVisibility('visible')
    Reflect.deleteProperty(navigator, 'userActivation')
  })

  it('registers the web service worker without exposing an update prompt', async () => {
    render(<OfflineSupportRuntime />)

    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    expect(registerSW).toHaveBeenCalledWith(expect.objectContaining({ immediate: true }))
    expect(registerSW.mock.calls[0]?.[0]).not.toHaveProperty('onNeedRefresh')
  })

  it('activates a waiting worker on startup and reloads once it activates', async () => {
    const onReload = vi.fn()
    const postMessage = vi.fn()
    render(<OfflineSupportRuntime onReload={onReload} />)

    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    const options = registerSW.mock.calls[0]?.[0]
    options.onRegisteredSW('/sw.js', { waiting: { postMessage }, update: vi.fn().mockResolvedValue(undefined) })

    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
    expect(onReload).not.toHaveBeenCalled()

    announceActivation()
    announceActivation()
    options.onNeedReload()

    expect(onReload).toHaveBeenCalledOnce()
  })

  it('leaves a waiting worker alone while the app is in use', async () => {
    setActivation(true)
    const postMessage = vi.fn()
    render(<OfflineSupportRuntime />)

    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    const options = registerSW.mock.calls[0]?.[0]
    options.onRegisteredSW('/sw.js', { waiting: { postMessage }, update: vi.fn().mockResolvedValue(undefined) })
    expect(postMessage).not.toHaveBeenCalled()

    setVisibility('hidden')
    expect(postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' })
  })

  it('does not reload over an open form when activation lands late', async () => {
    const onReload = vi.fn()
    render(<OfflineSupportRuntime onReload={onReload} />)

    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    const options = registerSW.mock.calls[0]?.[0]
    options.onRegisteredSW('/sw.js', { waiting: { postMessage: vi.fn() }, update: vi.fn().mockResolvedValue(undefined) })

    // The user signs in and starts an entry before the new worker finishes activating.
    setActivation(true)
    const dialog = document.createElement('div')
    dialog.setAttribute('aria-modal', 'true')
    document.body.append(dialog)
    announceActivation()
    options.onNeedReload()
    setVisibility('hidden')
    expect(onReload).not.toHaveBeenCalled()

    setVisibility('visible')
    dialog.remove()
    setVisibility('hidden')
    expect(onReload).toHaveBeenCalledOnce()
  })

  it('reloads a tab taken over by another tab only once it is idle', async () => {
    setActivation(true)
    const onReload = vi.fn()
    render(<OfflineSupportRuntime onReload={onReload} />)

    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    const options = registerSW.mock.calls[0]?.[0]
    options.onRegisteredSW('/sw.js', { waiting: null, update: vi.fn().mockResolvedValue(undefined) })
    options.onNeedReload()
    expect(onReload).not.toHaveBeenCalled()

    setVisibility('hidden')
    expect(onReload).toHaveBeenCalledOnce()
  })

  it('does not reload a tab that did not request service worker activation', async () => {
    const onReload = vi.fn()
    render(<OfflineSupportRuntime onReload={onReload} />)

    await waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    const options = registerSW.mock.calls[0]?.[0]
    options.onRegisteredSW('/sw.js', { waiting: null, update: vi.fn().mockResolvedValue(undefined) })

    for (const listener of messageListeners) {
      listener(new MessageEvent('message', { data: { type: 'PWA_SW_ACTIVATED' } }))
    }

    expect(onReload).not.toHaveBeenCalled()
  })

  it('checks for a newer service worker when returning to a long-lived visible tab', async () => {
    vi.useFakeTimers()
    const update = vi.fn().mockResolvedValue(undefined)
    render(<OfflineSupportRuntime />)

    await vi.waitFor(() => expect(registerSW).toHaveBeenCalledOnce())
    const options = registerSW.mock.calls[0]?.[0]
    options.onRegisteredSW('/sw.js', { waiting: null, update })

    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).not.toHaveBeenCalled()

    vi.advanceTimersByTime(5 * 60 * 1000)
    document.dispatchEvent(new Event('visibilitychange'))
    expect(update).toHaveBeenCalledOnce()
  })
})
