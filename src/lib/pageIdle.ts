import { hasUserActivation } from './userActivation'

const OPEN_DIALOG = '[aria-modal="true"]'

/** The lock screen takes the page's place, so there is nothing under it to protect. */
const DIALOG_IN_USE = `${OPEN_DIALOG}:not([data-lock-screen])`

export const isDialogInUse = () => document.querySelector(DIALOG_IN_USE) !== null

/**
 * Runs `callback` once, just after the last open dialog has gone. It looks twice a second because
 * nothing announces the end of a closing animation. Returns a function that cancels the wait.
 */
export function onceDialogsClose(callback: () => void): () => void {
  const timer = window.setInterval(() => {
    if (isDialogInUse()) return
    window.clearInterval(timer)
    callback()
  }, 500)
  return () => window.clearInterval(timer)
}

let tracking = false
/** The page holding text or a picked file that a reload would throw away. */
let editedPathname: string | null = null

const noteEdit = (event: Event) => {
  const target = event.target
  if (!(target instanceof Element)) return
  if (event.type === 'click' && !target.matches('input[type="file"]')) return
  // An open dialog already holds the page, and closing it settles whatever was typed there.
  if (!target.closest(OPEN_DIALOG)) editedPathname = window.location.pathname
}

/** Starts remembering unsaved typing. Safe to call repeatedly; it lasts as long as the document. */
export function trackPageEdits() {
  if (tracking) return
  tracking = true
  document.addEventListener('input', noteEdit, true)
  // Picking a file hides the page on phones before the field holds anything.
  document.addEventListener('click', noteEdit, true)
}

/** Whether replacing the page now would throw away something being typed or read in a dialog. */
export const hasUnsavedWork = () => editedPathname === window.location.pathname || isDialogInUse()

const isPageIdle = () =>
  !hasUserActivation() || (
    document.visibilityState === 'hidden'
    && editedPathname !== window.location.pathname
    && !document.querySelector(OPEN_DIALOG)
  )

/**
 * Runs `callback` once, as soon as replacing the page would interrupt nobody: straight away if it
 * has not been touched since it loaded, otherwise the next time it is off screen with no dialog
 * open and nothing typed on it. Returns a function that cancels the wait.
 */
export function whenPageIdle(callback: () => void): () => void {
  if (isPageIdle()) {
    callback()
    return () => undefined
  }
  const stop = () => document.removeEventListener('visibilitychange', retry)
  function retry() {
    if (!isPageIdle()) return
    stop()
    callback()
  }
  document.addEventListener('visibilitychange', retry)
  return stop
}
