import type { ReactNode } from 'react'
import { Minus, Plus } from 'lucide-react'
import { cn } from '../../lib/utils'
import { Button } from './Button'

interface StepperProps {
  /** What the control counts, for screen readers: "People sharing the bill". */
  label: string
  /** The figure as it reads on screen: "4", "1 of 3", "Split 3 ways". */
  children: ReactNode
  decreaseLabel: string
  increaseLabel: string
  canDecrease: boolean
  canIncrease: boolean
  onDecrease: () => void
  onIncrease: () => void
  disabled?: boolean
  className?: string
}

/**
 * The one counter in the app: a minus and a plus, each a small outlined circle, with the figure
 * between them on the same line. No pill around it, so the count never floats in a tall capsule
 * and the circles never press against its ends.
 *
 * Each circle is 32px to the eye inside the full 44px touch target that index.css keeps below the
 * expanded tier; the group's negative margin lets the circles, not the invisible targets, line up
 * with the text beside it.
 */
export function Stepper({
  label,
  children,
  decreaseLabel,
  increaseLabel,
  canDecrease,
  canIncrease,
  onDecrease,
  onIncrease,
  disabled = false,
  className,
}: StepperProps) {
  return (
    <div role="group" aria-label={label} className={cn('-mx-1.5 flex shrink-0 items-center lg:mx-0 lg:gap-1', className)}>
      <StepButton label={decreaseLabel} disabled={disabled || !canDecrease} onClick={onDecrease}>
        <Minus className="size-3.5" strokeWidth={2.25} />
      </StepButton>
      <output aria-live="polite" className="min-w-8 px-1 text-center text-label font-semibold tabular-nums whitespace-nowrap text-foreground">
        {children}
      </output>
      <StepButton label={increaseLabel} disabled={disabled || !canIncrease} onClick={onIncrease}>
        <Plus className="size-3.5" strokeWidth={2.25} />
      </StepButton>
    </div>
  )
}

/** One circle of the counter, for a counter whose figure is an input rather than text. */
export function StepButton({ label, disabled, onClick, children }: { label: string; disabled: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <Button
      variant="tertiary"
      size="icon"
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="group shrink-0 rounded-full hover:bg-transparent disabled:opacity-100 lg:size-8"
    >
      <span
        aria-hidden="true"
        className="grid size-8 place-items-center rounded-full border border-border bg-card text-foreground transition-[background-color,transform,opacity] duration-150 group-hover:bg-surface-2 group-active:scale-95 group-disabled:opacity-35 group-disabled:group-hover:bg-card dark:bg-surface-2 dark:group-hover:bg-surface-3"
      >
        {children}
      </span>
    </Button>
  )
}
