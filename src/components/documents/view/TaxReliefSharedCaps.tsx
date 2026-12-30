import { useId, useRef, useState } from 'react'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import type { TaxReliefCategoryDefinition, TaxReliefSharedCap } from '../../../types'
import { roundMoney } from '../../../lib/money'
import { MAX_MONEY_AMOUNT } from '../../../lib/moneyLimits'
import { sharedCapOf } from '../../../lib/taxReliefTotals'
import { useSyncStatus } from '../../../lib/useOptimisticList'
import { cn } from '../../../lib/utils'
import { Button } from '../../ui/Button'
import { Checkbox } from '../../ui/Checkbox'
import { IconButton } from '../../ui/IconButton'
import { RowSyncStatus } from '../../ui/RowSyncBadge'
import { focusFirstInvalidField } from '../../ui/formValidation'
import { LimitFields, type LimitDraft, type LimitDraftErrors } from './TaxReliefFields'

export interface SharedCapInput {
  name: string
  limit: number
  categoryIds: string[]
}

export interface TaxReliefSharedCapsProps {
  caps: TaxReliefSharedCap[]
  categories: TaxReliefCategoryDefinition[]
  selectedYear?: number
  isReadOnly: boolean
  currency: string
  money: (value: number) => string
  activeSyncIds: ReadonlyArray<string | number>
  deletingId?: string | number | null
  /** Saves over the cap with this id, or adds a new one for null. */
  onSave: (capId: string | null, input: SharedCapInput) => Promise<unknown>
  onDelete: (capId: string) => Promise<unknown>
}

interface CapFormProps {
  cap?: TaxReliefSharedCap
  caps: TaxReliefSharedCap[]
  categories: TaxReliefCategoryDefinition[]
  currency: string
  onSubmit: (input: SharedCapInput) => void
  onCancel: () => void
}

function CapForm({ cap, caps, categories, currency, onSubmit, onCancel }: CapFormProps) {
  'use no memo'
  const [draft, setDraft] = useState<LimitDraft>({ name: cap?.name ?? '', limit: cap ? String(cap.limit) : '' })
  const [memberIds, setMemberIds] = useState<ReadonlySet<string>>(
    () => new Set(cap ? categories.filter(category => sharedCapOf(category, caps)?.id === cap.id).map(category => category.id) : []),
  )
  const [errors, setErrors] = useState<LimitDraftErrors & { members?: string }>({})
  const formRef = useRef<HTMLDivElement>(null)
  const membersErrorId = useId()

  const submit = () => {
    const name = draft.name.trim()
    const limit = roundMoney(Number(draft.limit))
    const categoryIds = categories.map(category => category.id).filter(id => memberIds.has(id))
    const next: typeof errors = {}
    if (!name) next.name = 'Give the shared cap a name.'
    else if (name.length > 120) next.name = 'Names must be 120 characters or fewer.'
    else if (caps.some(other => other.id !== cap?.id && !other.isPendingDelete && other.name.trim().toLowerCase() === name.toLowerCase())) {
      next.name = 'A shared cap with this name already exists.'
    }
    if (!draft.limit.trim() || !Number.isFinite(limit) || limit <= 0) next.limit = 'Enter a limit greater than zero.'
    else if (limit > MAX_MONEY_AMOUNT) next.limit = 'That limit is larger than this tracker supports.'
    if (categoryIds.length < 2) next.members = 'Choose at least two reliefs that share this limit.'
    setErrors(next)
    if (Object.keys(next).length > 0) {
      focusFirstInvalidField(formRef)
      return
    }
    onSubmit({ name, limit, categoryIds })
  }

  return (
    <div ref={formRef} className="grid gap-3 py-1 sm:grid-cols-2">
      <LimitFields
        nameLabel="Shared cap"
        draft={draft}
        errors={errors}
        currency={currency}
        autoFocus={!cap}
        onChange={(field, value) => {
          setDraft(current => ({ ...current, [field]: value }))
          setErrors(current => ({ ...current, [field]: undefined }))
        }}
      />
      <fieldset className="min-w-0 sm:col-span-2" aria-describedby={errors.members ? membersErrorId : undefined}>
        <legend className="text-label font-medium text-foreground">Reliefs that share it</legend>
        <div className="mt-1 grid sm:grid-cols-2 sm:gap-x-4">
          {categories.filter(category => !category.isPendingDelete).map(category => {
            // A relief counts towards one cap at most, so one already taken says where it is.
            const other = sharedCapOf(category, caps)
            const takenBy = other && other.id !== cap?.id ? other : undefined
            return (
              <label key={category.id} className={cn('flex min-h-11 min-w-0 items-center gap-2.5 text-body', takenBy ? 'text-muted-foreground' : 'cursor-pointer text-foreground')}>
                <Checkbox
                  checked={memberIds.has(category.id)}
                  disabled={Boolean(takenBy)}
                  invalid={Boolean(errors.members) && !takenBy}
                  onChange={event => {
                    const { checked } = event.target
                    setMemberIds(current => {
                      const next = new Set(current)
                      if (checked) next.add(category.id)
                      else next.delete(category.id)
                      return next
                    })
                    setErrors(current => ({ ...current, members: undefined }))
                  }}
                />
                <span className="min-w-0 truncate">{category.name}</span>
                {takenBy && <span className="shrink-0 text-caption">In {takenBy.name}</span>}
              </label>
            )
          })}
        </div>
        {errors.members && <p id={membersErrorId} role="alert" className="mt-1 text-caption font-semibold text-destructive">{errors.members}</p>}
      </fieldset>
      <div className="flex items-center justify-end gap-2 sm:col-span-2">
        <Button variant="tertiary" size="sm" onClick={onCancel} aria-label="Close shared cap form">Cancel</Button>
        <Button size="sm" onClick={submit}>{cap ? 'Save' : 'Add'}</Button>
      </div>
    </div>
  )
}

