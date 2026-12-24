import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { hasWebSessionFlag, webTokenStore } from './webTokenStore'

const TOKEN_KEY = 'auth_token'

const secureMocks = vi.hoisted(() => {
  const store = new Map<string, string>()
  return {
    store,
    SecureStorage: {
      get: vi.fn(async (key: string) => (store.has(key) ? store.get(key)! : null)),
      set: vi.fn(async (key: string, value: string) => { store.set(key, value) }),
      remove: vi.fn(async (key: string) => { store.delete(key) }),
    },
  }
})

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: secureMocks.SecureStorage,
}))

import { nativeTokenStore } from './nativeTokenStore'

beforeEach(() => {
  localStorage.clear()
  secureMocks.store.clear()
  secureMocks.SecureStorage.get.mockReset()
  secureMocks.SecureStorage.get.mockImplementation(async (key: string) => (secureMocks.store.has(key) ? secureMocks.store.get(key)! : null))
  secureMocks.SecureStorage.set.mockReset()
  secureMocks.SecureStorage.set.mockImplementation(async (key: string, value: string) => { secureMocks.store.set(key, value) })
  secureMocks.SecureStorage.remove.mockReset()
  secureMocks.SecureStorage.remove.mockImplementation(async (key: string) => { secureMocks.store.delete(key) })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('webTokenStore', () => {
  it('never exposes a bearer token to JS and never persists the secret', async () => {
    expect(await webTokenStore.getToken()).toBeNull()

    // Even after "storing" a token, getToken stays null (the cookie is the credential) and the
    // secret is never written to localStorage.
    await webTokenStore.setToken('super-secret-token')
    expect(await webTokenStore.getToken()).toBeNull()
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })

  it('tracks a non-secret session flag for optimistic reload restore', async () => {
    expect(hasWebSessionFlag()).toBe(false)

    await webTokenStore.setToken('super-secret-token')
    expect(hasWebSessionFlag()).toBe(true)
    expect(localStorage.getItem('auth_session')).toBe('1')

    await webTokenStore.clearToken()
    expect(hasWebSessionFlag()).toBe(false)
  })
})

describe('nativeTokenStore', () => {
  it('migrates a legacy localStorage token, verifies the read-back, then deletes it', async () => {
    localStorage.setItem(TOKEN_KEY, 'legacy')

    const token = await nativeTokenStore.getToken()

    expect(token).toBe('legacy')
    expect(secureMocks.SecureStorage.set).toHaveBeenCalledWith(TOKEN_KEY, 'legacy')
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
  })

  it('keeps the legacy token when the secure write throws', async () => {
    localStorage.setItem(TOKEN_KEY, 'legacy')
    secureMocks.SecureStorage.set.mockRejectedValueOnce(new Error('secure storage unavailable'))

    const token = await nativeTokenStore.getToken()

    expect(token).toBe('legacy')
    expect(localStorage.getItem(TOKEN_KEY)).toBe('legacy')
  })

  it('keeps the legacy token when the read-back does not match', async () => {
    localStorage.setItem(TOKEN_KEY, 'legacy')
    secureMocks.SecureStorage.get.mockResolvedValueOnce(null) // read-back returns nothing

    const token = await nativeTokenStore.getToken()

    expect(token).toBe('legacy')
    expect(localStorage.getItem(TOKEN_KEY)).toBe('legacy')
  })

  it('reads, writes, and clears the token in secure storage', async () => {
    expect(await nativeTokenStore.getToken()).toBeNull()

    await nativeTokenStore.setToken('secure-token')
    expect(await nativeTokenStore.getToken()).toBe('secure-token')

    await nativeTokenStore.clearToken()
    expect(await nativeTokenStore.getToken()).toBeNull()
  })

  it('removes a retained legacy token on logout after migration fails', async () => {
    localStorage.setItem(TOKEN_KEY, 'legacy')
    secureMocks.SecureStorage.set.mockRejectedValueOnce(new Error('secure storage unavailable'))

    expect(await nativeTokenStore.getToken()).toBe('legacy')
    await nativeTokenStore.clearToken()

    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(await nativeTokenStore.getToken()).toBeNull()
  })

  it('replaces a retained legacy token when a new login succeeds', async () => {
    localStorage.setItem(TOKEN_KEY, 'old-account')

    await nativeTokenStore.setToken('new-account')

    expect(localStorage.getItem(TOKEN_KEY)).toBeNull()
    expect(await nativeTokenStore.getToken()).toBe('new-account')
  })

  it('preserves the legacy token when saving a new login fails', async () => {
    localStorage.setItem(TOKEN_KEY, 'legacy')
    secureMocks.SecureStorage.set.mockRejectedValueOnce(new Error('secure storage unavailable'))

    await expect(nativeTokenStore.setToken('new-account')).rejects.toThrow('secure storage unavailable')
    expect(localStorage.getItem(TOKEN_KEY)).toBe('legacy')
  })
})

describe('tokenStore platform selection', () => {
  it('uses the web store on non-native platforms', async () => {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({
      Capacitor: { isNativePlatform: () => false },
    }))
    try {
      const { tokenStore } = await import('./index')
      const { webTokenStore: freshWeb } = await import('./webTokenStore')
      expect(tokenStore).toBe(freshWeb)
    } finally {
      vi.doUnmock('@capacitor/core')
    }
  })

  it('uses the native secure store on native platforms', async () => {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({
      Capacitor: { isNativePlatform: () => true },
    }))
    try {
      const { tokenStore } = await import('./index')
      const { nativeTokenStore: freshNative } = await import('./nativeTokenStore')
      expect(tokenStore).toBe(freshNative)
    } finally {
      vi.doUnmock('@capacitor/core')
    }
  })
})

describe('auth session token lifecycle', () => {
  it('clears the web session flag on logout even if the network request fails', async () => {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
    localStorage.setItem('auth_session', '1')
    const fetchMock = vi.fn(() => Promise.reject(new Error('offline')))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })

    try {
      const api = await import('../api')
      await api.logout()
      expect(localStorage.getItem('auth_session')).toBeNull()
    } finally {
      vi.doUnmock('@capacitor/core')
    }
  })

  it('resolves logout even when token and CSRF storage cleanup both throw', async () => {
    vi.resetModules()
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })))
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(window, 'fetch', { value: fetchMock, configurable: true })
    const removeItem = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new DOMException('Storage unavailable', 'SecurityError')
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    try {
      const api = await import('../api')
      await expect(api.logout()).resolves.toBeUndefined()
      expect(removeItem).toHaveBeenCalledWith('auth_session')
      expect(removeItem).toHaveBeenCalledWith('csrf_token')
    } finally {
      vi.doUnmock('@capacitor/core')
    }
  })
})
