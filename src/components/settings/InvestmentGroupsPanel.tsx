import { UNASSIGNED_SLEEVE_LABEL } from '../../lib/investmentAllocation'
import { useState } from 'react'
import { Info, Pencil, Plus, Trash2 } from 'lucide-react'
import type { InvestmentAllocationOverview, InvestmentGroup } from '../../types'
import { addInvestmentGroup, investmentGroupColor, MAX_INVESTMENT_GROUPS, releasedByRemoval, removeInvestmentGroup, renameInvestmentGroup } from '../../lib/investmentGroups'
import { cn } from '../../lib/utils'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { Input } from '../ui/Input'
import { PillSwitch } from '../ui/PillSwitch'
import { panelClass } from '../ui/panelStyles'

type Assignment = InvestmentAllocationOverview['assignments'][number]

export function InvestmentGroupsPanel({ enabled, onEnabledChange, groups, assignments, targetsActive, disabled, onChange }: {
  enabled: boolean
  onEnabledChange: (enabled: boolean) => void
  groups: InvestmentGroup[]
  assignments: readonly Assignment[]
  targetsActive: boolean
  disabled: boolean
  onChange: (groups: InvestmentGroup[]) => void
}) {
  // One name form at a time: with a key it renames that group, without one it adds a group.
  const [form, setForm] = useState<{ key?: string; name: string } | null>(null)
  // The renamed row's button takes the focus back when the form that replaced it closes.
  const [renamedKey, setRenamedKey] = useState<string>()
  const label = form?.name.trim() ?? ''
  const duplicateName = groups.some(group => group.key !== form?.key && group.label.toLowerCase() === label.toLowerCase())
  const atCapacity = groups.length >= MAX_INVESTMENT_GROUPS
  const counts = new Map<string, number>()
  for (const assignment of assignments) {
    if (assignment.sleeve) counts.set(assignment.sleeve, (counts.get(assignment.sleeve) ?? 0) + 1)
  }
  const released = releasedByRemoval(groups, assignments)
  const close = () => { setRenamedKey(form?.key); setForm(null) }
  const canSubmit = !disabled && label !== '' && !duplicateName && (form?.key !== undefined || !atCapacity)

  const submit = () => {
    if (!canSubmit) return
    onChange(form?.key !== undefined ? renameInvestmentGroup(groups, form.key, label) : addInvestmentGroup(groups, label, targetsActive))
    close()
  }
  const nameForm = form && (
    <form noValidate className="w-full space-y-2" onSubmit={event => { event.preventDefault(); submit() }}>
      <Input aria-label="Group name" placeholder="Group name" value={form.name} maxLength={60} disabled={disabled} autoFocus
        onChange={event => setForm({ ...form, name: event.target.value })} />
      {duplicateName && <p role="status" className="text-caption text-destructive">A group already uses this name.</p>}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <Button variant="tertiary" className="shrink-0 whitespace-nowrap" onClick={close}>Cancel</Button>
        <Button type="submit" variant="secondary" className="shrink-0 whitespace-nowrap" disabled={!canSubmit}>{form.key === undefined ? 'Add group' : 'Rename'}</Button>
      </div>
    </form>
  )

  return (
    <section aria-labelledby="investment-groups-title" className={cn(panelClass, 'w-full min-w-0 p-4 sm:p-6')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 id="investment-groups-title" className="text-section text-foreground">Investment groups</h3>
          <p className="mt-1 text-caption text-muted-foreground">
            Sort your investments into groups you name, such as shares, bonds or property.
          </p>
        </div>
        <PillSwitch checked={enabled} onChange={onEnabledChange} disabled={disabled} ariaLabel="Group investments" />
      </div>

      {!enabled ? (
        <p className="mt-3 rounded-control inset-group p-3 text-caption text-muted-foreground">
          {groups.length > 0
            ? 'Off. Turning it back on restores your groups.'
            : 'Off. Turn it on to add your first group.'}
        </p>
      ) : (
        <>
          {groups.length === 0 ? (
            <p className="mt-3 rounded-control inset-group p-3 text-caption text-muted-foreground">
              No groups yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border/60">
              {groups.map((group, index) => {
                const count = counts.get(group.key) ?? 0
                if (form?.key === group.key) return <li key={group.key} className="py-2">{nameForm}</li>
                return (
                  <li key={group.key} className="flex items-center gap-2 py-2">
                    <span className="flex min-w-0 flex-1 items-center gap-2">
                      <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: investmentGroupColor(index) }} />
                      <span className="min-w-0">
                        <span className="block wrap-anywhere text-label text-foreground">{group.label}</span>
                        <span className="block text-caption text-muted-foreground">
                          {count === 0 ? 'No investments' : `${count} investment${count === 1 ? '' : 's'}`}
                        </span>
                      </span>
                    </span>
                    <IconButton label={`Rename ${group.label} group`} disabled={disabled} tooltip="Rename group"
                      autoFocus={renamedKey === group.key} onClick={() => setForm({ key: group.key, name: group.label })}
                      className="-mr-2 text-muted-foreground hover:text-foreground">
                      <Pencil className="size-4" aria-hidden="true" />
                    </IconButton>
                    <IconButton label={`Remove ${group.label} group`} disabled={disabled} tooltip="Remove group"
                      onClick={() => onChange(removeInvestmentGroup(groups, group.key, targetsActive))}
                      className="text-muted-foreground hover:text-destructive">
                      <Trash2 className="size-4" aria-hidden="true" />
                    </IconButton>
                  </li>
                )
              })}
            </ul>
          )}

          {released.length > 0 && (
            <p role="status" className="mt-2 flex gap-2 rounded-control inset-group p-3 text-caption text-muted-foreground">
              <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
              <span>
                Saving moves {released.map(item => item.symbol).join(', ')} to “{UNASSIGNED_SLEEVE_LABEL}”. You can undo straight after saving.
              </span>
            </p>
          )}

          {form && form.key === undefined ? <div className="mt-3">{nameForm}</div> : (
            <div className="mt-3 flex justify-end">
              <Button variant="secondary" onClick={() => setForm({ name: '' })} disabled={disabled || atCapacity}>
                <Plus className="size-4" aria-hidden="true" /> Add group
              </Button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
