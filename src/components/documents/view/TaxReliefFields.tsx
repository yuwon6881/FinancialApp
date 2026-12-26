import { FormField } from '../../ui/FormField'
import { Input } from '../../ui/Input'

export type LimitDraft = { name: string; limit: string }
export type LimitDraftErrors = { name?: string; limit?: string; form?: string }

/** The name-and-limit pair, shared by reliefs and shared caps, and by editing and adding, so none can drift. */
export function LimitFields({
  nameLabel = 'Category',
  draft,
  errors,
  currency,
  autoFocus,
  onChange,
}: {
  nameLabel?: string
  draft: LimitDraft
  errors: LimitDraftErrors
  currency: string
  autoFocus?: boolean
  onChange: (field: keyof LimitDraft, value: string) => void
}) {
  return (
    <>
      <FormField label={nameLabel} required error={errors.name}>
        <Input autoFocus={autoFocus} value={draft.name} onChange={event => onChange('name', event.target.value)} controlSize="sm" />
      </FormField>
      <FormField label={`Limit (${currency})`} required error={errors.limit}>
        <Input type="number" min="0" step="0.01" inputMode="decimal" value={draft.limit} onChange={event => onChange('limit', event.target.value)} controlSize="sm" className="tabular-nums" />
      </FormField>
      {errors.form && <p role="alert" className="text-caption font-semibold text-destructive sm:col-span-2">{errors.form}</p>}
    </>
  )
}
