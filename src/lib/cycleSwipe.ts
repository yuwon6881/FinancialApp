import { MONTH_NAMES } from './cycle'

/** Browsers start their back and forward gestures from about this far in. */
const SCREEN_EDGE = 24
/** Movement before a touch counts as a swipe or a scroll. */
const AXIS_DISTANCE = 8
const SWIPE_DISTANCE = 44
const FLICK_DISTANCE = 20
/** Pixels per millisecond. */
const FLICK_SPEED = 0.35
/** The page's own side margin on a phone, so the picker never leaves the screen. */
const MAX_FOLLOW = 16

export function startsAtScreenEdge(x: number, viewportWidth: number): boolean {
  return x < SCREEN_EDGE || x > viewportWidth - SCREEN_EDGE
}

/** Which way a touch is going, or null while it is too short to tell. A diagonal is a scroll. */
export function swipeAxis(dx: number, dy: number): 'x' | 'y' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) < AXIS_DISTANCE) return null
  return Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
}

/** The cycle a finished swipe asks for: left is the next one, as when turning a page. */
export function resolveCycleSwipe(dx: number, elapsedMs: number): -1 | 0 | 1 {
  const distance = Math.abs(dx)
  const isFlick = distance >= FLICK_DISTANCE && distance / Math.max(1, elapsedMs) >= FLICK_SPEED
  if (distance < SWIPE_DISTANCE && !isFlick) return 0
  return dx < 0 ? 1 : -1
}

/** How far the picker moves with the finger; it gives less where there is no cycle to go to. */
export function followDistance(dx: number, isBlocked: boolean): number {
  return Math.sign(dx) * Math.min(MAX_FOLLOW, Math.abs(dx) * (isBlocked ? 0.08 : 0.3))
}

interface Period {
  month: string
  year: number
}

/** Whether a change of cycle went forward (1) or back (-1); 0 for no move or an unknown period. */
export function cycleDirection(from: Period, to: Period): -1 | 0 | 1 {
  const fromMonth = MONTH_NAMES.indexOf(from.month)
  const toMonth = MONTH_NAMES.indexOf(to.month)
  if (fromMonth < 0 || toMonth < 0) return 0
  return Math.sign((to.year - from.year) * 12 + toMonth - fromMonth) as -1 | 0 | 1
}
