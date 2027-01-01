import { afterEach, describe, expect, it, vi } from 'vitest'
import { preloadWhenIdle } from './preloadWhenIdle'

describe('preloadWhenIdle', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    Reflect.deleteProperty(navigator, 'connection')
  })

  it('waits for the browser to be idle and survives a file that does not arrive', async () => {
    let runIdle!: () => void
    vi.stubGlobal('requestIdleCallback', vi.fn((callback: () => void) => { runIdle = callback; return 4 }))
    vi.stubGlobal('cancelIdleCallback', vi.fn())
    const missing = vi.fn().mockRejectedValue(new Error('offline'))
    const present = vi.fn().mockResolvedValue({})

    const cancel = preloadWhenIdle([missing, present])
    expect(present).not.toHaveBeenCalled()

    runIdle()
    await Promise.resolve()
    expect(missing).toHaveBeenCalledTimes(1)
    expect(present).toHaveBeenCalledTimes(1)
    cancel()
    expect(window.cancelIdleCallback).toHaveBeenCalledWith(4)
  })

  it('falls back to a short wait where the browser cannot report being idle', () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestIdleCallback', undefined)
    const loader = vi.fn().mockResolvedValue({})

    preloadWhenIdle([loader])
    vi.advanceTimersByTime(2_000)
    expect(loader).toHaveBeenCalledTimes(1)

    preloadWhenIdle([loader])()
    vi.advanceTimersByTime(2_000)
    expect(loader).toHaveBeenCalledTimes(1)
  })

  it('fetches nothing ahead of time when the phone is saving data', () => {
    vi.useFakeTimers()
    vi.stubGlobal('requestIdleCallback', undefined)
    Object.defineProperty(navigator, 'connection', { configurable: true, value: { saveData: true } })
    const loader = vi.fn().mockResolvedValue({})

    preloadWhenIdle([loader])
    vi.advanceTimersByTime(10_000)

    expect(loader).not.toHaveBeenCalled()
  })
})
