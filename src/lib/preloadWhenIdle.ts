const FALLBACK_DELAY_MS = 2_000

/**
 * Fetches the files of screens that are likely to be opened next, once the browser has nothing
 * better to do. A failed fetch is not reported: opening the screen asks for its file again.
 */
export function preloadWhenIdle(loaders: readonly (() => Promise<unknown>)[]): () => void {
  // The phone asked sites to hold back; each file is then fetched when it is needed, as before.
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection
  if (connection?.saveData) return () => undefined

  const load = () => {
    for (const loader of loaders) void loader().catch(() => undefined)
  }
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(load)
    return () => window.cancelIdleCallback(handle)
  }
  const timer = window.setTimeout(load, FALLBACK_DELAY_MS)
  return () => window.clearTimeout(timer)
}
