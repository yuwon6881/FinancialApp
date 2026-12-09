import { render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OfflineSupportRuntime } from './OfflineSupportRuntime'

const { registerSW } = vi.hoisted(() => ({ registerSW: vi.fn() }))

vi.mock('virtual:pwa-register', () => ({ registerSW }))

describe('OfflineSupportRuntime', () => {
  let messageListeners: Set<(event: MessageEvent) => void>

  beforeEach(() => {
    vi.stubEnv('PROD', true)
    registerSW.mockReset()
    messageListeners = new Set()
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

    for (const listener of messageListeners) {
      listener(new MessageEvent('message', { data: { type: 'PWA_SW_ACTIVATED' } }))
      listener(new MessageEvent('message', { data: { type: 'PWA_SW_ACTIVATED' } }))
    }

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
