import { useState, type FormEvent } from 'react'
import { ArrowLeftRight, Trash2, X } from 'lucide-react'
import type { ForecastBucket, ForecastScenarioItem } from '../../types'
import { FORECAST_BUCKETS } from '../../types'
import {
  buildScenarioChange, defaultChangeLabel, FORECAST_LABEL_MAX, formatForecastDay, type ScenarioChangeDraft, type ScenarioChangeKind,
} from '../../lib/forecastScenario'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { DatePicker } from '../ui/DatePicker'
import { FormField } from '../ui/FormField'
import { IconButton } from '../ui/IconButton'
import { Input } from '../ui/Input'
import { ModalActions } from '../ui/ModalActions'
import { PillSwitch } from '../ui/PillSwitch'
import { SegmentedChoice } from '../ui/SegmentedChoice'
import { SmartAmountInput } from '../ui/SmartAmountInput'

const KIND_OPTIONS: { value: ScenarioChangeKind; label: string; ariaLabel: string }[] = [
  { value: 'spend', label: 'Spend', ariaLabel: 'Spend from a category' },
  { value: 'move', label: 'Move', ariaLabel: 'Move money between categories' },
  { value: 'add', label: 'Add', ariaLabel: 'Add money to a category' },
  { value: 'income', label: 'Income', ariaLabel: 'Extra income' },
]
const KIND_HINTS: Record<ScenarioChangeKind, string> = {
  move: 'Your total stays the same; only where the money sits changes.',
  spend: 'A cost to plan for, such as a repair or a trip.',
  add: 'Money that lands in one category, such as a gift kept for Rewards.',
  income: 'Extra income, split using your allocation settings.',
}
const BUCKET_OPTIONS = FORECAST_BUCKETS.map(bucket => ({ value: bucket, label: bucket }))

/** What the sheet opens with: a new change, one cycle's, a proposed move, or a change to edit. */
export interface WhatIfRequest {
  title: string
  description?: string
  /** The dates the change may use. */
  min: string
  max: string | undefined
  initial?: Partial<ScenarioChangeDraft>
  /** The change being edited. */
  editing?: string
}

export function ForecastWhatIfSheet({ request, currency, remainingSlots, onClose, onSubmit, onDelete }: {
  request: WhatIfRequest
  currency: string
  /** How many lines still fit, those of the change being edited included. */
  remainingSlots: number
  onClose: () => void
  onSubmit: (items: ForecastScenarioItem[]) => void
  /** Given while editing. */
  onDelete?: () => void
}) {
  const { title, description, min, max, initial, editing } = request
  const [draft, setDraft] = useState<ScenarioChangeDraft>({
    kind: 'spend', label: '', date: min, amount: '', bucket: initial?.kind === 'move' ? 'Rewards' : 'Essentials', toBucket: 'Essentials', everyCycle: false, ...initial,
  })
  const [error, setError] = useState<string | null>(null)
  const update = (change: Partial<ScenarioChangeDraft>) => { setDraft(previous => ({ ...previous, ...change })); setError(null) }
  const isMove = draft.kind === 'move'

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const result = buildScenarioChange(draft, () => crypto.randomUUID())
    if (typeof result === 'string') {
      setError(result)
      return
    }
    // An edited change may keep a date that has passed, as one that repeats often has.
    if (draft.date !== initial?.date && (draft.date < min || (max && draft.date > max))) {
      setError(description ? 'Pick a date within this cycle.' : 'Pick a date within the forecast.')
      return
    }
    if (result.length > remainingSlots) {
      setError(isMove ? 'A move needs two free slots. Remove a what-if or choose another change.' : 'The forecast is full. Remove a what-if to add this change.')
      return
    }
    onSubmit(result)
  }

  return (
    <BottomSheet isOpen title={title} description={description} onClose={onClose} maxWidthClassName="max-w-xl" stickyFooter
      headerActions={editing && (
        <IconButton label="Close what-if" onClick={onClose}>
          <X className="size-4" aria-hidden="true" />
        </IconButton>
      )}
      footer={(
        <ModalActions>
          {onDelete
            ? <Button type="button" variant="destructive-outline" size="md" className="sm:mr-auto" onClick={onDelete}><Trash2 className="size-4" aria-hidden="true" /> Delete</Button>
            : <Button type="button" variant="secondary" size="md" onClick={onClose}>Cancel</Button>}
          <Button type="submit" form="forecast-what-if-form" variant="primary" size="md">{editing ? 'Save change' : 'Add to forecast'}</Button>
        </ModalActions>
      )}>
      <form id="forecast-what-if-form" noValidate onSubmit={submit} className="space-y-4">
        <div className="space-y-1.5">
          <SegmentedChoice value={draft.kind} options={KIND_OPTIONS} label="What-if type" fill
            onChange={kind => update(kind === 'move' && draft.bucket === draft.toBucket
              // A move needs two different buckets; keep the chosen one as the destination.
              ? { kind, bucket: FORECAST_BUCKETS.find(bucket => bucket !== draft.toBucket) ?? draft.bucket }
              : { kind })} />
          <p className="text-caption text-muted-foreground">{KIND_HINTS[draft.kind]}</p>
        </div>
        <FormField label={`Amount (${currency})`}>
          <SmartAmountInput value={draft.amount} placeholder="0.00"
            onChange={event => update({ amount: event.target.value })} />
        </FormField>
        {isMove ? (
          <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-end gap-2">
            <FormField label="From">
              <CustomSelect value={draft.bucket} options={BUCKET_OPTIONS} className="w-full" ariaLabel="Move from"
                onChange={(bucket: ForecastBucket) => update({ bucket })} />
            </FormField>
            <IconButton type="button" variant="secondary" label="Swap direction"
              onClick={() => update({ bucket: draft.toBucket, toBucket: draft.bucket })}>
              <ArrowLeftRight className="size-4" aria-hidden="true" />
            </IconButton>
            <FormField label="To">
              <CustomSelect value={draft.toBucket} options={BUCKET_OPTIONS} className="w-full" ariaLabel="Move to"
                onChange={(toBucket: ForecastBucket) => update({ toBucket })} />
            </FormField>
          </div>
        ) : draft.kind !== 'income' && (
          <FormField label="Category">
            <CustomSelect value={draft.bucket} options={BUCKET_OPTIONS} className="w-full" ariaLabel="Category"
              onChange={(bucket: ForecastBucket) => update({ bucket })} />
          </FormField>
        )}
        <div className="grid gap-4 sm:grid-cols-2 sm:gap-3">
          <FormField label="Date">
            <DatePicker value={draft.date} min={min} max={max} className="w-full"
              onChange={date => update({ date })} />
          </FormField>
          <FormField label="Name (optional)">
            <Input value={draft.label} maxLength={FORECAST_LABEL_MAX} placeholder={defaultChangeLabel(draft)}
              onChange={event => update({ label: event.target.value })} />
          </FormField>
        </div>
        <div className="flex min-h-11 items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-body text-foreground">Repeat every cycle</p>
            <p className="text-caption text-muted-foreground">
              {draft.everyCycle && draft.date ? `From ${formatForecastDay(draft.date)}, then once in each later cycle.` : 'Happens once.'}
            </p>
          </div>
          <PillSwitch checked={draft.everyCycle} ariaLabel="Repeat every cycle" onChange={everyCycle => update({ everyCycle })} />
        </div>
        {error && <p role="alert" className="text-body text-destructive">{error}</p>}
      </form>
    </BottomSheet>
  )
}
