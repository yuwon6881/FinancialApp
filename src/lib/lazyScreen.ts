import { createElement, lazy, useSyncExternalStore, type ComponentProps, type ComponentType } from 'react'

/** Counts the times failed screens were allowed to try again. */
let round = 0
const mounted = new Set<() => void>()

const subscribe = (retry: () => void) => {
  mounted.add(retry)
  return () => { mounted.delete(retry) }
}

/**
 * Lets every screen that could not be fetched ask for its file again, now or when it next opens.
 * Chrome answers from memory for a file that failed once, for as long as the page lives, so there
 * only a reload really asks again. Whoever offers another try has to offer that one too.
 */
export function retryFailedScreens() {
  round += 1
  for (const retry of [...mounted]) retry()
}

if (typeof window !== 'undefined') window.addEventListener('online', retryFailedScreens)

/**
 * `lazy` for a screen that must not take the app down with it. Its file can be gone for good, when a
 * newer release has replaced it on the server, or just out of reach: with no connection, and left
 * out of the offline install (see `globIgnores` in vite.config.ts).
 *
 * `missing` then shows in its place (see components/MissingScreen). Without one the failure goes to
 * the nearest ErrorBoundary, which suits a whole page.
 */
export function lazyScreen<T extends ComponentType<any>>(
  load: () => Promise<{ default: T }>,
  missing?: ComponentType<ComponentProps<T>>,
): ComponentType<ComponentProps<T>> {
  let failedIn: number | null = null
  const attempt = () => lazy<ComponentType<any>>(() => load().catch((error: unknown) => {
    failedIn = round
    if (!missing) throw error
    console.error('[lazyScreen]', error)
    return { default: missing }
  }))
  let current = attempt()
  // React keeps the outcome of a lazy import for good, so another try needs a new one. Only a new
  // round is worth that: React renders a suspended screen afresh, and would start over each time.
  const latest = () => {
    if (failedIn !== null && failedIn !== round) {
      failedIn = null
      current = attempt()
    }
    return current
  }

  const asItIs = () => current

  return function OnDemandScreen(props: ComponentProps<T>) {
    // A sheet can stay mounted while closed. Its file is worth another try only once it is opened:
    // a try made while closed would fail unseen, and the opening would then show that old failure.
    const isClosed = (props as { isOpen?: boolean }).isOpen === false
    return createElement(useSyncExternalStore(subscribe, isClosed ? asItIs : latest), props)
  }
}
