import { useSyncExternalStore } from 'react'
import { financialCalendarDate } from './financialDate'
import { isDialogInUse, onceDialogsClose } from './pageIdle'

const CHECK_MS = 30_000

const listeners = new Set<() => void>()
let today = financialCalendarDate()
let stopWaiting: (() => void) | null = null
let stopChecking: (() => void) | null = null

function check() {
  if (document.hidden || stopWaiting) return
  const next = financialCalendarDate()
  if (next.getTime() === today.getTime()) return
  if (isDialogInUse()) {
    stopWaiting = onceDialogsClose(() => {
      stopWaiting = null
      check()
    })
    return
  }
  today = next
  listeners.forEach(notify => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  if (!stopChecking) {
    const timer = window.setInterval(check, CHECK_MS)
    window.addEventListener('focus', check)
    document.addEventListener('visibilitychange', check)
    stopChecking = () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      document.removeEventListener('visibilitychange', check)
      stopWaiting?.()
      stopWaiting = stopChecking = null
    }
  }
  return () => {
    listeners.delete(notify)
    if (listeners.size === 0) stopChecking?.()
  }
}

function readToday() {
  // With nobody listening the date has not been kept up, so the first reader looks it up again.
  if (listeners.size === 0) {
    const now = financialCalendarDate()
    if (now.getTime() !== today.getTime()) today = now
  }
  return today
}

/**
 * Today's date, for anything that stays on screen past midnight. A component that calls
 * `financialDate()` while rendering keeps the day it was first drawn: the React Compiler caches the
 * result, because nothing it can see has changed.
 *
 * All readers move to the new day together, and only once no dialog is open, so the cycle never
 * changes underneath a form someone is filling in.
 */
export const useFinancialToday = (): Date => useSyncExternalStore(subscribe, readToday, readToday)
