import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react'
import { DURATION, EASE_FLUID } from '../../lib/animations'
import { followDistance, resolveCycleSwipe, startsAtScreenEdge, swipeAxis } from '../../lib/cycleSwipe'
import { triggerHaptic } from '../../lib/haptics'
import { prefersReducedMotion } from '../../lib/motionPreference'
import { setSwipeLocked } from '../../lib/swipeLock'

/** A browser can still send the click of the touch that swiped; a real tap comes later than this. */
const CLICK_AFTER_SWIPE_MS = 350

interface CycleSwipeOptions {
  disabled: boolean
  atStart: boolean
  atEnd: boolean
  onStep: (direction: -1 | 1) => void
}

/**
 * Swiping the cycle picker by touch moves one cycle. The picker leans with the finger, so the
 * gesture answers before it is finished. Vertical movement stays with the page (`touch-pan-y` on
 * the element), and touches from the screen's edges stay with the browser's back gesture.
 */
export function useCycleSwipe<T extends HTMLElement>({ disabled, atStart, atEnd, onStep }: CycleSwipeOptions) {
  const ref = useRef<T>(null)
  const touch = useRef<{ id: number; x: number; y: number; at: number; swiping: boolean } | null>(null)
  const swipedAt = useRef(-Infinity)

  // Leaving the page mid-swipe sends no pointerup, and pull-to-refresh waits for the lock.
  useEffect(() => () => setSwipeLocked(false), [])

  const isBlocked = (dx: number) => dx < 0 ? atEnd : atStart

  const release = () => {
    const element = ref.current
    const from = element?.style.translate
    touch.current = null
    setSwipeLocked(false)
    if (!element || !from) return
    element.style.translate = ''
    if (!prefersReducedMotion()) {
      element.animate?.([{ translate: from }, { translate: '0px' }], {
        duration: DURATION.enter * 1000,
        easing: `cubic-bezier(${EASE_FLUID.join(',')})`,
      })
    }
  }

  const onPointerDown = (event: PointerEvent<T>) => {
    // React also delivers touches on the open list, which is drawn elsewhere in the document.
    const isOnPicker = ref.current?.contains(event.target as Node)
    if (disabled || touch.current || event.pointerType !== 'touch' || !isOnPicker) return
    if (startsAtScreenEdge(event.clientX, window.innerWidth)) return
    touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY, at: event.timeStamp, swiping: false }
  }

  const onPointerMove = (event: PointerEvent<T>) => {
    const start = touch.current
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    if (!start.swiping) {
      const axis = swipeAxis(dx, event.clientY - start.y)
      if (axis === 'y') touch.current = null
      if (axis !== 'x') return
      start.swiping = true
      setSwipeLocked(true)
    }
    if (ref.current && !prefersReducedMotion()) ref.current.style.translate = `${followDistance(dx, isBlocked(dx))}px`
  }

  const onPointerUp = (event: PointerEvent<T>) => {
    const start = touch.current
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    release()
    if (!start.swiping) return
    swipedAt.current = event.timeStamp
    const direction = resolveCycleSwipe(dx, event.timeStamp - start.at)
    if (disabled || direction === 0 || isBlocked(dx)) return
    void triggerHaptic(10)
    onStep(direction)
  }

  const onPointerCancel = (event: PointerEvent<T>) => {
    if (touch.current?.id === event.pointerId) release()
  }

  const onClickCapture = (event: MouseEvent<T>) => {
    if (event.timeStamp - swipedAt.current > CLICK_AFTER_SWIPE_MS) return
    event.preventDefault()
    event.stopPropagation()
  }

  return { ref, onPointerDown, onPointerMove, onPointerUp, onPointerCancel, onClickCapture }
}
