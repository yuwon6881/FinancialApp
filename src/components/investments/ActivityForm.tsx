import React, { useState } from 'react'
import type {
  InvestmentActivity,
  InvestmentPortfolio,
  InvestmentTransactionType,
} from '../../types'
import type { InvestmentActivityScanResult } from '../../lib/api'
import type * as api from '../../lib/api'
import {
  INVESTMENT_DECIMALS,
  MAX_INVESTMENT_AMOUNT,
  type PendingInvestmentActivity,
  validateActivityBalances,
} from '../../lib/investmentValidation'
import { Button } from '../ui/Button'
import { CustomSelect } from '../ui/CustomSelect'
import { DatePicker } from '../ui/DatePicker'
import { Input } from '../ui/Input'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { focusFirstInvalidField } from '../ui/formValidation'
import { ReceiptScanPicker } from '../ledger/transaction-form/ReceiptScanPicker'
import { ReceiptScanStatus } from '../ledger/transaction-form/ReceiptScanStatus'
import { splitRatioIssue } from '../../lib/investmentSplit'
import { financialDate } from '../../lib/financialDate'
import { typedAmount } from '../../lib/math'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { INVESTMENT_ACTIVITY_TYPES } from '../../lib/investmentActivityDisplay'
import { isCashMovementScan } from '../../lib/investmentScanKind'
import {
  amountsFromScan,
  findRecordedActivity,
  formatExactPrice,
  formatWorkedOutPrice,
  formatWorkedOutUnits,
  investmentSuggestion,
  repeatNote,
  scanNotes,
  scannedAccountId,
  scannedInstrumentId,
  type InvestmentSuggestion,
  type WorkedOutField,
} from '../../lib/investmentScanReview'
import { Field, FormActions, FormGrid } from './InvestmentFormParts'
import { ScanReviewCard } from './ScanReviewCard'
import { SplitRatioFields } from './SplitRatioFields'
import { useInvestmentScan, type InvestmentScanProps } from './view/useInvestmentScan'
import { useRecordedActivity } from './view/useRecordedMatches'

// A scan reads no split ratio, so a split is always entered by hand.
const scannableTypes = INVESTMENT_ACTIVITY_TYPES.filter(value => value.value !== 'Split')

// Read with its sums worked out: on a phone the field keeps its focus when Save is tapped.
const numberOrUndefined = (value: string) => value.trim() === '' ? undefined : typedAmount(value, INVESTMENT_DECIMALS)
const positiveNumberOrUndefined = (value: string) => {
  const n = numberOrUndefined(value)
  return n !== undefined && n > 0 && !isNaN(n) ? n : undefined
}
const fmtMoney = (value: number) => value.toFixed(2)

// Which inputs an activity type actually puts in front of the user. A value left behind in a
// field the current type hides is still submitted, so nothing — a scan least of all — may write
// to one of these unless the type it belongs to shows it.
const showsUnits = (type: InvestmentTransactionType) => ['Buy', 'Sell'].includes(type)
const showsUnitPrice = (type: InvestmentTransactionType) => ['Buy', 'Sell'].includes(type)
const showsFeesAndTaxes = (type: InvestmentTransactionType) => type !== 'FeeTax' && type !== 'Split'
// An unreadable type opens the form on its default and is asked about; only cash belongs elsewhere.
const acceptsActivityScan = (value: InvestmentActivityScanResult['type']) => !isCashMovementScan(value)
const scannedType = (result: InvestmentActivityScanResult | null | undefined) =>
  scannableTypes.find(value => value.value === result?.type)?.value

/** What was in the form when it closed to add an investment, so it reopens as it was left. */
export interface ActivityDraft {
  type: InvestmentTransactionType
  accountId: string
  instrumentId: string
  tradeDate: string
  units: string
  unitPrice: string
  cashAmount: string
  fees: string
  taxes: string
  workedOut: WorkedOutField
}

