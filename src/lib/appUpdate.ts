import { Capacitor } from '@capacitor/core'
import { whenPageIdle } from './pageIdle'

/**
 * Moving a running app to the newest release.
 *
 * An installed app is served by its own worker: its page and most files come from a copy on the
 * device, and a reload opens that same copy again until the next worker takes over. A file the
 * install leaves out is fetched when first needed, and a newer release has already removed it from
 * the server. Only the newest version can open such a screen, so the worker is replaced first and
 * the page second. Entries waiting to sync live in the browser's storage and are never touched.
 */

const RELOADED_BUILD = 'missing-file-reloaded-build'
const CHECK_LIMIT_MS = 10_000
const INSTALL_LIMIT_MS = 60_000
const TAKEOVER_LIMIT_MS = 10_000

const wait = (milliseconds: number) => new Promise<void>(resolve => { window.setTimeout(resolve, milliseconds) })

/** The entry file names every screen, so its address changes with each release. */
export const runningBuild = () =>
  document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.src ?? ''

const isControlled = () => Boolean(navigator.serviceWorker?.controller)

/** A newer worker already serves this page, so a reload opens its version. */
let takenOver = false

/** Call once at startup, before anything is loaded on demand. */
export function watchForUpdates() {
  navigator.serviceWorker?.addEventListener('controllerchange', () => { takenOver = true })
  // Raised by the bundler for every on-demand file, a screen or not, that could not be fetched.
  window.addEventListener('vite:preloadError', () => { void moveToNewestVersion() })
}

const installed = (worker: ServiceWorker) => new Promise<void>(resolve => {
  const check = () => {
    if (worker.state === 'installing') return
    worker.removeEventListener('statechange', check)
    resolve()
  }
  worker.addEventListener('statechange', check)
  check()
})

async function letNewestWorkerTakeOver(): Promise<boolean> {
  const registration = await navigator.serviceWorker.getRegistration()
  if (!registration) return false
  const takeover = new Promise<void>(resolve => {
    navigator.serviceWorker.addEventListener('controllerchange', () => { resolve() }, { once: true })
  })
  // A worker may be waiting already, but the release it came with can have been replaced as well.
  await Promise.race([registration.update().catch(() => undefined), wait(CHECK_LIMIT_MS)])
  if (registration.installing) await Promise.race([installed(registration.installing), wait(INSTALL_LIMIT_MS)])
  if (!takenOver && registration.waiting) {
    registration.waiting.postMessage({ type: 'SKIP_WAITING' })
    // The browser holds the handover while the old worker looks busy. However long that takes, the
    // page follows.
    void takeover.then(() => whenPageIdle(reload))
    await Promise.race([takeover, wait(TAKEOVER_LIMIT_MS)])
  }
  return takenOver
}

/** With no worker in charge every reload opens the newest version, so one per version is enough. */
function isWorthReloading(): boolean {
  if (Capacitor.isNativePlatform()) return false
  try {
    return sessionStorage.getItem(RELOADED_BUILD) !== runningBuild()
  } catch {
    // Without a record of it, a file that is missing for good would reload the page for ever.
    return false
  }
}

let preparing: Promise<boolean> | null = null

/** Resolves true once a reload would open another version than the one running. */
function prepareNewestVersion(): Promise<boolean> {
  if (takenOver) return Promise.resolve(true)
  if (!isControlled()) return Promise.resolve(isWorthReloading())
  preparing ??= letNewestWorkerTakeOver()
    .catch(() => false)
    .finally(() => { preparing = null })
  return preparing
}

function reload() {
  if (!isControlled()) {
    try {
      sessionStorage.setItem(RELOADED_BUILD, runningBuild())
    } catch { /* See isWorthReloading. */ }
  }
  window.location.reload()
}

/**
 * For a file this version cannot fetch. Gets the newest version ready, then opens it straight away
 * if `mayReloadNow` says so, or once that interrupts nobody. `none` means there is nothing newer to
 * open, and then it never reloads: the same version would only miss the same file again.
 */
export async function moveToNewestVersion(
  mayReloadNow: () => boolean = () => false,
): Promise<'opening' | 'ready' | 'none'> {
  if (!await prepareNewestVersion()) return 'none'
  if (mayReloadNow()) {
    reload()
    return 'opening'
  }
  whenPageIdle(reload)
  return 'ready'
}

/** For a crash that left nothing on screen: a newer version, if there is one, may have the fix. */
export async function leaveForNewerVersion(): Promise<void> {
  if ((takenOver || isControlled()) && await prepareNewestVersion()) reload()
}

/** For a button: opens the newest version there is, or this one afresh. */
export async function openNewestVersion(): Promise<void> {
  await prepareNewestVersion()
  reload()
}
