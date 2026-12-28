import React, { useState } from 'react'
import type * as api from '../../lib/api'
import { Button } from '../ui/Button'
import { CurrencySelect } from '../ui/CurrencySelect'
import { CustomSelect } from '../ui/CustomSelect'
import { FormField } from '../ui/FormField'
import { Input } from '../ui/Input'
import { FormActions } from './InvestmentFormParts'
import { focusFirstInvalidField } from '../ui/formValidation'
import type { InvestmentSuggestion } from '../../lib/investmentScanReview'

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
export const ManualInstrumentForm = ({ busy, suggestion, existingInstruments, onBack, onCancel, onSave }: {
  busy: boolean
  suggestion?: InvestmentSuggestion | null
  existingInstruments: { symbol: string; providerMic?: string }[]
  onBack: () => void
  onCancel: () => void
  onSave: (value: api.InstrumentMutation) => Promise<boolean>
}) => {
  const [symbol, setSymbol] = useState(suggestion?.symbol ?? '')
  const [name, setName] = useState(suggestion?.name ?? '')
  const [type, setType] = useState<InstrumentType>('Stock')
  const [currency, setCurrency] = useState(suggestion?.currency ?? '')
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
    <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2 rounded-control inset-group py-2 pl-3.5 pr-2">
      <p className="min-w-0 flex-1 basis-40 text-caption text-muted-foreground">
        Manual investments have no price feed. You record what you buy and sell; their market value shows as unknown.
      </p>
      <Button type="button" variant="secondary" size="sm" className="shrink-0" onClick={onBack}>Search instead</Button>
    </div>
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <FormField label="Symbol" required error={errors.symbol}>
        <Input maxLength={32} value={symbol} onChange={event => { setSymbol(event.target.value); setErrors(previous => ({ ...previous, symbol: undefined })) }} autoComplete="off" />
      </FormField>
      <FormField label="Name" required error={errors.name}>
        <Input maxLength={200} value={name} onChange={event => { setName(event.target.value); setErrors(previous => ({ ...previous, name: undefined })) }} autoComplete="off" />
      </FormField>
      <FormField label="Type">
        <CustomSelect<InstrumentType> value={type} onChange={setType} options={TYPE_OPTIONS} ariaLabel="Investment type" className="w-full" />
      </FormField>
      <FormField label="Currency" required error={errors.currency}>
        <CurrencySelect value={currency} onChange={value => { setCurrency(value); setErrors(previous => ({ ...previous, currency: undefined })) }} ariaLabel="Investment currency" className="w-full" required />
      </FormField>
    </div>
    <FormActions busy={busy} onCancel={onCancel} submitLabel="Save investment" />
  </form>
}
