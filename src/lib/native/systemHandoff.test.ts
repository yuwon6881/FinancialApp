import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NativeAppResumeLock } from '../nativeAppLifecyclePolicy'
import {
  consumeNativeSystemHandoff,
  openNativeFilePicker,
  resetNativeSystemHandoffForTests,
  withNativeSystemHandoff,
} from './systemHandoff'

describe('native system handoff lifecycle exemption', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetNativeSystemHandoffForTests()
  })

  afterEach(() => {
    resetNativeSystemHandoffForTests()
    vi.useRealTimers()
  })

  it('does not arm the native resume lock while an Android file picker is open, and locks again afterwards', () => {
    const policy = new NativeAppResumeLock()
    const input = document.createElement('input')
    input.type = 'file'
    const clickSpy = vi.spyOn(input, 'click').mockImplementation(() => undefined)

    openNativeFilePicker(input)
    expect(clickSpy).toHaveBeenCalledTimes(1)

    // System file picker opens (even across nested picker pauses) and user returns after picking.
    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    expect(policy.onStateChange(true, consumeNativeSystemHandoff(true))).toBe(false)

    // Leaving the app normally afterwards must still lock on resume.
    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    expect(policy.onStateChange(true, consumeNativeSystemHandoff(true))).toBe(true)
  })

  it('expires an unused file-picker handoff if the OS never backgrounds the activity', () => {
    const policy = new NativeAppResumeLock()
    const input = document.createElement('input')
    input.type = 'file'
    vi.spyOn(input, 'click').mockImplementation(() => undefined)

    openNativeFilePicker(input)
    vi.advanceTimersByTime(3000)

    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    expect(policy.onStateChange(true, consumeNativeSystemHandoff(true))).toBe(true)
  })

  it('clears the file-picker handoff immediately when change or cancel fires without backgrounding', () => {
    const policy = new NativeAppResumeLock()
    const input = document.createElement('input')
    input.type = 'file'
    vi.spyOn(input, 'click').mockImplementation(() => undefined)

    openNativeFilePicker(input)
    input.dispatchEvent(new Event('cancel'))

    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    expect(policy.onStateChange(true, consumeNativeSystemHandoff(true))).toBe(true)
  })

  it('exempts scoped async handoffs (camera, share sheet) and releases on resolve or reject', async () => {
    const policy = new NativeAppResumeLock()
    let finish!: () => void
    const pending = withNativeSystemHandoff(() => new Promise<void>(resolve => { finish = resolve }))

    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    finish()
    await pending
    expect(policy.onStateChange(true, consumeNativeSystemHandoff(true))).toBe(false)

    await expect(withNativeSystemHandoff(async () => { throw new Error('cancelled') })).rejects.toThrow('cancelled')

    expect(policy.onStateChange(false, consumeNativeSystemHandoff(false))).toBe(false)
    expect(policy.onStateChange(true, consumeNativeSystemHandoff(true))).toBe(true)
  })
})
