import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getFriendlyDeviceLabel } from './deviceLabel'

const native = vi.hoisted(() => ({ enabled: false }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native.enabled } }))

const WEBVIEW = 'Mozilla/5.0 (Linux; Android 15; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36'

describe('getFriendlyDeviceLabel', () => {
  beforeEach(() => { native.enabled = false })

  it('names a browser and its system', () => {
    expect(getFriendlyDeviceLabel(WEBVIEW)).toBe('Chrome on Android')
    expect(getFriendlyDeviceLabel('Mozilla/5.0 (Windows NT 10.0) Gecko/20100101 Firefox/145.0')).toBe('Firefox on Windows')
  })

  it('calls the installed app an app, not the browser its web view reports', () => {
    native.enabled = true
    expect(getFriendlyDeviceLabel(WEBVIEW)).toBe('Android app')
  })
})
