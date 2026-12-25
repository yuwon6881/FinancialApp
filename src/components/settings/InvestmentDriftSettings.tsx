import type { Dispatch, SetStateAction } from 'react'
import type { InvestmentPlan } from '../../types'
import { changeDrift, driftScaleMax } from '../../lib/investmentDrift'
import { DriftScale } from './DriftScale'

const points = (value: number) => `${value} ${value === 1 ? 'point' : 'points'}`

/**
 * When a group counts as off its target, in three plain lines. While the plan is being edited, one
 * scale with a handle at each boundary sets both.
 */
export function InvestmentDriftSettings({ plan, savedPlan, editing, disabled, setPlan }: {
  plan: InvestmentPlan
  savedPlan?: InvestmentPlan
  editing: boolean
  disabled: boolean
  setPlan: Dispatch<SetStateAction<InvestmentPlan>>
}) {
  const bands = [
    { label: 'On target', color: 'var(--color-emerald-500)', range: `Less than ${points(plan.watchDrift)} away` },
    { label: 'Drifting', color: 'var(--color-amber-500)', range: `From ${points(plan.watchDrift)}` },
    { label: 'Off target', color: 'var(--color-orange-500)', range: `From ${points(plan.alertDrift)}` },
  ]
  return (
    <div className="mt-3 border-t border-border/60 pt-4">
      <h4 className="text-subsection text-foreground">How far a group may drift</h4>
      <p className="mt-1 text-caption text-muted-foreground">
        If the target is 50% and the group holds 55%, it is 5 points away. Off target also shows on Today.
      </p>
      {editing && (
        <DriftScale
          watch={plan.watchDrift}
          alert={plan.alertDrift}
          // The scale comes from the saved plan, so it cannot move under the handle mid-drag.
          max={driftScaleMax(savedPlan)}
          colors={[bands[0].color, bands[1].color, bands[2].color]}
          disabled={disabled}
          onChange={(key, value) => setPlan(previous => changeDrift(previous, key, value, driftScaleMax(savedPlan)))}
        />
      )}
      <dl className="mt-2 divide-y divide-border/60">
        {bands.map(band => (
          <div key={band.label} className="flex min-h-10 items-center justify-between gap-3 py-2">
            <dt className="flex items-center gap-2 text-body text-foreground">
              <span aria-hidden="true" className="size-2.5 rounded-full" style={{ backgroundColor: band.color }} />
              {band.label}
            </dt>
            <dd className="text-right text-body text-foreground tabular-nums">{band.range}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}
