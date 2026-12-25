import { useRef, type CSSProperties, type PointerEvent } from 'react'
import { nearestDriftKey, type DriftKey } from '../../lib/investmentDrift'
import { cn } from '../../lib/utils'
import { RangeInput } from '../ui/RangeInput'

/** Half a slider thumb: the browser keeps a thumb inside its track, so values start this far in. */
const THUMB_INSET_PX = 10

const HANDLES: ReadonlyArray<{ key: DriftKey; label: string }> = [
  { key: 'watchDrift', label: 'Drifting from, in percentage points' },
  { key: 'alertDrift', label: 'Off target from, in percentage points' },
]

/**
 * One scale for both boundaries: on target, drifting, off target, with a handle between each.
 * Each handle is a real slider for the keyboard and screen readers. Touch and mouse go through the
 * scale instead, which gives a press to the nearer handle: two overlaid sliders would leave the
 * lower one out of reach wherever the thumbs meet, and only a thumb's width to aim at.
 */
export function DriftScale({ watch, alert, max, colors, disabled, onChange }: {
  watch: number
  alert: number
  max: number
  /** On target, drifting and off target, as CSS colours. */
  colors: readonly [string, string, string]
  disabled: boolean
  onChange: (key: DriftKey, value: number) => void
}) {
  const inputs = useRef<Partial<Record<DriftKey, HTMLInputElement | null>>>({})
  const dragging = useRef<DriftKey | null>(null)
  const values = { watchDrift: watch, alertDrift: alert }
  const at = (value: number) => `calc(${THUMB_INSET_PX}px + (100% - ${THUMB_INSET_PX * 2}px) * ${Math.min(1, value / max)})`
  const [onTarget, drifting, offTarget] = colors

  const valueUnder = (event: PointerEvent<HTMLDivElement>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const travel = width - THUMB_INSET_PX * 2
    return travel > 0 ? Math.max(0, Math.min(1, (event.clientX - left - THUMB_INSET_PX) / travel)) * max : 0
  }
  const start = (event: PointerEvent<HTMLDivElement>) => {
    if (disabled || event.button !== 0) return
    const value = valueUnder(event)
    const key = nearestDriftKey(value, watch, alert)
    dragging.current = key
    event.currentTarget.setPointerCapture(event.pointerId)
    // Keeps the browser from moving focus to the page, so the arrow keys carry on from here.
    event.preventDefault()
    inputs.current[key]?.focus({ preventScroll: true })
    onChange(key, value)
  }
  const stop = () => { dragging.current = null }

  return (
    <div
      role="group"
      aria-label="How far a group may drift"
      onPointerDown={start}
      onPointerMove={event => { if (dragging.current && !disabled) onChange(dragging.current, valueUnder(event)) }}
      onPointerUp={stop}
      onPointerCancel={stop}
      className={cn('relative mt-3 h-11 touch-pan-y select-none', disabled ? 'opacity-50' : 'cursor-pointer')}
    >
      <span
        aria-hidden="true"
        className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full"
        style={{ background: `linear-gradient(to right, ${onTarget} 0 ${at(watch)}, ${drifting} ${at(watch)} ${at(alert)}, ${offTarget} ${at(alert)} 100%)` }}
      />
      {HANDLES.map(({ key, label }) => (
        <RangeInput
          key={key}
          ref={element => { inputs.current[key] = element }}
          aria-label={label}
          aria-valuetext={`${values[key]} percentage points`}
          min={0}
          max={max}
          step={1}
          disabled={disabled}
          value={values[key]}
          onChange={event => onChange(key, Number(event.target.value))}
          // The scale behind paints the track for both; `.range-input` would paint one over the other.
          // Its negative margin pulls the input up by the same 1.1875rem it is set down by here.
          style={{ background: 'none' } as CSSProperties}
          className="pointer-events-none absolute inset-x-0 top-[1.1875rem]"
        />
      ))}
    </div>
  )
}
