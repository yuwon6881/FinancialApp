import React, { useState } from 'react'
import type * as api from '../../lib/api'
import { Button } from '../ui/Button'
import { CurrencySelect } from '../ui/CurrencySelect'
import { CustomSelect } from '../ui/CustomSelect'
import { FormField } from '../ui/FormField'
import { Input } from '../ui/Input'
import { MutationButtonContent } from '../ui/MutationButtonContent'
import { focusFirstInvalidField } from '../ui/formValidation'

type InstrumentType = api.InstrumentMutation['type']

const TYPE_OPTIONS: { value: InstrumentType; label: string }[] = [
  { value: 'Stock', label: 'Stock' },
  { value: 'ETF', label: 'ETF' },
  { value: 'MutualFund', label: 'Mutual fund' },
]

type ManualErrors = Partial<Record<'symbol' | 'name' | 'currency', string>>

/**
 * An investment the market-data provider does not track (or cannot be searched right now). It is
 * saved as a manual entry: activity and cost are recorded as usual, and with no price feed its
 * market value stays unknown rather than being shown as zero.
 */
export const ManualInstrumentForm = ({ busy, existingInstruments, onBack, onCancel, onSave }: {
  busy: boolean
  existingInstruments: { symbol: string; providerMic?: string }[]
  onBack: () => void
  onCancel: () => void
  onSave: (value: api.InstrumentMutation) => Promise<boolean>
}) => {
  const [symbol, setSymbol] = useState('')
  const [name, setName] = useState('')
  const [type, setType] = useState<InstrumentType>('Stock')
  const [currency, setCurrency] = useState('')
  const [errors, setErrors] = useState<ManualErrors>({})

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const normalizedSymbol = symbol.trim().toUpperCase()
    const next: ManualErrors = {}
    if (!normalizedSymbol) next.symbol = 'Symbol is required.'
    else if (existingInstruments.some(instrument =>
      instrument.symbol.toUpperCase() === normalizedSymbol && !instrument.providerMic)) {
      next.symbol = 'An investment with this symbol is already saved.'
    }
    if (!name.trim()) next.name = 'Name is required.'
    if (!currency) next.currency = 'Choose a currency.'
    if (Object.keys(next).length > 0) {
      setErrors(next)
      focusFirstInvalidField(event.currentTarget)
      return
    }
    setErrors({})
    void onSave({ symbol: normalizedSymbol, name: name.trim(), type, currency, isCustom: true })
  }

  return <form noValidate className="space-y-4" onSubmit={submit}>
    <p className="text-caption text-muted-foreground">
      Manual investments have no price feed. You record what you buy and sell; their market value shows as unknown.
    </p>
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <FormField label="Symbol" required error={errors.symbol}>
        <Input maxLength={32} value={symbol} onChange={event => { setSymbol(event.target.value); setErrors(previous => ({ ...previous, symbol: undefined })) }} placeholder="e.g. ASNB" autoComplete="off" />
      </FormField>
      <FormField label="Name" required error={errors.name}>
        <Input maxLength={200} value={name} onChange={event => { setName(event.target.value); setErrors(previous => ({ ...previous, name: undefined })) }} placeholder="e.g. Amanah Saham Bumiputera" autoComplete="off" />
      </FormField>
      <FormField label="Type">
        <CustomSelect<InstrumentType> value={type} onChange={setType} options={TYPE_OPTIONS} ariaLabel="Investment type" className="w-full" />
      </FormField>
      <FormField label="Currency" required error={errors.currency}>
        <CurrencySelect value={currency} onChange={value => { setCurrency(value); setErrors(previous => ({ ...previous, currency: undefined })) }} ariaLabel="Investment currency" className="w-full" required />
      </FormField>
    </div>
    <div className="sticky bottom-0 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 bg-popover pt-4">
      <Button type="button" variant="tertiary" className="mr-auto" onClick={onBack}>Search instead</Button>
      <Button type="button" variant="tertiary" onClick={onCancel}>Cancel</Button>
      <Button type="submit" disabled={busy} aria-busy={busy}>
        <MutationButtonContent state={busy ? 'saving' : null} entityLabel="investment" idleLabel="Save investment" />
      </Button>
    </div>
  </form>
}
