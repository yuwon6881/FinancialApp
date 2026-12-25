import type { DragEvent } from 'react'

/**
 * Whether a `dragleave` only moved onto something inside the drop target. The browser fires one for
 * every child crossed, which made the target flicker between its two looks under a moving file.
 */
export function isDragWithin(event: DragEvent<HTMLElement>): boolean {
  return event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)
}
