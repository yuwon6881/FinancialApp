import { useLayoutEffect, useRef, type RefObject } from 'react'
import { DURATION, EASE_FLUID } from '../../lib/animations'
import { cycleDirection } from '../../lib/cycleSwipe'
import { prefersReducedMotion } from '../../lib/motionPreference'

/**
 * Brings the page in from the side its new cycle lies on: a later cycle from the right, an earlier
 * one from the left. It follows the selected period rather than a gesture, so the arrows, the
 * lists, the way back to the current cycle and a failed change all move the page the same way.
 *
 * The Web Animations API leaves no transform behind when it ends, so the page never becomes the
 * containing block of a fixed element inside it.
 */
export function useCycleSlide(pageRef: RefObject<HTMLElement | null> | undefined, month: string, year: number) {
  const shown = useRef({ month, year })

  useLayoutEffect(() => {
    const direction = cycleDirection(shown.current, { month, year })
    shown.current = { month, year }
    const page = pageRef?.current
    if (direction === 0 || !page?.animate || prefersReducedMotion()) return
    const slide = page.animate(
      [{ opacity: 0, transform: `translateX(${direction * 32}px)` }, { opacity: 1, transform: 'none' }],
      { duration: DURATION.enter * 1000, easing: `cubic-bezier(${EASE_FLUID.join(',')})` },
    )
    return () => slide.cancel()
  }, [pageRef, month, year])
}
