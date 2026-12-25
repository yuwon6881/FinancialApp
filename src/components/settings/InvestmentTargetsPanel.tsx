import type { Dispatch, SetStateAction } from 'react'
import { Check, Pencil } from 'lucide-react'
import type { InvestmentGroup, InvestmentPlan } from '../../types'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { PillSwitch } from '../ui/PillSwitch'
import { panelClass } from '../ui/panelStyles'
import { InvestmentDriftSettings } from './InvestmentDriftSettings'
import { InvestmentGroupTargets } from './InvestmentGroupTargets'

/**
 * Targets depend on groups, so the switch explains what it is waiting for instead of letting a
 * person turn on a mix with nothing to divide. Drift alerts only mean something against a target,
 * so they live here too. Everything reads as plain numbers until Edit brings the sliders out.
 */
export function InvestmentTargetsPanel({
  enabled, grouping, groups, currentMix, plan, savedPlan, setPlan, disabled, editing, onEditingChange, onEnabledChange, onGroupsChange,
}: {
  enabled: boolean
  grouping: boolean
  groups: InvestmentGroup[]
  currentMix?: ReadonlyMap<string, number>
  plan: InvestmentPlan
  savedPlan?: InvestmentPlan
  setPlan: Dispatch<SetStateAction<InvestmentPlan>>
  disabled: boolean
  /** Whether the sliders are out. The page holds it, since saving or cancelling puts them away. */
  editing: boolean
  onEditingChange: (editing: boolean) => void
  onEnabledChange: (enabled: boolean) => void
  onGroupsChange: (groups: InvestmentGroup[]) => void
}) {
  const available = grouping && groups.length > 0
  const active = available && enabled
  const status = !grouping
    ? 'Turn on investment groups first.'
    : groups.length === 0
      ? 'Add a group first.'
      : !enabled
        ? 'Off. Groups still show what you hold.'
        : null

  return (
    <section aria-labelledby="investment-targets-title" className={cn(panelClass, 'w-full min-w-0 p-4 sm:p-6')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="investment-targets-title" className="text-section text-foreground">Portfolio targets</h3>
          <p className="mt-1 text-caption text-muted-foreground">
            How much each group should hold, and when to flag drift.
          </p>
        </div>
        <PillSwitch checked={active} onChange={onEnabledChange} disabled={disabled || !available} ariaLabel="Use portfolio targets" />
      </div>
      {status && <p className="mt-3 rounded-control inset-group p-3 text-caption text-muted-foreground">{status}</p>}
      {active && (
        <>
          <InvestmentGroupTargets key={editing ? 'editing' : 'settled'} groups={groups} editing={editing} disabled={disabled}
            currentMix={currentMix} onChange={onGroupsChange} />
          <InvestmentDriftSettings plan={plan} savedPlan={savedPlan} editing={editing} disabled={disabled} setPlan={setPlan} />
          <div className="mt-3 flex justify-end">
            <Button variant="secondary" onClick={() => onEditingChange(!editing)} disabled={disabled} aria-expanded={editing}>
              {editing ? <Check className="size-4" aria-hidden="true" /> : <Pencil className="size-4" aria-hidden="true" />}
              {editing ? 'Done' : 'Edit targets'}
            </Button>
          </div>
        </>
      )}
    </section>
  )
}
