import { useState, useEffect, useCallback, useRef } from 'react'
import type { AppTab } from '../types'
import type { TransactionSort } from '../lib/transactionOrdering'
import { canonicalizeAppLocation, navigateToAppTab, readAppLocation, type AppNavigationOptions } from '../lib/appLocation'
import { clearSessionSafeDrafts } from '../lib/sessionSafeDrafts'

const colorSchemeQuery = '(prefers-color-scheme: dark)'

function readThemePreference(owner?: string | null): boolean | null {
  try {
    const username = owner === undefined ? localStorage.getItem('auth_username') : owner
    const value = username && localStorage.getItem('dark_mode:' + username)
    return value === 'true' ? true : value === 'false' ? false : null
  } catch {
    return null
  }
}

export type SensitivePreferenceStatus = 'pending' | 'resolved' | 'unavailable'

export interface AppPreferences {
  activeTab: AppTab
  setActiveTab: (tab: AppTab, options?: AppNavigationOptions) => void
  hideSensitive: boolean
  setHideSensitive: (value: boolean) => void
  sensitivePreferenceStatus: SensitivePreferenceStatus
  beginSensitivePreferenceResolution: () => void
  resolveHideSensitive: (value: boolean) => void
  markSensitivePreferenceUnavailable: () => void
  hideFinancialFigures: boolean
  setHideFinancialFigures: (value: boolean) => void
  /** Passive display masking; unlike Sensitive Mode this never blocks an action. */
  maskPassiveFinancialFigures: boolean
  darkMode: boolean
  themePreference: boolean | null
  setDarkMode: (value: boolean | null) => void
  ledgerCyclesRange: 'monthly' | '3month' | '6month' | 'yearly' | 'all'
  setLedgerCyclesRange: (range: 'monthly' | '3month' | '6month' | 'yearly' | 'all') => void
  ledgerPageSize: number
  setLedgerPageSize: (size: number) => void
  ledgerSortOrder: TransactionSort
  setLedgerSortOrder: (sort: TransactionSort) => void
  setPreferenceOwner: (username: string | null) => void
}

