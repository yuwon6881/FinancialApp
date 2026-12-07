import { useContext, useEffect, useRef } from 'react'
import { motionSafeScrollBehavior } from '../../lib/motionPreference'
import { HighlightNavigationContext } from './highlightNavigationContext'

const HIGHLIGHT_CLASS = 'search-target-highlight'
const SEARCH_TARGET_HIGHLIGHT_MS = 2600

export interface HighlightedElementOptions {
  /** Resolve responsive or otherwise non-standard target markup. */
  resolveElement?: () => HTMLElement | null
  /** Keep the destination intent alive while its data or view is still loading. */
  ready?: boolean
}

const clamp = (value: number, minimum: number, maximum: number) =>
  Math.max(minimum, Math.min(maximum, value))

/**
 * Reveal a target without relying on `scrollIntoView` to guess which axis owns a nested rail.
 * The page owns vertical movement; HorizontalRail owns horizontal movement.
 */
function revealHighlightedElement(element: HTMLElement) {
  const behavior = motionSafeScrollBehavior()
  const rail = element.closest<HTMLElement>('.horizontal-rail')
  if (!rail) {
    element.scrollIntoView({ behavior, block: 'center', inline: 'nearest' })
    return
  }

  rail.scrollIntoView({ behavior, block: 'center', inline: 'nearest' })
  const railRect = rail.getBoundingClientRect()
  const targetRect = element.getBoundingClientRect()
  const maxScrollLeft = Math.max(0, rail.scrollWidth - rail.clientWidth)
  const centeredLeft = rail.scrollLeft
    + (targetRect.left - railRect.left)
    - ((rail.clientWidth - targetRect.width) / 2)
  rail.scrollTo({ left: clamp(centeredLeft, 0, maxScrollLeft), behavior })
}

/**
 * Scrolls a just-navigated-to element into view and flashes the shared highlight ring.
 *
 * Every "take me to *that* one" jump uses this (a subscription card opened from the
 * dashboard, the category watch card opening Reports) so arriving somewhere always
 * looks the same. A brief mount delay lets the destination view finish mounting and
 * rendering its base state before the ring transition smoothly animates in; when the
 * target is not there (filtered out, not rendered) the highlight state is cleared.
 */
export function useHighlightedElement(
  elementId: string | null,
  onClear?: () => void,
  options: HighlightedElementOptions = {},
) {
  const { ready, resolveElement } = options
  const navigation = useContext(HighlightNavigationContext)
  const onMissRef = useRef(navigation?.onMiss)
  const onClearRef = useRef(onClear)
  useEffect(() => {
    onClearRef.current = onClear
    onMissRef.current = navigation?.onMiss
  })

  useEffect(() => {
    if (!elementId || ready === false) return
    let clearTimer: ReturnType<typeof setTimeout> | undefined
    let applyTimer: ReturnType<typeof setTimeout> | undefined
    let pollInterval: ReturnType<typeof setInterval> | undefined
    let highlightedElement: HTMLElement | undefined
    const startTime = Date.now()

    const triggerHighlight = (el: HTMLElement) => {
      if (pollInterval) clearInterval(pollInterval)
      // Allow destination view layout and un-highlighted base styles to paint first,
      // so scrollIntoView and CSS transition-all smoothly animate the highlight in.
      applyTimer = setTimeout(() => {
        // Pagination and responsive layout can replace the row during the mount delay.
        if (!el.isConnected) {
          pollInterval = setInterval(tryHighlight, 100)
          return
        }
        highlightedElement = el
        revealHighlightedElement(el)
        el.classList.add(HIGHLIGHT_CLASS)
        clearTimer = setTimeout(() => {
          el.classList.remove(HIGHLIGHT_CLASS)
          onClearRef.current?.()
        }, SEARCH_TARGET_HIGHLIGHT_MS)
      }, 100)
    }

    const tryHighlight = () => {
      const el = resolveElement?.() ?? document.getElementById(elementId)
      if (el) {
        triggerHighlight(el)
        return true
      }
      // If element not rendered after 3.5s, stop polling and clear
      if (Date.now() - startTime > 3500) {
        if (pollInterval) clearInterval(pollInterval)
        onMissRef.current?.()
        onClearRef.current?.()
        return true
      }
      return false
    }

    if (!tryHighlight()) {
      pollInterval = setInterval(tryHighlight, 100)
    }

    return () => {
      if (pollInterval) clearInterval(pollInterval)
      if (applyTimer) clearTimeout(applyTimer)
      if (clearTimer) clearTimeout(clearTimer)
      highlightedElement?.classList.remove(HIGHLIGHT_CLASS)
    }
  }, [elementId, ready, resolveElement, navigation?.revision])
}
