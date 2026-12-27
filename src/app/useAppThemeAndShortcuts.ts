import { useEffect } from 'react'
import { DARK_BG, LIGHT_BG, syncStatusBarTheme } from '../lib/nativeUi'
import { isSearchShortcut } from '../lib/search/searchShortcut'
import { useVisualViewportVars } from '../lib/useVisualViewportVars'

export interface UseAppThemeAndShortcutsOptions {
  darkMode: boolean
  token: string | null
  isLocked: boolean
  showSearch: boolean
  setShowSearch: (open: boolean) => void
}

export function useAppThemeAndShortcuts(options: UseAppThemeAndShortcutsOptions) {
  const { darkMode, token, isLocked, showSearch, setShowSearch } = options

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode)
    const surface = darkMode ? DARK_BG : LIGHT_BG
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta) meta.setAttribute('content', surface)
    document.documentElement.style.backgroundColor = surface
    document.body.style.backgroundColor = surface
    document.documentElement.style.colorScheme = darkMode ? 'dark' : 'light'
    void syncStatusBarTheme(darkMode)
  }, [darkMode])

  useVisualViewportVars()

  useEffect(() => {
    if (!token || isLocked) {
      if (showSearch) setShowSearch(false)
      return
    }

    const isTypingTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false
      if (target.isContentEditable) return true
      const tag = target.tagName
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
    }
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !isSearchShortcut(event)) return
      // On a Mac, Ctrl+K in a text field deletes to the end of the line. ⌘K is the shortcut there.
      if (!event.metaKey && isTypingTarget(event.target) && /Mac|iP(?:hone|ad|od)/.test(navigator.platform)) return
      // Always claimed, open or not: left to the browser it jumps to the address bar.
      event.preventDefault()
      // An open sheet keeps the keyboard. Search over it would trap focus twice, and opening a
      // result would throw away whatever the sheet holds.
      if (showSearch || document.querySelector('[aria-modal="true"]')) return
      setShowSearch(true)
    }
    window.addEventListener('keydown', handleGlobalKeyDown)
    return () => window.removeEventListener('keydown', handleGlobalKeyDown)
  }, [showSearch, setShowSearch, token, isLocked])
}
