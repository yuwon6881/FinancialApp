import { createElement, lazy, useEffect, useState, type ComponentProps, type ComponentType } from 'react'

/**
 * A screen that can do nothing without the server, so the offline install leaves it out (see
 * `globIgnores` in vite.config.ts). Opened with no connection before this device ever fetched it,
 * `loadOffline` says so in its place, and coming back online fetches the real one.
 */
export function lazyOnline<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
  loadOffline: () => Promise<{ default: ComponentType<ComponentProps<T>> }>,
): ComponentType<ComponentProps<T>> {
  const attempt = () => lazy<ComponentType<any>>(() => load().catch((error: unknown) => {
    if (navigator.onLine) throw error
    standingIn = true
    return loadOffline()
  }))
  let standingIn = false
  let current = attempt()
  // React keeps the outcome of a lazy import for good, so another try needs a new one. Only a
  // connection is worth that: React renders a suspended screen afresh, and would start over each time.
  const latest = () => {
    if (standingIn && navigator.onLine) {
      standingIn = false
      current = attempt()
    }
    return current
  }

  return function OnlineScreen(props: ComponentProps<T>) {
    const [screen, setScreen] = useState(latest)
    useEffect(() => {
      const retry = () => setScreen(latest())
      window.addEventListener('online', retry)
      return () => window.removeEventListener('online', retry)
    }, [])
    return createElement(screen, props)
  }
}
