import { act, renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppPreferences } from './useAppPreferences'
import { clearSessionSafeDrafts, isSessionSafeDraft, markSessionSafeDrafts } from '../lib/sessionSafeDrafts'

describe('useAppPreferences', () => {
  beforeEach(() => {
    localStorage.clear()
    window.history.replaceState({}, '', '/')
    window.matchMedia = vi.fn().mockReturnValue({ matches: false })
    window.scrollTo = vi.fn()
  })

  it('keeps browser preferences isolated across account changes and waits for server-sensitive settings', () => {
    const { result } = renderHook(() => useAppPreferences())

    act(() => {
      result.current.setPreferenceOwner('alice')
      result.current.resolveHideSensitive(false)
      result.current.setHideFinancialFigures(false)
      result.current.setDarkMode(true)
    })

    expect(localStorage.getItem('hide_sensitive:alice')).toBe('false')
    expect(localStorage.getItem('hide_financial_figures:alice')).toBe('false')
    expect(result.current.sensitivePreferenceStatus).toBe('resolved')

    act(() => result.current.setPreferenceOwner('bob'))

    expect(result.current.hideSensitive).toBe(true)
    expect(result.current.sensitivePreferenceStatus).toBe('pending')
    expect(result.current.hideFinancialFigures).toBe(true)
    expect(result.current.darkMode).toBe(false)

    act(() => result.current.setPreferenceOwner('alice'))

    // Sensitive mode stays blurred until Alice's dashboard response applies her
    // server-backed choice, rather than using the old browser value.
    expect(result.current.hideSensitive).toBe(true)
    expect(result.current.sensitivePreferenceStatus).toBe('pending')
    expect(result.current.hideFinancialFigures).toBe(false)
    expect(result.current.darkMode).toBe(true)
  })

  it('starts a launch with amounts showing when hiding was last off here, and follows the server', () => {
    localStorage.setItem('hide_sensitive:alice', 'false')
    const { result } = renderHook(() => useAppPreferences())
    expect(result.current.hideSensitive).toBe(true)

    act(() => result.current.setPreferenceOwner('alice'))
    expect(result.current.hideSensitive).toBe(false)
    expect(result.current.sensitivePreferenceStatus).toBe('resolved')

    // Hiding was turned on from another device in the meantime.
    act(() => result.current.resolveHideSensitive(true))
    expect(result.current.hideSensitive).toBe(true)
    expect(localStorage.getItem('hide_sensitive:alice')).toBe('true')
  })

  it.each([
    ['nothing is remembered', {}],
    ['hiding was last on', { 'hide_sensitive:alice': 'true' }],
    ['a reveal is still owed on this device', { 'hide_sensitive:alice': 'false', 'sensitive_reveal_required:alice': 'true' }],
    ['only another account had it off', { 'hide_sensitive:bob': 'false' }],
  ])('keeps a launch masked until the server answers when %s', (_, stored) => {
    Object.entries(stored).forEach(([key, value]) => localStorage.setItem(key, value))
    const { result } = renderHook(() => useAppPreferences())
    act(() => result.current.setPreferenceOwner('alice'))
    expect(result.current.hideSensitive).toBe(true)
    expect(result.current.sensitivePreferenceStatus).toBe('pending')
  })

  it('does not go by the remembered value when signing in, even after a restart', () => {
    localStorage.setItem('hide_sensitive:alice', 'false')
    const signedOutLaunch = renderHook(() => useAppPreferences())
    act(() => signedOutLaunch.result.current.setPreferenceOwner(null))
    act(() => signedOutLaunch.result.current.setPreferenceOwner('alice'))
    expect(signedOutLaunch.result.current.hideSensitive).toBe(true)
    expect(signedOutLaunch.result.current.sensitivePreferenceStatus).toBe('pending')
    signedOutLaunch.unmount()

    const nextLaunch = renderHook(() => useAppPreferences())
    act(() => nextLaunch.result.current.setPreferenceOwner('alice'))
    expect(nextLaunch.result.current.hideSensitive).toBe(true)
  })

  it('masks and explains when a remembered launch cannot reach the server, without forgetting the choice', () => {
    localStorage.setItem('hide_sensitive:alice', 'false')
    const { result } = renderHook(() => useAppPreferences())
    act(() => result.current.setPreferenceOwner('alice'))
    act(() => result.current.markSensitivePreferenceUnavailable())
    expect(result.current.hideSensitive).toBe(true)
    expect(result.current.sensitivePreferenceStatus).toBe('unavailable')
    expect(localStorage.getItem('hide_sensitive:alice')).toBe('false')

    act(() => result.current.resolveHideSensitive(false))
    expect(result.current.hideSensitive).toBe(false)
    expect(result.current.sensitivePreferenceStatus).toBe('resolved')
  })

  it('keeps this device masked after a remote reveal until local verification', () => {
    const { result } = renderHook(() => useAppPreferences())
    act(() => {
      result.current.setPreferenceOwner('alice')
      result.current.resolveHideSensitive(true)
      result.current.resolveHideSensitive(false)
    })
    expect(result.current.hideSensitive).toBe(true)
    act(() => result.current.setHideSensitive(false))
    expect(result.current.hideSensitive).toBe(false)
  })

  it('starts with the saved account theme and follows system changes after resetting', () => {
    const scheme = Object.assign(new EventTarget(), { matches: false })
    vi.mocked(window.matchMedia).mockReturnValue(scheme as unknown as MediaQueryList)
    localStorage.setItem('auth_username', 'alice')
    localStorage.setItem('dark_mode:alice', 'true')
    const { result } = renderHook(() => useAppPreferences())
    expect(result.current.darkMode).toBe(true)
    act(() => {
      result.current.setPreferenceOwner('alice')
      result.current.setDarkMode(null)
    })
    expect(result.current.darkMode).toBe(false)
    act(() => {
      scheme.matches = true
      scheme.dispatchEvent(new Event('change'))
    })
    expect(result.current.darkMode).toBe(true)
    expect(localStorage.getItem('dark_mode:alice')).toBeNull()
  })

  it('defaults local financial figures to hidden and restores the account-scoped preference', () => {
    const { result } = renderHook(() => useAppPreferences())
    expect(result.current.hideFinancialFigures).toBe(true)

    act(() => {
      result.current.setPreferenceOwner('alice')
    })
    expect(result.current.hideFinancialFigures).toBe(true)

    act(() => {
      result.current.setHideFinancialFigures(false)
    })
    expect(result.current.hideFinancialFigures).toBe(false)

    // Logging out resets local hide balance to hidden
    act(() => {
      result.current.setPreferenceOwner(null)
    })
    expect(result.current.hideFinancialFigures).toBe(true)

    // Logging in resets local hide balance to hidden
    act(() => {
      result.current.setPreferenceOwner('alice')
    })
    expect(result.current.hideFinancialFigures).toBe(false)
  })

  it('keeps amounts hidden and exposes an unavailable state when verification fails', () => {
    const { result } = renderHook(() => useAppPreferences())

    act(() => {
      result.current.setPreferenceOwner('alice')
      result.current.markSensitivePreferenceUnavailable()
    })

    expect(result.current.hideSensitive).toBe(true)
    expect(result.current.sensitivePreferenceStatus).toBe('unavailable')

    act(() => result.current.beginSensitivePreferenceResolution())

    expect(result.current.hideSensitive).toBe(true)
    expect(result.current.sensitivePreferenceStatus).toBe('pending')
  })

  it('persists ledger page size and sort order per account', () => {
    const { result } = renderHook(() => useAppPreferences())
    act(() => {
      result.current.setPreferenceOwner('alice')
      result.current.setLedgerPageSize(50)
      result.current.setLedgerSortOrder('amount-desc')
    })

    expect(localStorage.getItem('ledger_page_size:alice')).toBe('50')
    expect(localStorage.getItem('ledger_sort_order:alice')).toBe('amount-desc')

    act(() => result.current.setPreferenceOwner('bob'))
    expect(result.current.ledgerPageSize).toBe(10)
    expect(result.current.ledgerSortOrder).toBe('date-desc')

    act(() => result.current.setPreferenceOwner('alice'))
    expect(result.current.ledgerPageSize).toBe(50)
    expect(result.current.ledgerSortOrder).toBe('amount-desc')
  })

  it('replaces legacy wishlist URLs with the canonical route and preserves the cycle', () => {
    window.history.replaceState({}, '', '/wishlist?month=Jul&year=2026')
    renderHook(() => useAppPreferences())

    expect(window.location.pathname).toBe('/plan/commitments')
    expect(window.location.search).toBe('?month=Jul&year=2026')
  })

  it('tracks commitments and rewards through browser history navigation', () => {
    window.history.replaceState({}, '', '/commitments-rewards?month=Jul&year=2026')
    const { result } = renderHook(() => useAppPreferences())

    act(() => result.current.setActiveTab('reports'))
    expect(result.current.activeTab).toBe('reports')

    act(() => {
      window.history.replaceState({}, '', '/commitments-rewards?month=Jul&year=2026')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })

    expect(result.current.activeTab).toBe('wishlist')
    expect(window.location.search).toBe('?month=Jul&year=2026')
  })

  it('preserves current-session safe drafts when server resolves sensitive mode on, and clears them on account change', () => {
    clearSessionSafeDrafts()
    const { result } = renderHook(() => useAppPreferences())
    act(() => {
      result.current.setPreferenceOwner('alice')
    })

    markSessionSafeDrafts(['draft-boot-1'])
    expect(isSessionSafeDraft('draft-boot-1')).toBe(true)

    act(() => {
      result.current.resolveHideSensitive(true)
    })
    expect(isSessionSafeDraft('draft-boot-1')).toBe(true)

    act(() => {
      result.current.setPreferenceOwner('bob')
    })
    expect(isSessionSafeDraft('draft-boot-1')).toBe(false)
  })
})
