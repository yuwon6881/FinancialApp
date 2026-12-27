import { useState, type CSSProperties } from 'react'
import type { InvestmentGroup } from '../../types'
import { canKeepGroup, changeGroupTarget, groupTargetLimit, groupTargetStep, investmentGroupColor, weightedGroupTargets } from '../../lib/investmentGroups'
import { Button } from '../ui/Button'
import { PillSwitch } from '../ui/PillSwitch'
import { RangeInput } from '../ui/RangeInput'
import { SegmentedMeter } from '../ui/SegmentedMeter'

/**
 * The mix being aimed for: one bar, then each group with its share as a plain number. While the
 * plan is being edited every group gains a slider, and the ones marked Keep hold their share while
 * the others trade. The panel remounts this when editing starts or ends, so nothing stays held.
 */
export function InvestmentGroupTargets({ groups, editing, disabled, currentMix, onChange }: {
  groups: InvestmentGroup[]
  editing: boolean
  disabled: boolean
  /** Today's share of each group, when every value is known. */
  currentMix?: ReadonlyMap<string, number>
  onChange: (groups: InvestmentGroup[]) => void
}) {
  const [keptKeys, setKeptKeys] = useState<ReadonlySet<string>>(new Set())
  // A mix that has hundredths keeps a hundredth step until editing ends; switching to whole steps
  // the moment every value happened to land on a whole percent made the slider jump mid-drag.
  const naturalStep = groupTargetStep(groups)
  const [step, setStep] = useState(naturalStep)
  if (naturalStep < step) setStep(naturalStep)
  // Two groups have to stay free for anything to move. Removing a group can leave fewer, with the
  // Keep switches gone too, so the holds let go rather than freezing every slider.
  const held = groups.filter(group => keptKeys.has(group.key)).map(group => group.key)
  const kept = new Set(groups.length - held.length >= 2 ? held : [])
  const canTrade = groups.length >= 2
  const everyFreeGroupNeeded = groups.length >= 3 && groups.length - kept.size === 2

  const setKept = (key: string, keep: boolean) => {
    const next = new Set(kept)
    if (keep) next.add(key)
    else next.delete(key)
    setKeptKeys(next)
  }
  const reset = (weights?: ReadonlyMap<string, number>) => {
    setKeptKeys(new Set())
    onChange(weightedGroupTargets(groups, weights))
  }

  return (
    <div className="mt-4">
      <SegmentedMeter size="md" total={100}
        label={`Target mix: ${groups.map(group => `${group.label} ${group.targetPercentage}%`).join(', ')}`}
        segments={groups.map((group, index) => ({ label: group.label, value: group.targetPercentage, color: investmentGroupColor(index) }))}
      />
      {editing && canTrade && (
        <p className="mt-3 text-caption text-muted-foreground">
          Moving one group shares the difference across the others.
          {groups.length >= 3 && ' Turn on Keep to hold a group where it is.'}
          {everyFreeGroupNeeded && kept.size > 0 && ' The last two have to stay free.'}
        </p>
      )}
      <ul aria-label="Target mix" className="mt-2 divide-y divide-border/60">
        {groups.map((group, index) => {
          const color = investmentGroupColor(index)
          const isKept = kept.has(group.key)
          return (
            <li key={group.key} className={editing ? 'py-2.5' : 'py-2'}>
              <div className="flex min-h-7 items-center gap-3">
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                  <span className="min-w-0 wrap-anywhere text-body text-foreground">{group.label}</span>
                </span>
                {editing && groups.length >= 3 && (
                  <span className="-my-2 flex shrink-0 items-center gap-0.5 text-caption text-muted-foreground">
                    <span aria-hidden="true">Keep</span>
                    <PillSwitch checked={isKept} onChange={keep => setKept(group.key, keep)}
                      disabled={disabled || (!isKept && !canKeepGroup(groups, kept))} ariaLabel={`Keep ${group.label} at ${group.targetPercentage}%`} />
                  </span>
                )}
                <span className="shrink-0 text-right text-body font-semibold text-foreground tabular-nums">{group.targetPercentage}%</span>
              </div>
              {editing && canTrade && (
                <div className="pb-2.5 pt-4">
                  <RangeInput className="block" aria-label={`${group.label} target`} min={step}
                    max={isKept ? 100 : groupTargetLimit(groups, kept, step)} step={step}
                    disabled={disabled || isKept}
                    value={group.targetPercentage} onChange={event => onChange(changeGroupTarget(groups, group.key, Number(event.target.value), kept, step))}
                    style={{ '--range-color': color } as CSSProperties} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {editing && canTrade && (
        <div className="mt-1 flex flex-wrap items-center justify-end gap-1">
          <Button variant="tertiary" size="sm" disabled={disabled} onClick={() => reset()}>Split evenly</Button>
          <Button variant="tertiary" size="sm" disabled={disabled || !currentMix} onClick={() => reset(currentMix)}>Match current mix</Button>
        </div>
      )}
    </div>
  )
}
