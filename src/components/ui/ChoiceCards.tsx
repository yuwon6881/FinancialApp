import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '../../lib/utils'
import { Button } from './Button'

export interface ChoiceCard<T extends string> {
  value: T
  label: string
  /** The figure the choice stands for, set larger than the words around it. */
  figure?: ReactNode
  detail?: ReactNode
}

interface ChoiceCardsProps<T extends string> {
  value: T | null
  options: ReadonlyArray<ChoiceCard<T>>
  onChange: (value: T) => void
  label?: string
  labelledBy?: string
  describedBy?: string
  className?: string
}

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

/**
 * One question answered by picking a card, each saying what choosing it does. A radio group, so Tab
 * reaches it once and the arrow keys move the answer. The detail describes the choice rather than
 * naming it: a screen reader hears the short label first.
 */
export function ChoiceCards<T extends string>({ value, options, onChange, label, labelledBy, describedBy, className }: ChoiceCardsProps<T>) {
  const id = useId()
  const groupRef = useRef<HTMLDivElement>(null)
  const selectedIndex = options.findIndex(option => option.value === value)

  const move = (event: KeyboardEvent, index: number) => {
    const step = STEP[event.key]
    if (!step) return
    event.preventDefault()
    const next = (index + step + options.length) % options.length
    onChange(options[next].value)
    groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]')[next]?.focus()
  }

  return (
    <div ref={groupRef} role="radiogroup" aria-label={label} aria-labelledby={labelledBy} aria-describedby={describedBy} className={cn('grid gap-2 sm:grid-cols-2', className)}>
      {options.map((option, index) => {
        const selected = index === selectedIndex
        return (
          <Button
            key={option.value}
            variant="tertiary"
            type="button"
            role="radio"
            aria-checked={selected}
            aria-labelledby={`${id}-${index}`}
            aria-describedby={option.figure || option.detail ? `${id}-${index}-detail` : undefined}
            tabIndex={index === Math.max(0, selectedIndex) ? 0 : -1}
            onKeyDown={event => move(event, index)}
            onClick={() => onChange(option.value)}
            className={cn(
              'h-auto w-full items-start justify-start gap-3 whitespace-normal rounded-control border px-3.5 py-3 text-left',
              selected
                ? 'border-primary bg-primary/8 hover:bg-primary/8'
                : 'border-border hover:border-input hover:bg-surface-2/60',
            )}
          >
            <span
              aria-hidden="true"
              className={cn('mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border-2', selected ? 'border-primary' : 'border-muted-foreground/60')}
            >
              {selected && <span className="size-1.5 rounded-full bg-primary" />}
            </span>
            <span className="min-w-0">
              <span id={`${id}-${index}`} className="block text-body font-semibold text-foreground">{option.label}</span>
              {(option.figure || option.detail) && (
                <span id={`${id}-${index}-detail`} className="block">
                  {option.figure && <span className="block text-subsection tabular-nums text-foreground">{option.figure}{' '}</span>}
                  {option.detail && <span className="block text-caption font-normal text-muted-foreground">{option.detail}</span>}
                </span>
              )}
            </span>
          </Button>
        )
      })}
    </div>
  )
}