export function useAppPreferences(): AppPreferences {
  const preferenceOwnerRef = useRef<string | null>(null)
  const sensitiveLatchRef = useRef(false)
  const appliedSensitiveRef = useRef(true)
  // False while a launch goes by what this device last knew, until the server confirms it.
  const sensitiveConfirmedRef = useRef(false)
  const hasOwnerBeenSetRef = useRef(false)
  const [activeTab, setActiveTabState] = useState<AppTab>(() => {
    return readAppLocation().tab
  })

  const [hideSensitive, setHideSensitiveState] = useState<boolean>(() => {
    return true
  })
  const [sensitivePreferenceStatus, setSensitivePreferenceStatus] = useState<SensitivePreferenceStatus>('pending')

  const [hideFinancialFigures, setHideFinancialFiguresState] = useState<boolean>(() => {
    return true
  })

  const [themePreference, setThemePreference] = useState(() => readThemePreference())
  const [systemDark, setSystemDark] = useState(() => window.matchMedia?.(colorSchemeQuery).matches ?? false)
  const darkMode = themePreference ?? systemDark

  useEffect(() => {
    const scheme = window.matchMedia?.(colorSchemeQuery)
    if (!scheme) return
    const update = () => setSystemDark(scheme.matches)
    update()
    scheme.addEventListener?.('change', update)
    return () => scheme.removeEventListener?.('change', update)
  }, [])

  const [ledgerCyclesRange, setLedgerCyclesRange] = useState<'monthly' | '3month' | '6month' | 'yearly' | 'all'>('monthly')
  const [ledgerPageSize, setLedgerPageSizeState] = useState(10)
  const [ledgerSortOrder, setLedgerSortOrderState] = useState<TransactionSort>('date-desc')

  useEffect(() => {
    // Navigation is URL-based now (see appLocation.ts); the old `active_tab`
    // localStorage mirror is no longer read anywhere, so it isn't written.
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' })
  }, [activeTab])

  useEffect(() => {
    // Old and root addresses (push notifications, bookmarks, home-screen shortcuts) settle on the
    // canonical address of the tab they resolve to.
    canonicalizeAppLocation()
    const handlePopState = () => setActiveTabState(readAppLocation().tab)
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const setActiveTab = useCallback((tab: AppTab, options?: AppNavigationOptions) => {
    setActiveTabState(tab)
    navigateToAppTab(tab, options)
  }, [])

  const preferenceKey = (key: string) => {
    const owner = preferenceOwnerRef.current
    return owner ? `${key}:${owner}` : null
  }

  const setPreferenceOwner = (username: string | null) => {
    clearSessionSafeDrafts()
    // The first owner is the session this launch restored. Every later one is a sign-in, a sign-out
    // or a switch, and none of those may go by what the device remembers.
    const isLaunch = !hasOwnerBeenSetRef.current
    hasOwnerBeenSetRef.current = true
    if (!isLaunch) {
      for (const owner of [preferenceOwnerRef.current, username]) {
        if (owner) localStorage.removeItem('hide_sensitive:' + owner)
      }
    }
    preferenceOwnerRef.current = username
    sensitiveLatchRef.current = Boolean(username && localStorage.getItem('sensitive_reveal_required:' + username) === 'true')
    // Sensitive mode is server-backed. A launch that finds it was off here last time shows amounts
    // straight away and corrects itself when the account's settings load. With nothing remembered,
    // or a reveal still owed on this device, keep the safe state until then.
    const rememberedOff = Boolean(username) && !sensitiveLatchRef.current
      && localStorage.getItem('hide_sensitive:' + username) === 'false'
    sensitiveConfirmedRef.current = false
    appliedSensitiveRef.current = !rememberedOff
    setHideSensitiveState(!rememberedOff)
    setSensitivePreferenceStatus(username && !rememberedOff ? 'pending' : 'resolved')
    const newKey = preferenceKey('hide_financial_figures')
    const legacyKey = preferenceKey('hide_balance_amounts')
    const stored = newKey ? localStorage.getItem(newKey) : null
    const legacy = legacyKey ? localStorage.getItem(legacyKey) : null
    const migratedValue = stored ?? legacy
    setHideFinancialFiguresState(migratedValue === null ? true : migratedValue === 'true')
    if (newKey && stored === null && legacy !== null) localStorage.setItem(newKey, legacy)
    const storedPageSize = Number(preferenceKey('ledger_page_size') && localStorage.getItem(preferenceKey('ledger_page_size')!))
    setLedgerPageSizeState([10, 25, 50, 100].includes(storedPageSize) ? storedPageSize : 10)
    const storedSort = preferenceKey('ledger_sort_order') && localStorage.getItem(preferenceKey('ledger_sort_order')!)
    setLedgerSortOrderState(['date-desc', 'date-asc', 'amount-desc', 'amount-asc'].includes(storedSort || '') ? storedSort as TransactionSort : 'date-desc')

    setThemePreference(readThemePreference(username))
  }

  const maskSensitive = (value: boolean) => {
    if (value && !appliedSensitiveRef.current) clearSessionSafeDrafts()
    appliedSensitiveRef.current = value
    setHideSensitiveState(value)
  }

  /** Applies a choice, from this device or the server, that the next launch may start from. */
  const applyHideSensitive = (value: boolean) => {
    maskSensitive(value)
    const key = preferenceKey('hide_sensitive')
    if (key) localStorage.setItem(key, value.toString())
  }

  const setSensitiveLatch = (value: boolean) => {
    if (sensitiveLatchRef.current === value) return
    sensitiveLatchRef.current = value
    const key = preferenceKey('sensitive_reveal_required')
    if (!key) return
    if (value) localStorage.setItem(key, 'true')
    else localStorage.removeItem(key)
  }

  const setHideSensitive = (value: boolean) => {
    setSensitiveLatch(value)
    applyHideSensitive(value)
  }

  const beginSensitivePreferenceResolution = () => {
    maskSensitive(true)
    setSensitivePreferenceStatus('pending')
  }

  const resolveHideSensitive = (value: boolean) => {
    if (value) setSensitiveLatch(true)
    applyHideSensitive(value || sensitiveLatchRef.current)
    sensitiveConfirmedRef.current = true
    setSensitivePreferenceStatus('resolved')
  }

  const markSensitivePreferenceUnavailable = () => {
    maskSensitive(true)
    setSensitivePreferenceStatus(current => sensitiveConfirmedRef.current ? current : 'unavailable')
  }

  const setHideFinancialFigures = (value: boolean) => {
    setHideFinancialFiguresState(value)
    const key = preferenceKey('hide_financial_figures')
    if (key) localStorage.setItem(key, value.toString())
  }

  const setDarkMode = (value: boolean | null) => {
    setThemePreference(value)
    const key = preferenceKey('dark_mode')
    if (!key) return
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value.toString())
  }

  const setLedgerPageSize = (value: number) => {
    setLedgerPageSizeState(value)
    const key = preferenceKey('ledger_page_size')
    if (key) localStorage.setItem(key, value.toString())
  }

  const setLedgerSortOrder = (value: TransactionSort) => {
    setLedgerSortOrderState(value)
    const key = preferenceKey('ledger_sort_order')
    if (key) localStorage.setItem(key, value)
  }

  return {
    activeTab,
    setActiveTab,
    hideSensitive,
    setHideSensitive,
    sensitivePreferenceStatus,
    beginSensitivePreferenceResolution,
    resolveHideSensitive,
    markSensitivePreferenceUnavailable,
    hideFinancialFigures,
    setHideFinancialFigures,
    maskPassiveFinancialFigures: hideSensitive,
    darkMode,
    themePreference,
    setDarkMode,
    ledgerCyclesRange,
    setLedgerCyclesRange,
    ledgerPageSize,
    setLedgerPageSize,
    ledgerSortOrder,
    setLedgerSortOrder,
    setPreferenceOwner,
  }
}
