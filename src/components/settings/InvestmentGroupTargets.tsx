import { useState, type CSSProperties } from 'react'
import { Lock, Unlock } from 'lucide-react'
import type { InvestmentGroup } from '../../types'
import { changeGroupTarget, groupTargetLimit, groupTargetStep, investmentGroupColor, weightedGroupTargets } from '../../lib/investmentGroups'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { RangeInput } from '../ui/RangeInput'
import { SegmentedMeter } from '../ui/SegmentedMeter'

export function InvestmentGroupTargets({ groups, disabled, initiallyLocked, dirty = false, currentMix, onChange }: {
  groups: InvestmentGroup[]
  disabled: boolean
  /** Saved mixes open locked against accidental drags; a mix just switched on opens ready to edit. */
  initiallyLocked: boolean
  /** Unsaved plan edits exist. Once they are saved or discarded the mix returns to `initiallyLocked`. */
  dirty?: boolean
  /** Today's share of each group, when every value is known. */
  currentMix?: ReadonlyMap<string, number>
  onChange: (groups: InvestmentGroup[]) => void
}) {
  const [locked, setLocked] = useState(initiallyLocked)
  const [lockedKey, setLockedKey] = useState<string | null>(null)
  // Saving or discarding settles the mix, so it takes the lock a freshly opened mix would have.
  const settledAs = dirty ? null : initiallyLocked
  const [lastSettled, setLastSettled] = useState(settledAs)
  if (lastSettled !== settledAs) {
    setLastSettled(settledAs)
    if (settledAs !== null) setLocked(settledAs)
  }
  // A mix that has hundredths keeps a hundredth step until it closes; switching to whole steps the
  // moment every value happened to land on a whole percent made the slider jump mid-drag.
  const naturalStep = groupTargetStep(groups)
  const [step, setStep] = useState(naturalStep)
  if (naturalStep < step) setStep(naturalStep)
  const currentLock = groups.length >= 3 && groups.some(group => group.key === lockedKey) ? lockedKey : null
  const editable = !disabled && !locked
  const total = Math.round(groups.reduce((sum, group) => sum + group.targetPercentage, 0) * 100) / 100

  return (
    <div className="mt-4">
      <div className="flex min-w-0 items-center justify-between gap-3">
        <p className="text-caption text-muted-foreground">The share of your Growth investments each group should hold.</p>
        <Button variant="secondary" size="sm" onClick={() => setLocked(!locked)}
          disabled={disabled} aria-pressed={locked} className="shrink-0">
          {locked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
          {locked ? 'Locked' : 'Unlocked'}
        </Button>
      </div>
      <div className="mt-3 space-y-2">
        <SegmentedMeter size="md" total={100}
          label={`Target mix: ${groups.map(group => `${group.label} ${group.targetPercentage}%`).join(', ')}`}
          segments={groups.map((group, index) => ({ label: group.label, value: group.targetPercentage, color: investmentGroupColor(index) }))}
        />
        <div className="flex flex-wrap items-center justify-end gap-x-1 gap-y-1">
          <Button variant="tertiary" size="sm" disabled={!editable} onClick={() => { setLockedKey(null); onChange(weightedGroupTargets(groups)) }}>
            Split evenly
          </Button>
          <Button variant="tertiary" size="sm" disabled={!editable || !currentMix}
            onClick={() => { setLockedKey(null); onChange(weightedGroupTargets(groups, currentMix)) }}>
            Match current mix
          </Button>
          <p className="ml-2 text-caption tabular-nums text-muted-foreground">Total: {total}%</p>
        </div>
      </div>
      <div className="mt-2 divide-y divide-border/60">
        {groups.map((group, index) => {
          const color = investmentGroupColor(index)
          const isLocked = currentLock === group.key
          return (
            <div key={group.key} className="w-full min-w-0 space-y-2 py-3">
              <div className="flex min-w-0 items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
                  <span className="min-w-0 wrap-break-word text-label text-foreground">{group.label}</span>
                  {groups.length >= 3 && (
                    <IconButton label={`${isLocked ? 'Unlock' : 'Lock'} ${group.label} target`}
                      onClick={() => setLockedKey(isLocked ? null : group.key)}
                      className="-my-2 shrink-0 text-muted-foreground hover:text-foreground"
                      disabled={disabled || (currentLock !== null && !isLocked)}>
                      {isLocked ? <Lock className="size-3.5 text-accent-ink" /> : <Unlock className="size-3.5" />}
                    </IconButton>
                  )}
                </span>
                <span className="text-subsection text-foreground tabular-nums">{group.targetPercentage}%</span>
              </div>
              <RangeInput aria-label={`${group.label} target`} min={step}
                max={isLocked ? 100 : groupTargetLimit(groups, currentLock, step)} step={step}
                disabled={!editable || isLocked || groups.length - Number(Boolean(currentLock)) < 2}
                value={group.targetPercentage} onChange={event => onChange(changeGroupTarget(groups, group.key, Number(event.target.value), currentLock, step))}
                style={{ '--range-color': color } as CSSProperties} />
            </div>
          )
        })}
      </div>
    </div>
  )
}
