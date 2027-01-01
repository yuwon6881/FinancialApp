import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { animate, m, useMotionValue, useReducedMotion, type PanInfo } from 'framer-motion'
import { cn } from '../../lib/utils'
import { useIsCompact } from '../../lib/breakpoints'
import { triggerHaptic } from '../../lib/haptics'
import {
  clearSwipeRowCloser,
  closeOpenSwipeableRow,
  hasOpenSwipeableRow,
  registerSwipeRowCloser,
  setSwipeLocked,
} from '../../lib/swipeLock'
import { resolveSwipeTarget } from './swipeableRowMath'
import { Button } from './Button'

interface SwipeableRowProps {
  children: React.ReactNode
  actions: React.ReactNode
  desktopActions?: React.ReactNode
  actionsWidth?: number
  className?: string
  contentClassName?: string
  disabled?: boolean
  hint?: boolean
  id?: string
  /**
   * Pointer shortcut for tapping the closed row's body.
   */
  onTap?: () => void
  actionsLabel?: string
  /**
   * `card` is a free-standing rounded row; `flush` is a row inside a grouped list whose container
   * owns the radius, so neither the row nor its action drawer rounds its own corners.
   */
  variant?: 'card' | 'flush'
}

export const SwipeableRow: React.FC<SwipeableRowProps> = ({
  children,
  actions,
  desktopActions,
  actionsWidth = 132,
  className,
  contentClassName,
  disabled = false,
  id,
  onTap,
  actionsLabel,
  variant = 'card',
}) => {
  const flush = variant === 'flush'
  const isMobile = useIsCompact()
  const reduceMotion = useReducedMotion()
  const [open, setOpen] = useState(false)
  const [isRevealed, setIsRevealed] = useState(false)
  const x = useMotionValue(0)
  const settleAnimationRef = useRef<{ stop: () => void } | null>(null)
  const suppressNextClick = useRef(false)
  const actionDrawerRef = useRef<HTMLDivElement>(null)
  const actionTriggerRef = useRef<HTMLButtonElement>(null)
  const focusActionsOnOpenRef = useRef(false)
  const generatedActionsId = useId().replace(/:/g, '')
  const actionsId = id ? `${id}-actions` : `swipe-row-actions-${generatedActionsId}`

  const transition = useMemo(
    () => (reduceMotion
      ? { duration: 0 }
      : { type: 'spring' as const, stiffness: 500, damping: 40, mass: 1 }),
    [reduceMotion],
  )

  const stopSettle = useCallback(() => {
    settleAnimationRef.current?.stop()
    settleAnimationRef.current = null
    x.stop()
  }, [x])

  const settle = useCallback((target: number) => {
    stopSettle()
    if (target !== 0) {
      setIsRevealed(true)
    }
    settleAnimationRef.current = animate(x, target, {
      ...transition,
      onComplete: () => {
        if (target === 0) {
          setIsRevealed(false)
        }
      },
    })
  }, [stopSettle, transition, x])

  const close = useCallback(() => {
    setOpen(false)
    settle(0)
    if (x.get() === 0) {
      setIsRevealed(false)
    }
  }, [settle, x])

  const openActions = useCallback((focusActions: boolean) => {
    if (disabled) return
    focusActionsOnOpenRef.current = focusActions
    if (!open) triggerHaptic(10)
    setIsRevealed(true)
    setOpen(true)
    settle(-actionsWidth)
  }, [actionsWidth, disabled, open, settle])

  useEffect(() => {
    if (!open || !focusActionsOnOpenRef.current) return
    focusActionsOnOpenRef.current = false
    const firstAction = actionDrawerRef.current?.querySelector<HTMLElement>(
      'button:not([disabled]), a[href], [role="button"]:not([aria-disabled="true"]), [tabindex]:not([tabindex="-1"])',
    )
    firstAction?.focus({ preventScroll: true })
  }, [open])

  useEffect(() => {
    if (!open) return
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      event.preventDefault()
      if (actionDrawerRef.current?.contains(document.activeElement)) actionTriggerRef.current?.focus()
      close()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [close, open])

  const closeForAction = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null
    if (!target?.closest?.('button, a, [role="button"], [data-swipe-action]')) return
    if (e.detail === 0 && actionDrawerRef.current?.contains(document.activeElement)) {
      actionTriggerRef.current?.focus({ preventScroll: true })
    }
    close()
  }, [close])

  // Mobile browsers hold back the synthesized `click` event for a defensive
  // cooldown after any drag gesture on the page, so tapping an action button
  // right after swiping can take an extra tap before the native click fires.
  // Pointer events aren't subject to that delay, so drive the tap ourselves.
  const actionTapStart = useRef<{ x: number; y: number; target: HTMLElement | null } | null>(null)

  const handleActionPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') return
    const target = (e.target as HTMLElement).closest('button, a, [role="button"], [data-swipe-action]') as HTMLElement | null
    actionTapStart.current = { x: e.clientX, y: e.clientY, target }
  }, [])

  const handleActionPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const start = actionTapStart.current
    if (!start || e.pointerType !== 'touch') return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y

    // If dragging right horizontally, dynamically pull the card closed
    if (dx > 5 && dx > Math.abs(dy)) {
      stopSettle()
      x.set(Math.min(0, -actionsWidth + dx))
    }
  }, [actionsWidth, stopSettle, x])

  const handleActionPointerUp = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const start = actionTapStart.current
    actionTapStart.current = null
    if (!start || e.pointerType !== 'touch') return

    const dx = e.clientX - start.x
    const dy = e.clientY - start.y

    // If user swiped right by more than 25px, close the row
    if (dx > 25 && dx > Math.abs(dy)) {
      close()
      return
    }

    // If user started swiping right but released early, bounce back to open
    if (dx > 5 && dx > Math.abs(dy)) {
      settle(-actionsWidth)
      return
    }

    // Clean tap on an action button
    if (Math.hypot(dx, dy) <= 10 && start.target) {
      start.target.click()
    }
  }, [actionsWidth, close, settle])

  const handleActionPointerCancel = useCallback(() => {
    if (actionTapStart.current) {
      actionTapStart.current = null
      settle(-actionsWidth)
    }
  }, [actionsWidth, settle])

  // Keep only one row open at a time across the whole app.
  useEffect(() => {
    if (open) {
      closeOpenSwipeableRow()
      registerSwipeRowCloser(close)
    } else {
      clearSwipeRowCloser(close)
    }
    return () => {
      clearSwipeRowCloser(close)
    }
  }, [open, close])

  // Collapse if the row becomes disabled or we leave mobile.
  useEffect(() => {
    if ((disabled || !isMobile) && open) close()
  }, [disabled, isMobile, open, close])

  useEffect(() => () => {
    setSwipeLocked(false)
    stopSettle()
  }, [stopSettle])

  const handleDragStart = () => {
    stopSettle()
    setIsRevealed(true)
    setSwipeLocked(true)
  }

  const handleDragEnd = (_event: MouseEvent | TouchEvent | PointerEvent, info: PanInfo) => {
    setSwipeLocked(false)

    // A real drag can make the browser dispatch a trailing synthetic click on
    // this element once the gesture ends; swallow just that one click, not
    // any tap that happens to land while the settle animation is still running.
    if (Math.hypot(info.offset.x, info.offset.y) > 5) {
      suppressNextClick.current = true
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          suppressNextClick.current = false
        })
      })
    }

    const target = resolveSwipeTarget({
      currentX: x.get(),
      actionsWidth,
      velocityX: info.velocity.x,
    })
    if (target < 0) {
      openActions(false)
    } else {
      close()
    }
  }

  const handleDragCancel = useCallback(() => {
    setSwipeLocked(false)
    close()
  }, [close])

  // Desktop: keep actions inline at the trailing edge.
  if (!isMobile) {
    return (
      <div id={id} className={cn('bg-card', className)}>
        <div className={cn('flex items-center gap-3', contentClassName)}>
          <div className="min-w-0 flex-1">{children}</div>
          {/* `empty:hidden` so a row that renders its own inline actions and passes
              `desktopActions={false}` does not still pay this slot's gap as dead trailing space. */}
          <div className="shrink-0 flex items-center gap-1.5 empty:hidden">{desktopActions ?? actions}</div>
        </div>
      </div>
    )
  }

  return (
    <div id={id} className={cn('relative isolate w-full overflow-hidden bg-card', !flush && 'rounded-panel')}>
      {actionsLabel && (
        <Button
          ref={actionTriggerRef}
          variant="secondary"
          size="sm"
          aria-label={actionsLabel}
          aria-controls={actionsId}
          aria-expanded={open}
          disabled={disabled}
          // `absolute` is stated because Button's own `relative` outranks the one inside `sr-only`,
          // which left the hidden button in the flow at its 44px floor, above every row's content.
          className="sr-only absolute focus-visible:not-sr-only focus-visible:absolute focus-visible:bottom-2 focus-visible:right-2 focus-visible:z-20"
          onClick={() => open ? close() : openActions(true)}
        >
          Row actions
        </Button>
      )}
      {/* Action drawer sitting behind the content */}
      <div
        ref={actionDrawerRef}
        id={actionsId}
        role="group"
        aria-label="Row actions"
        // Treat the revealed actions as one contiguous trailing action group. This follows the
        // native swipe-row pattern: the row moves as one surface, while adjacent actions share a
        // full-height tray with separators instead of floating as disconnected pills. Destructive
        // actions remain visually distinct through their own color, and every child keeps the
        // mobile touch target floor supplied by the shared Button or link primitive.
        className={cn('absolute inset-y-0 right-0 z-0 flex items-stretch divide-x divide-black/10 overflow-hidden bg-surface-2 dark:divide-white/10', !flush && 'rounded-r-panel', ' [&>*]:!h-full [&>*]:!rounded-none [&>*]:!shadow-none [&_button]:min-w-[44px] [&_button]:min-h-[44px] [&_a]:min-w-[44px] [&_a]:min-h-[44px]')}
        style={{
          width: actionsWidth,
          touchAction: 'pan-y',
          opacity: isRevealed || open ? 1 : 0,
          pointerEvents: isRevealed || open ? 'auto' : 'none',
        }}
        inert={!open}
        onClickCapture={closeForAction}
        onPointerDown={handleActionPointerDown}
        onPointerMove={handleActionPointerMove}
        onPointerUp={handleActionPointerUp}
        onPointerCancel={handleActionPointerCancel}
      >
        {actions}
      </div>

      {/* The card surface moves as one piece. The outer element is only the stationary
          clipping viewport for the drawer, so the card border, shadow and contents
          cannot visibly separate during the drag or its settle bounce. This must stay
          opaque: it is what hides the drawer while the row is closed. */}
      <m.div
        data-swipe-content
        className={cn('relative z-10 isolate w-full overflow-hidden', className, contentClassName, 'bg-card')}
        drag={disabled ? false : 'x'}
        dragConstraints={{ left: -actionsWidth, right: 0 }}
        dragElastic={0}
        // The explicit open/close spring is the only settle animation. Letting
        // Framer's default momentum continue after release can race that spring
        // on medium-width mouse layouts and strand the card between positions.
        dragMomentum={false}
        dragDirectionLock
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onPointerCancel={handleDragCancel}
        // Promoted only while it can move: on every closed row it gave a phone one layer per row.
        style={{ touchAction: 'pan-y', willChange: isRevealed || open ? 'transform' : 'auto', x, backgroundColor: 'var(--card)' }}
        onClick={event => {
          if (disabled || suppressNextClick.current) return
          if (open) {
            close()
            return
          }
          // A control inside the row (a selection checkbox, a link) handles its own click.
          // The first tap after another row was swiped open only dismisses that row, as a tap
          // outside an open drawer does on native lists.
          if (hasOpenSwipeableRow()) {
            closeOpenSwipeableRow()
            return
          }
          const target = event.target as Element | null
          if (target?.closest('button, a, input, label, select, textarea, [role="checkbox"]')) return
          onTap?.()
        }}
      >
        {children}
      </m.div>
    </div>
  )
}
