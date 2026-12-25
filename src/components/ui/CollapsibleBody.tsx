import { useState, type ReactNode } from 'react'
import { cn } from '../../lib/utils'

interface CollapsibleBodyProps {
  open: boolean
  /** Names the body for its header's `aria-controls`; the element is there open or closed. */
  id?: string
  /** Draw the body only from opening until it has closed, for long lists of rows that hold no input. */
  lazy?: boolean
  className?: string
  children: ReactNode
}

/**
 * The one way a row or panel opens in place: the body grows from under its header, which stays
 * where it was tapped, at the same speed and curve everywhere.
 *
 * A closed body keeps what was typed in it unless it is `lazy`, and is out of reach of the keyboard
 * and screen readers either way, from the moment it starts to close.
 */
export function CollapsibleBody({ open, id, lazy = false, className, children }: CollapsibleBodyProps) {
  const [isDrawn, setIsDrawn] = useState(open)
  if (open && !isDrawn) setIsDrawn(true)

  return (
    <div
      id={id}
      inert={!open}
      onTransitionEnd={event => { if (!open && event.target === event.currentTarget) setIsDrawn(false) }}
      className={cn(
        'grid transition-[grid-template-rows,opacity,visibility] duration-(--duration-enter) ease-fluid',
        open ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr] opacity-0',
        className,
      )}
    >
      {/* Clipped from top to bottom only, so a focus ring at the side of the body shows in full. */}
      <div className="min-h-0 min-w-0 overflow-y-clip">{(isDrawn || !lazy) && children}</div>
    </div>
  )
}
