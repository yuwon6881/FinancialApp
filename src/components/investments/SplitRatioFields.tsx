import { useId } from 'react'
import { FormField } from '../ui/FormField'
import { Input } from '../ui/Input'
import { splitRatioIssue, splitRatioLabel } from '../../lib/investmentSplit'

const parse = (value: string) => (value.trim() === '' ? undefined : Number(value))

/**
 * The two halves of a split ratio, read the way a broker notice states it: so many units held
 * became so many. A split moves no money, so these replace every amount field on the form.
 */
export function SplitRatioFields({ splitFrom, splitTo, error, onSplitFromChange, onSplitToChange }: {
  splitFrom: string
  splitTo: string
  error?: string
  onSplitFromChange: (value: string) => void
  onSplitToChange: (value: string) => void
}) {
  const from = parse(splitFrom)
  const to = parse(splitTo)
  const summaryId = useId()
  const fields = [
    { label: 'Units before', hint: 'How many units you held', value: splitFrom, onChange: onSplitFromChange },
    { label: 'Units after', hint: 'How many they became', value: splitTo, onChange: onSplitToChange, error },
  ]
  return (
    <>
      {fields.map(field => (
        <FormField key={field.label} label={field.label} hint={field.hint} hintClassName="text-xs font-normal" error={field.error} required>
          <Input type="number" inputMode="decimal" min="0" step="any" value={field.value} aria-describedby={summaryId} onChange={event => field.onChange(event.target.value)} />
        </FormField>
      ))}
      <p id={summaryId} className="rounded-xl bg-surface-2 px-3 py-2.5 text-caption text-muted-foreground sm:col-span-2 dark:bg-surface-3">
        {splitRatioIssue(from, to) === null && <span className="font-semibold text-foreground">{splitRatioLabel(from, to)}. </span>}
        No cash moves; the cost of each unit changes instead. Date it on the first day of trading at the new price.
      </p>
    </>
  )
}
