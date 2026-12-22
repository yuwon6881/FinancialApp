import React, { useEffect, useId, useRef, useState } from 'react'
import { HelpCircle } from 'lucide-react'
import { AnchoredPopover } from './AnchoredPopover'
import { Button } from './Button'
import { cn } from '../../lib/utils'

interface InfoHintProps {
  /** Plain-language explanation. Keep it to one or two short sentences. */
  text: string
  /** Describes what is being explained, for screen readers. */
  label: string
  align?: 'left' | 'right'
  className?: string
}

/**
 * A "?" affordance that reveals a short explanation.
 *
 * Tap/click toggles it so touch devices are first-class; pointer devices also get
 * hover and focus for free. Never hover-only, because the app ships as a mobile PWA.
 *
 * It belongs right after the label it explains, and takes no more room there than its glyph: the
 * rest of the target overhangs the line through a negative margin. Without that, the 44px floor
 * index.css puts under every button below the expanded tier makes the label's row 44px tall.
 */
export const InfoHint: React.FC<InfoHintProps> = ({ text, label, align = 'right', className = '' }) => {
  const anchorRef = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [pinned, setPinned] = useState(false)
  const id = useId()

  useEffect(() => {
    if (!pinned) return
    const dismiss = (event: Event) => {
      if (anchorRef.current?.contains(event.target as Node)) return
      setPinned(false)
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setPinned(false); setOpen(false) }
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('keydown', onKey)
    }
  }, [pinned])

  return (
    <>
      <Button
        variant="tertiary"
        // The only size with no horizontal padding: `px-4` would squeeze the glyph to nothing.
        size="icon"
        ref={anchorRef}
        type="button"
        aria-label={`What is ${label}?`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onClick={() => { const next = !pinned; setPinned(next); setOpen(next) }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => { if (!pinned) setOpen(false) }}
        onFocus={() => setOpen(true)}
        onBlur={() => { if (!pinned) setOpen(false) }}
        className={cn(
          // 44px and 28px targets, each leaving 18px in the line. `relative` keeps the overhang tappable
          // above the text around it.
          'relative -m-[13px] inline-flex size-11 shrink-0 align-middle cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring lg:-m-[5px] lg:size-7',
          className
        )}
      >
        <HelpCircle className="size-3.5" aria-hidden="true" />
      </Button>
      <AnchoredPopover
        open={open}
        anchorRef={anchorRef}
        align={align}
        placement="beside"
        gap={8}
        minWidth={200}
        id={id}
        role="tooltip"
        className="z-[240] w-56 rounded-xl border border-border/70 bg-card p-3 text-xs font-normal leading-relaxed text-foreground shadow-(--app-shadow-overlay)"
      >
        {text}
      </AnchoredPopover>
    </>
  )
}
