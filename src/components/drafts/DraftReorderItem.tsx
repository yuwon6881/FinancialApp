import type { ReactNode } from 'react'
import { Reorder, useDragControls, useReducedMotion } from 'framer-motion'
import { GripVertical } from 'lucide-react'
import type { Transaction } from '../../types'
import { Button } from '../ui/Button'

interface DraftReorderItemProps {
  value: Transaction
  position: number
  count: number
  disabled: boolean
  onMove: (direction: -1 | 1) => void
  children: (grip: ReactNode) => ReactNode
}

export function DraftReorderItem({
  value,
  position,
  count,
  disabled,
  onMove,
  children,
}: DraftReorderItemProps) {
  const controls = useDragControls()
  const reduceMotion = useReducedMotion()

  // A single draft has nothing to be ordered against.
  const grip = count > 1 && (
    <Button size="icon"
      variant="tertiary"
      type="button"
      aria-label={`Reorder ${value.description}. Position ${position} of ${count}. Use Up or Down arrow keys.`}
      aria-keyshortcuts="ArrowUp ArrowDown"
      onPointerDown={event => {
        if (disabled) return
        event.stopPropagation()
        controls.start(event)
      }}
      onKeyDown={event => {
        if (disabled || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
        event.preventDefault()
        onMove(event.key === 'ArrowUp' ? -1 : 1)
      }}
      disabled={disabled}
      className="mt-0.5 inline-flex size-11 shrink-0 touch-none cursor-grab items-center justify-center gap-0.5 self-start rounded-control bg-surface-2/70 text-muted-foreground transition hover:border-primary/30 hover:bg-muted/60 hover:text-foreground active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-40 sm:size-9"
    >
      <span className="text-caption font-semibold tabular-nums" aria-hidden="true">{position}</span>
      <GripVertical className="size-3.5 opacity-60" aria-hidden="true" />
    </Button>
  )

  return (
    <Reorder.Item
      value={value}
      dragListener={false}
      dragControls={controls}
      layout="position"
      transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 38 }}
      whileDrag={reduceMotion ? undefined : { scale: 1.015, boxShadow: 'var(--app-shadow)' }}
      className="relative z-0 w-full list-none rounded-2xl focus-within:z-10"
    >
      {children(grip)}
    </Reorder.Item>
  )
}