/**
 * The limits several reliefs share, under the reliefs themselves. Each relief keeps its own limit;
 * the ones named here stop at the cap together as well.
 */
export function TaxReliefSharedCaps({
  caps,
  categories,
  selectedYear,
  isReadOnly,
  currency,
  money,
  activeSyncIds,
  deletingId,
  onSave,
  onDelete,
}: TaxReliefSharedCapsProps) {
  // Opened now and then for one edit: the compiler's memo cache would cost every install more than it saves here.
  'use no memo'
  // The cap being edited, 'new' while one is being added, or null.
  const [openForm, setOpenForm] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const { isSyncing, isDeleting } = useSyncStatus(caps, activeSyncIds, deletingId)
  const freeReliefs = categories.filter(category => !category.isPendingDelete && !sharedCapOf(category, caps))
  const canAdd = !isReadOnly && freeReliefs.length >= 2
  if (caps.length === 0 && !canAdd) return null

  const save = (capId: string | null) => (input: SharedCapInput) => {
    setOpenForm(null)
    void onSave(capId, input)
  }
  const form = (cap?: TaxReliefSharedCap) => (
    <CapForm cap={cap} caps={caps} categories={categories} currency={currency} onSubmit={save(cap?.id ?? null)} onCancel={() => setOpenForm(null)} />
  )

  return (
    <section aria-labelledby="tax-relief-shared-caps" className="mt-5">
      <h3 id="tax-relief-shared-caps" className="text-body font-semibold text-foreground">Shared caps</h3>
      <p className="mt-0.5 text-caption text-muted-foreground">When one limit covers several reliefs together, they stop at it even if each still has room of its own.</p>
      <ul aria-label={`Shared caps for YA ${selectedYear}`} className="mt-2 divide-y divide-border/60 overflow-hidden rounded-control ring-1 ring-border/60">
        {caps.map(cap => {
          const members = categories.filter(category => sharedCapOf(category, caps)?.id === cap.id)
          return (
            <li key={cap.id} className={cn('px-3 py-2.5 transition-colors sm:px-4', openForm === cap.id && 'bg-surface-2/60 dark:bg-surface-3/40')}>
              {openForm === cap.id ? form(cap) : confirmingDeleteId === cap.id ? (
                <div className="space-y-2 py-0.5">
                  <p className="text-body text-foreground">Remove <span className="font-semibold">{cap.name}</span> from YA {selectedYear}?</p>
                  <p className="text-caption text-muted-foreground">Its reliefs stay, each against its own limit. Earlier years keep the cap.</p>
                  <div className="flex items-center justify-end gap-2">
                    <Button variant="tertiary" size="sm" onClick={() => setConfirmingDeleteId(null)}>Cancel</Button>
                    <Button variant="destructive" size="sm" onClick={() => { setConfirmingDeleteId(null); void onDelete(cap.id) }}>
                      <Trash2 className="size-3.5 shrink-0" aria-hidden="true" /> Remove
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="truncate text-body font-medium text-foreground">{cap.name}</p>
                      <RowSyncStatus
                        entityLabel="shared cap"
                        isDeleting={isDeleting(cap.id)}
                        isSyncing={isSyncing(cap.id)}
                        isPending={cap.isPendingSync && !isSyncing(cap.id)}
                      />
                    </div>
                    <p className="mt-0.5 text-caption text-muted-foreground tabular-nums">
                      Up to {money(cap.limit)} together{members.length > 0 ? ` · ${members.map(member => member.name).join(', ')}` : ' · no reliefs left in it'}
                    </p>
                  </div>
                  {!isReadOnly && !cap.isPendingDelete && (
                    <div className="flex shrink-0 items-center gap-0.5">
                      <Button variant="tertiary" size="sm" onClick={() => { setConfirmingDeleteId(null); setOpenForm(cap.id) }} aria-label={`Edit ${cap.name} shared cap`} className="text-muted-foreground hover:text-foreground">
                        <Pencil className="size-3.5" aria-hidden="true" /> Edit
                      </Button>
                      <IconButton
                        label={`Remove ${cap.name} shared cap`}
                        onClick={() => { setOpenForm(null); setConfirmingDeleteId(cap.id) }}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </IconButton>
                    </div>
                  )}
                </div>
              )}
            </li>
          )
        })}
        {canAdd && (
          <li className={cn('px-3 py-2.5 sm:px-4', openForm === 'new' && 'bg-primary/5')}>
            {openForm === 'new' ? form() : (
              <Button variant="tertiary" size="sm" onClick={() => { setConfirmingDeleteId(null); setOpenForm('new') }} className="-ml-2 text-accent-ink">
                <Plus className="size-4" aria-hidden="true" /> Add shared cap
              </Button>
            )}
          </li>
        )}
      </ul>
    </section>
  )
}