export const ActivityForm = ({ portfolio, initial, pendingActivities, busy, resume, onCancel, onSave, onNeedAccount, onNeedInstrument, ...scanProps }: InvestmentScanProps & {
  portfolio: InvestmentPortfolio | null
  initial: InvestmentActivity | null
  pendingActivities: PendingInvestmentActivity[]
  busy: boolean
  /** Only the investment is known when it was added before the form could be filled in. */
  resume?: Pick<ActivityDraft, 'instrumentId'> & Partial<ActivityDraft> | null
  onCancel: () => void
  onSave: (value: api.InvestmentActivityMutation) => Promise<boolean>
  onNeedAccount: () => void
  onNeedInstrument: (suggestion?: InvestmentSuggestion | null, draft?: ActivityDraft) => void
}) => {
  const accounts = portfolio?.accounts.filter(value => !value.isArchived) ?? []
  const instruments = portfolio?.instruments.filter(value => !value.isArchived) ?? []
  const openingScan = !initial && scanProps.scanDraft && acceptsActivityScan(scanProps.scanDraft.result.type) ? scanProps.scanDraft.result : null
  const openingType = initial?.type ?? resume?.type ?? scannedType(openingScan) ?? 'Buy'
  const openingAmounts: Partial<ActivityDraft> | null = resume?.units !== undefined ? resume
    : openingScan ? amountsFromScan(openingScan, openingType) : null
  const [type, setType] = useState<InvestmentTransactionType>(openingType)
  const today = formatDateForApi(useFinancialToday())
  const trade = ['Buy', 'Sell'].includes(type)
  const [accountId, setAccountId] = useState(initial?.accountId ?? resume?.accountId
    ?? (openingScan ? scannedAccountId(openingScan, accounts) : accounts[0]?.id ?? ''))
  const [instrumentId, setInstrumentId] = useState(initial?.instrumentId ?? resume?.instrumentId
    ?? (openingScan ? scannedInstrumentId(openingScan, instruments) : instruments[0]?.id ?? ''))
  const [tradeDate, setTradeDate] = useState(initial?.tradeDate ?? resume?.tradeDate ?? openingScan?.tradeDate ?? financialDate())
  const [units, setUnits] = useState(initial?.units ? String(initial.units) : openingAmounts?.units ?? '')
  const [unitPrice, setUnitPrice] = useState(initial?.unitPrice != null ? formatExactPrice(initial.unitPrice) : openingAmounts?.unitPrice ?? '')
  const isFeeTaxEdit = initial?.type === 'FeeTax'
  const feeTaxTotal = isFeeTaxEdit ? (initial.cashAmount ?? 0) + (initial.fees ?? 0) + (initial.taxes ?? 0) : 0
  const [cashAmount, setCashAmount] = useState(
    isFeeTaxEdit
      ? (feeTaxTotal > 0 ? formatExactPrice(feeTaxTotal) : '')
      : initial?.cashAmount ? formatExactPrice(initial.cashAmount) : openingAmounts?.cashAmount ?? '',
  )
  const [workedOutField, setWorkedOutField] = useState<WorkedOutField>(openingAmounts?.workedOut ?? null)
  const [fees, setFees] = useState(isFeeTaxEdit ? '0.00' : initial?.fees != null ? formatExactPrice(initial.fees) : openingAmounts?.fees ?? '0.00')
  const [taxes, setTaxes] = useState(isFeeTaxEdit ? '0.00' : initial?.taxes != null ? formatExactPrice(initial.taxes) : openingAmounts?.taxes ?? '0.00')
  const [splitFrom, setSplitFrom] = useState(initial?.splitFrom != null ? String(initial.splitFrom) : '')
  const [splitTo, setSplitTo] = useState(initial?.splitTo != null ? String(initial.splitTo) : '')
  const [errors, setErrors] = useState<Record<string, string>>({})
  // A choice the user made before scanning is theirs; only the form's own default gives way.
  const [picked, setPicked] = useState({ account: false, instrument: false })
  // An archived or not-yet-loaded record has no option to show, so it counts as unchosen.
  const selectedInstrument = instruments.find(value => value.id === instrumentId)
  const accountChosen = accounts.some(value => value.id === accountId)

  const changeType = (next: InvestmentTransactionType) => {
    setType(next)
    setWorkedOutField(null)
    if (!showsUnits(next)) setUnits('')
    if (!showsUnitPrice(next)) setUnitPrice('')
    if (!showsFeesAndTaxes(next)) { setFees('0.00'); setTaxes('0.00') }
    if (next === 'Split') setCashAmount('')
    else { setSplitFrom(''); setSplitTo('') }
  }
  const applyScan = (scanned: InvestmentActivityScanResult) => {
    const nextType = scannedType(scanned) ?? (type === 'Split' ? 'Buy' : type)
    const amounts = amountsFromScan(scanned, nextType)
    const nextAccount = scannedAccountId(scanned, accounts)
    const nextInstrument = scannedInstrumentId(scanned, instruments)
    setType(nextType)
    if (nextAccount || !picked.account) setAccountId(nextAccount)
    if (nextInstrument || !picked.instrument) setInstrumentId(nextInstrument)
    if (scanned.tradeDate) setTradeDate(scanned.tradeDate)
    setUnits(amounts.units)
    setUnitPrice(amounts.unitPrice)
    setCashAmount(amounts.cashAmount)
    setFees(amounts.fees)
    setTaxes(amounts.taxes)
    setSplitFrom('')
    setSplitTo('')
    setWorkedOutField(amounts.workedOut)
    setErrors({})
  }
  const {
    result: scanResult, dismissResult, isScanning, scanError, setScanError, showScanPicker, setShowScanPicker,
    scanFileInputRef, scanGalleryInputRef, handleScan, clearScan,
  } = useInvestmentScan({
    ...scanProps,
    accepts: acceptsActivityScan,
    mismatchMessage: 'This looks like a cash movement, not a trade — record it under Cash',
    failureMessage: 'Could not scan this investment image. Please try a clearer image.',
    onResult: applyScan,
  })
  const recorded = useRecordedActivity(scanResult ? { accountId, instrumentId, type, date: tradeDate } : null)
  const repeated = scanResult && findRecordedActivity({
    accountId, instrumentId, type, tradeDate, units: numberOrUndefined(units), cashAmount: numberOrUndefined(cashAmount),
  }, [...pendingActivities, ...recorded])
  const suggestion = scanResult ? investmentSuggestion(scanResult) : null
  const notes = scanResult
    ? [...(repeated ? [repeatNote] : []), ...scanNotes(scanResult, { kind: 'activity', accountId, instrument: selectedInstrument })]
    : []

  const handleUnitsChange = (nextVal: string) => {
    if (trade && workedOutField === 'units') return
    setUnits(nextVal)
    setErrors(prev => ({ ...prev, units: '', form: '' }))
    if (!trade) return
    const u = positiveNumberOrUndefined(nextVal)
    const p = positiveNumberOrUndefined(unitPrice)
    const c = positiveNumberOrUndefined(cashAmount)

    if (workedOutField === 'gross') {
      if (!u) { setCashAmount(''); setWorkedOutField(null) }
      else if (p) setCashAmount(fmtMoney(u * p))
    } else if (workedOutField === 'price') {
      if (!u) { setUnitPrice(''); setWorkedOutField(null) }
      else if (c) setUnitPrice(formatWorkedOutPrice(c / u))
    } else {
      if (u && p && !c) { setCashAmount(fmtMoney(u * p)); setWorkedOutField('gross') }
      else if (u && c && !p) { setUnitPrice(formatWorkedOutPrice(c / u)); setWorkedOutField('price') }
      else if (u && p && c) { setCashAmount(fmtMoney(u * p)); setWorkedOutField('gross') }
    }
  }

  const handleUnitPriceChange = (nextVal: string) => {
    if (trade && workedOutField === 'price') return
    setUnitPrice(nextVal)
    setErrors(prev => ({ ...prev, unitPrice: '', form: '' }))
    if (!trade) return
    const p = positiveNumberOrUndefined(nextVal)
    const u = positiveNumberOrUndefined(units)
    const c = positiveNumberOrUndefined(cashAmount)

    if (workedOutField === 'gross') {
      if (!p) { setCashAmount(''); setWorkedOutField(null) }
      else if (u) setCashAmount(fmtMoney(u * p))
    } else if (workedOutField === 'units') {
      if (!p) { setUnits(''); setWorkedOutField(null) }
      else if (c) setUnits(formatWorkedOutUnits(c / p))
    } else {
      if (p && u && !c) { setCashAmount(fmtMoney(u * p)); setWorkedOutField('gross') }
      else if (p && c && !u) { setUnits(formatWorkedOutUnits(c / p)); setWorkedOutField('units') }
      else if (p && u && c) { setCashAmount(fmtMoney(u * p)); setWorkedOutField('gross') }
    }
  }

  const handleCashAmountChange = (nextVal: string) => {
    if (trade && workedOutField === 'gross') return
    setCashAmount(nextVal)
    setErrors(prev => ({ ...prev, cashAmount: '', form: '' }))
    if (!trade) return
    const c = positiveNumberOrUndefined(nextVal)
    const u = positiveNumberOrUndefined(units)
    const p = positiveNumberOrUndefined(unitPrice)

    if (workedOutField === 'price') {
      if (!c) { setUnitPrice(''); setWorkedOutField(null) }
      else if (u) setUnitPrice(formatWorkedOutPrice(c / u))
    } else if (workedOutField === 'units') {
      if (!c) { setUnits(''); setWorkedOutField(null) }
      else if (p) setUnits(formatWorkedOutUnits(c / p))
    } else {
      if (c && u && !p) { setUnitPrice(formatWorkedOutPrice(c / u)); setWorkedOutField('price') }
      else if (c && p && !u) { setUnits(formatWorkedOutUnits(c / p)); setWorkedOutField('units') }
      else if (c && u && p) { setUnitPrice(formatWorkedOutPrice(c / u)); setWorkedOutField('price') }
    }
  }

  if (!accounts.length || !instruments.length) return (
    <div>
      <p className="text-body text-muted-foreground">
        {accounts.length ? 'Add an investment' : instruments.length ? 'Add an account' : 'Add both an account and an investment'} before recording activity.
        {scanResult ? ' Your scan is kept until then.' : ''}
      </p>
      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        {!instruments.length && <Button variant={accounts.length ? 'primary' : 'secondary'} className="shrink-0" onClick={() => onNeedInstrument(suggestion)}>Add investment</Button>}
        {!accounts.length && <Button className="shrink-0" onClick={onNeedAccount}>Add account</Button>}
      </div>
    </div>
  )
  const needsUnits = showsUnits(type)
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const missing: Record<string, string> | null = !accountChosen ? { accountId: 'Choose the account.' } : !selectedInstrument ? { instrumentId: 'Choose the investment.' } : null
    if (missing) {
      setErrors(missing)
      focusFirstInvalidField(event.currentTarget)
      return
    }
    if (type === 'Split') {
      const from = positiveNumberOrUndefined(splitFrom)
      const to = positiveNumberOrUndefined(splitTo)
      const issue = splitRatioIssue(from, to)
      if (issue) {
        setErrors({ splitTo: issue })
        focusFirstInvalidField(event.currentTarget)
        return
      }
      setErrors({})
      void onSave({ accountId, instrumentId, type, tradeDate, splitFrom: from, splitTo: to, fees: 0, taxes: 0 })
        .then(saved => { if (saved) clearScan() })
      return
    }
    const positiveUnits = positiveNumberOrUndefined(units)
    const positivePrice = positiveNumberOrUndefined(unitPrice)
    const positiveGross = positiveNumberOrUndefined(cashAmount)
    const suppliedFields = [positiveUnits, positivePrice, positiveGross].filter(value => value !== undefined).length
    if (trade && suppliedFields < 2) {
      const field = positiveUnits === undefined
        ? 'units'
        : positivePrice === undefined
          ? 'unitPrice'
          : 'cashAmount'
      setErrors({ [field]: 'Enter any two of units, unit price, and gross amount; the missing value is calculated.' })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    const parseCharge = (raw: string) => (raw.trim() === '' ? 0 : numberOrUndefined(raw))
    const parsedFees = showsFeesAndTaxes(type) ? parseCharge(fees) : 0
    const parsedTaxes = showsFeesAndTaxes(type) ? parseCharge(taxes) : 0
    const fieldError: Record<string, string> | null = (parsedFees === undefined || !Number.isFinite(parsedFees) || parsedFees < 0)
      ? { fees: 'Enter a valid non-negative fee.' }
      : (parsedTaxes === undefined || !Number.isFinite(parsedTaxes) || parsedTaxes < 0)
        ? { taxes: 'Enter a valid non-negative tax.' }
        : parsedFees > MAX_INVESTMENT_AMOUNT
          ? { fees: 'Amount exceeds the maximum allowed.' }
          : parsedTaxes > MAX_INVESTMENT_AMOUNT
            ? { taxes: 'Amount exceeds the maximum allowed.' }
            : (positiveUnits !== undefined && positiveUnits > MAX_INVESTMENT_AMOUNT)
              || (positivePrice !== undefined && positivePrice > MAX_INVESTMENT_AMOUNT)
              || (positiveGross !== undefined && positiveGross > MAX_INVESTMENT_AMOUNT)
              ? { cashAmount: 'Amount exceeds the maximum allowed.' }
              : null
    if (fieldError) {
      setErrors(fieldError)
      focusFirstInvalidField(event.currentTarget)
      return
    }
    const feeAmount = parsedFees!
    const taxAmount = parsedTaxes!
    if ((type === 'Dividend' && positiveGross === undefined)
      || (type === 'FeeTax' && (positiveGross ?? 0) + feeAmount + taxAmount <= 0)) {
      setErrors({ cashAmount: type === 'Dividend' ? 'Enter a positive gross dividend.' : 'Enter a positive fee or tax charge.' })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    // The read-only fields display rounded figures. Keep the full result for validation and sync.
    const exactUnits = trade && workedOutField === 'units' && positiveGross && positivePrice
      ? positiveGross / positivePrice : positiveUnits
    const exactPrice = trade && workedOutField === 'price' && positiveGross && positiveUnits
      ? positiveGross / positiveUnits : positivePrice
    const issue = validateActivityBalances(portfolio, {
      type,
      accountId,
      instrumentId,
      units: exactUnits,
      unitPrice: exactPrice,
      cashAmount: positiveGross,
      fees: feeAmount,
      taxes: taxAmount,
    }, initial, pendingActivities)
    if (issue) {
      setErrors({ [issue.field]: issue.message })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    setErrors({})
    void onSave({
      accountId, instrumentId, type, tradeDate,
      units: needsUnits ? exactUnits : undefined,
      unitPrice: trade ? exactPrice : undefined,
      cashAmount: positiveGross,
      fees: feeAmount,
      taxes: taxAmount,
    }).then(saved => {
      if (saved) clearScan()
    })
  }
  const currencySuffix = selectedInstrument ? ` (${selectedInstrument.currency})` : ''
  const dateLabel = type === 'Split' ? 'Split date' : type === 'Dividend' ? 'Payment date' : type === 'FeeTax' ? 'Charge date' : 'Trade date'
  return <form noValidate onSubmit={submit} className="space-y-4">
    {!initial && <>
      <ReceiptScanPicker
        isScanning={isScanning}
        showScanPicker={showScanPicker}
        setShowScanPicker={setShowScanPicker}
        scanFileInputRef={scanFileInputRef}
        scanGalleryInputRef={scanGalleryInputRef}
        handleScanReceipt={handleScan}
        setScanError={setScanError}
        label="Scan investment activity"
        scanningLabel="Scanning investment activity..."
      />
      <ReceiptScanStatus
        showScanBanner={false}
        setShowScanBanner={() => undefined}
        scanError={scanError}
        setScanError={setScanError}
      />
      {scanResult && <ScanReviewCard
        title="Investment activity scanned"
        notes={notes}
        addLabel={`Add ${suggestion?.symbol || 'investment'}`}
        onAddInvestment={() => onNeedInstrument(suggestion, {
          type, accountId, instrumentId, tradeDate, units, unitPrice, cashAmount, fees, taxes, workedOut: workedOutField,
        })}
        onDismiss={dismissResult}
      />}
    </>}
    <FormGrid>
      <Field label="Activity type"><CustomSelect value={type} onChange={v => changeType(v as InvestmentTransactionType)} options={INVESTMENT_ACTIVITY_TYPES} ariaLabel="Activity type" className="w-full" /></Field>
      <Field label={dateLabel}><DatePicker value={tradeDate} onChange={setTradeDate} max={today} className="w-full" /></Field>
      <Field label="Account" error={errors.accountId}><CustomSelect value={accountChosen ? accountId : ''} placeholder="Choose an account" onChange={v => { setAccountId(v as string); setPicked(previous => ({ ...previous, account: true })); setErrors(previous => ({ ...previous, accountId: '' })) }} options={accounts.map(a => ({ value: a.id, label: a.name }))} ariaLabel="Account" className="w-full" /></Field>
      <Field label="Investment" error={errors.instrumentId}><CustomSelect value={selectedInstrument?.id ?? ''} placeholder="Choose an investment" onChange={v => { setInstrumentId(v as string); setPicked(previous => ({ ...previous, instrument: true })); setErrors(previous => ({ ...previous, instrumentId: '' })) }} options={instruments.map(i => ({ value: i.id, label: `${i.symbol} · ${i.name}` }))} ariaLabel="Investment" className="w-full" /></Field>
      {needsUnits && (
        <Field
          label="Units"
          error={errors.units}
          hint={trade && workedOutField === 'units' ? 'Calculated automatically' : undefined}
        >
          <Input
            type="number"
            inputMode="decimal"
            min="0"
            step="0.0000000001"
            value={units}
            readOnly={trade && workedOutField === 'units'}
            tabIndex={trade && workedOutField === 'units' ? -1 : undefined}
            onChange={event => handleUnitsChange(event.target.value)}
          />
        </Field>
      )}
      {trade && (
        <Field
          label={`Unit price${currencySuffix}`}
          error={errors.unitPrice}
          hint={workedOutField === 'price' ? 'Calculated automatically' : undefined}
        >
          <SmartAmountInput
            min="0"
            decimals={INVESTMENT_DECIMALS}
            value={unitPrice}
            readOnly={workedOutField === 'price'}
            tabIndex={workedOutField === 'price' ? -1 : undefined}
            onChange={event => handleUnitPriceChange(event.target.value)}
          />
        </Field>
      )}
      {type === 'Split' && (
        <SplitRatioFields
          splitFrom={splitFrom}
          splitTo={splitTo}
          error={errors.splitTo}
          onSplitFromChange={value => { setSplitFrom(value); setErrors({}) }}
          onSplitToChange={value => { setSplitTo(value); setErrors({}) }}
        />
      )}
      {type !== 'Split' && <Field
        className={type === 'FeeTax' ? 'sm:col-span-2' : ''}
        required={type === 'Dividend'}
        label={`${type === 'Dividend' ? 'Gross dividend' : type === 'FeeTax' ? 'Charge amount' : 'Gross amount'}${currencySuffix}`}
        error={errors.cashAmount}
        hint={trade && workedOutField === 'gross' ? 'Calculated automatically' : undefined}
      >
        <SmartAmountInput
          min={type === 'Dividend' ? '0.0000000001' : '0'}
          value={cashAmount}
          readOnly={trade && workedOutField === 'gross'}
          tabIndex={trade && workedOutField === 'gross' ? -1 : undefined}
          onChange={event => handleCashAmountChange(event.target.value)}
        />
      </Field>}
      {showsFeesAndTaxes(type) && <>
        <Field label={`Fees${currencySuffix}`} error={errors.fees}><SmartAmountInput min="0" value={fees} onChange={event => { setFees(event.target.value); setErrors(prev => ({ ...prev, fees: '', form: '' })) }} onBlur={() => { if (!fees.trim()) setFees('0.00') }} /></Field>
        <Field className={type === 'Dividend' ? 'sm:col-span-2' : ''} label={`Taxes${currencySuffix}`} error={errors.taxes}><SmartAmountInput min="0" value={taxes} onChange={event => { setTaxes(event.target.value); setErrors(prev => ({ ...prev, taxes: '', form: '' })) }} onBlur={() => { if (!taxes.trim()) setTaxes('0.00') }} /></Field>
      </>}
    </FormGrid>
    {type !== 'Split' && selectedInstrument && selectedInstrument.currency !== portfolio?.appCurrency && <p className="text-caption text-muted-foreground">Amounts use {selectedInstrument.currency}. Reports show {portfolio?.appCurrency} at today’s rate. Convert cash in “Manage cash” before trading.</p>}
    <FormActions busy={busy} onCancel={() => { clearScan(); onCancel() }} submitLabel="Save activity" />
  </form>
}
