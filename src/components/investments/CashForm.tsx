import React, { useState } from 'react'
import type {
  InvestmentCashFlow,
  InvestmentPortfolio,
} from '../../types'
import type { InvestmentActivityScanResult } from '../../lib/api'
import {
  INVESTMENT_DECIMALS,
  MAX_INVESTMENT_AMOUNT,
  type PendingInvestmentCashFlow,
  validateCashFlowBalances,
} from '../../lib/investmentValidation'
import { Button } from '../ui/Button'
import { CurrencySelect } from '../ui/CurrencySelect'
import { CustomSelect } from '../ui/CustomSelect'
import { DatePicker } from '../ui/DatePicker'
import { SmartAmountInput } from '../ui/SmartAmountInput'
import { focusFirstInvalidField } from '../ui/formValidation'
import { ReceiptScanPicker } from '../ledger/transaction-form/ReceiptScanPicker'
import { ReceiptScanStatus } from '../ledger/transaction-form/ReceiptScanStatus'
import { isCashMovementScan } from '../../lib/investmentScanKind'
import { financialDate } from '../../lib/financialDate'
import { typedAmount } from '../../lib/math'
import { formatDateForApi } from '../../lib/cycle'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { findRecordedCashFlow, formatExactPrice, repeatNote, scanNotes, scannedAccountId } from '../../lib/investmentScanReview'
import { Field, FormActions, FormGrid } from './InvestmentFormParts'
import { ScanReviewCard } from './ScanReviewCard'
import { useInvestmentScan, type InvestmentScanProps } from './view/useInvestmentScan'
import { useRecordedCashFlows } from './view/useRecordedMatches'

// Read with its sums worked out: on a phone the field keeps its focus when Save is tapped.
const numberOrUndefined = (value: string) => value.trim() === '' ? undefined : typedAmount(value, INVESTMENT_DECIMALS)
type CashMovementType = InvestmentCashFlow['type']
// An unreadable type opens the form on its default and is asked about; only trades belong elsewhere.
const acceptsCashScan = (value: InvestmentActivityScanResult['type']) => !value || isCashMovementScan(value)
const scannedType = (result: InvestmentActivityScanResult | null | undefined) =>
  isCashMovementScan(result?.type ?? null) ? result?.type as CashMovementType : undefined
const moneyField = (value: number | null | undefined) => value != null ? formatExactPrice(value) : ''

export const CashForm = ({ portfolio, initial, pendingCashFlows, busy, onCancel, onSave, onNeedAccount, ...scanProps }: InvestmentScanProps & {
  portfolio: InvestmentPortfolio | null
  initial?: InvestmentCashFlow | null
  pendingCashFlows?: PendingInvestmentCashFlow[]
  busy: boolean
  onCancel: () => void
  onSave: (value: { accountId: string; currency: string; type: CashMovementType; amount: number; date: string; toCurrency?: string; toAmount?: number }) => Promise<boolean>
  onNeedAccount: () => void
}) => {
  const accounts = portfolio?.accounts.filter(value => !value.isArchived) ?? []
  const openingScan = !initial && scanProps.scanDraft && acceptsCashScan(scanProps.scanDraft.result.type) ? scanProps.scanDraft.result : null
  const openingType = initial?.type ?? scannedType(openingScan) ?? 'Deposit'
  const openingAccountId = initial?.accountId ?? (openingScan ? scannedAccountId(openingScan, accounts) : accounts[0]?.id ?? '')
  const today = formatDateForApi(useFinancialToday())
  const [accountId, setAccountId] = useState(openingAccountId)
  const [type, setType] = useState<CashMovementType>(openingType)
  const [currency, setCurrency] = useState(initial?.currency ?? openingScan?.currency
    ?? accounts.find(account => account.id === openingAccountId)?.baseCurrency ?? accounts[0]?.baseCurrency ?? portfolio?.appCurrency ?? '')
  const [amount, setAmount] = useState(initial?.amount ? moneyField(Math.abs(initial.amount)) : moneyField(openingScan?.cashAmount))
  // The destination leg belongs to a conversion alone; for anything else it mirrors the source.
  const openingConversion = openingType === 'Conversion' ? openingScan : null
  const [toCurrency, setToCurrency] = useState(initial?.toCurrency
    ?? (openingConversion ? openingConversion.toCurrency ?? '' : currency))
  const [toAmount, setToAmount] = useState(initial?.toAmount ? moneyField(initial.toAmount) : moneyField(openingConversion?.toAmount))
  const [date, setDate] = useState(initial?.date ?? openingScan?.tradeDate ?? financialDate())
  const [errors, setErrors] = useState<Record<string, string>>({})
  // An account the user chose before scanning is theirs; only the form's own default gives way.
  const [accountPicked, setAccountPicked] = useState(false)
  const changeType = (next: CashMovementType) => {
    setType(next)
    // The destination leg only exists for a conversion. Carrying a value across the switch would
    // submit a rate nobody entered against this movement.
    if (next !== 'Conversion') {
      setToCurrency(currency)
      setToAmount('')
      setErrors(previous => ({ ...previous, toCurrency: '', toAmount: '' }))
    }
  }
  // An archived account has no option to show, so it counts as unchosen.
  const accountChosen = accounts.some(value => value.id === accountId)
  const applyScan = (scanned: InvestmentActivityScanResult) => {
    const nextType = scannedType(scanned) ?? type
    const nextAccount = scannedAccountId(scanned, accounts)
    const nextCurrency = scanned.currency ?? currency
    setType(nextType)
    if (nextAccount || !accountPicked) setAccountId(nextAccount)
    setCurrency(nextCurrency)
    setAmount(moneyField(scanned.cashAmount))
    // A deposit or withdrawal has no destination leg. Filling one from what the model happened
    // to read would hand the user a pre-filled rate the moment they switch to Conversion.
    setToCurrency(nextType === 'Conversion' ? scanned.toCurrency ?? '' : nextCurrency)
    setToAmount(nextType === 'Conversion' ? moneyField(scanned.toAmount) : '')
    if (scanned.tradeDate) setDate(scanned.tradeDate)
    setErrors({})
  }
  const {
    result: scanResult, dismissResult, isScanning, scanError, setScanError, showScanPicker, setShowScanPicker,
    scanFileInputRef, scanGalleryInputRef, handleScan, clearScan,
  } = useInvestmentScan({
    ...scanProps,
    accepts: acceptsCashScan,
    mismatchMessage: 'This looks like a trade, not a cash movement — record it under Activity',
    failureMessage: 'Could not scan this cash movement. Please try a clearer image.',
    onResult: applyScan,
  })
  const recorded = useRecordedCashFlows(scanResult ? { accountId, type, date } : null)
  const repeated = scanResult && findRecordedCashFlow({
    accountId, type, currency, date, amount: numberOrUndefined(amount) ?? 0,
    toCurrency: type === 'Conversion' ? toCurrency : undefined,
    toAmount: numberOrUndefined(toAmount),
  }, [...(pendingCashFlows ?? []), ...recorded])
  const notes = scanResult
    ? [...(repeated ? [repeatNote] : []), ...scanNotes(scanResult, { kind: 'cash', accountId })]
    : []
  if (!accounts.length) return <div><p className="text-body text-muted-foreground">Add an investment account before recording cash.</p><div className="mt-4 flex justify-end"><Button onClick={onNeedAccount}>Add account</Button></div></div>
  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!accountChosen) {
      setErrors({ accountId: 'Choose the account.' })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    if (!currency) {
      setErrors({ currency: 'Choose a currency.' })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    if (type === 'Conversion') {
      if (!toCurrency) {
        setErrors({ toCurrency: 'Choose the currency to receive.' })
        focusFirstInvalidField(event.currentTarget)
        return
      }
      // The server rejects a same-currency conversion outright, and a scan that read only one
      // side of the pair leaves the two equal by default.
      if (toCurrency === currency) {
        setErrors({ toCurrency: 'Choose a different currency to receive.' })
        focusFirstInvalidField(event.currentTarget)
        return
      }
      if (!(numberOrUndefined(amount)! > 0)) {
        setErrors({ amount: 'Enter a positive from amount.' })
        focusFirstInvalidField(event.currentTarget)
        return
      }
      if (!(numberOrUndefined(toAmount)! > 0)) {
        setErrors({ toAmount: 'Enter a positive to amount.' })
        focusFirstInvalidField(event.currentTarget)
        return
      }
    } else {
      if (!(numberOrUndefined(amount)! > 0)) {
        setErrors({ amount: 'Enter a positive amount.' })
        focusFirstInvalidField(event.currentTarget)
        return
      }
    }
    if ((numberOrUndefined(amount) ?? 0) > MAX_INVESTMENT_AMOUNT) {
      setErrors({ amount: 'Amount exceeds the maximum allowed.' })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    if (type === 'Conversion' && (numberOrUndefined(toAmount) ?? 0) > MAX_INVESTMENT_AMOUNT) {
      setErrors({ toAmount: 'Converted amount exceeds the maximum allowed.' })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    const issue = validateCashFlowBalances(portfolio, {
      accountId,
      type,
      currency: currency.toUpperCase(),
      amount: numberOrUndefined(amount),
      toCurrency: type === 'Conversion' ? toCurrency.toUpperCase() : undefined,
      toAmount: type === 'Conversion' ? numberOrUndefined(toAmount) : undefined,
    }, initial, pendingCashFlows)
    if (issue) {
      setErrors({ [issue.field]: issue.message })
      focusFirstInvalidField(event.currentTarget)
      return
    }
    setErrors({})
    void onSave({
      accountId,
      currency: currency.toUpperCase(),
      type,
      amount: numberOrUndefined(amount) ?? 0,
      date,
      toCurrency: type === 'Conversion' ? toCurrency.toUpperCase() : undefined,
      toAmount: type === 'Conversion' ? numberOrUndefined(toAmount) ?? 0 : undefined,
    }).then(saved => {
      if (saved) clearScan()
    })
  }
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
        label="Scan cash movement"
        scanningLabel="Scanning cash movement..."
      />
      <ReceiptScanStatus
        showScanBanner={false}
        setShowScanBanner={() => undefined}
        scanError={scanError}
        setScanError={setScanError}
      />
      {scanResult && <ScanReviewCard title="Cash movement scanned" notes={notes} onDismiss={dismissResult} />}
    </>}
    <FormGrid>
      <Field label="Account" error={errors.accountId}><CustomSelect value={accountChosen ? accountId : ''} placeholder="Choose an account" onChange={v => { const id = v as string; setAccountId(id); setAccountPicked(true); setErrors(previous => ({ ...previous, accountId: '' })); const next = accounts.find(value => value.id === id); if (!next) return; if (!scanResult?.currency) setCurrency(next.baseCurrency); if (!initial && type !== 'Conversion' && !scanResult?.toCurrency) setToCurrency(next.baseCurrency) }} options={accounts.map(a => ({ value: a.id, label: a.name }))} ariaLabel="Account" className="w-full" /></Field>
      <Field label="Cash movement type"><CustomSelect value={type} onChange={v => changeType(v as CashMovementType)} options={[{ value: 'Deposit', label: 'Deposit (cash in)' }, { value: 'Withdrawal', label: 'Withdrawal (cash out)' }, { value: 'Conversion', label: 'Convert currency' }]} ariaLabel="Cash movement type" className="w-full" /></Field>
      {type === 'Conversion' ? (
        <>
          <Field label="From amount" required error={errors.amount}><SmartAmountInput min="0.0000000001" value={amount} onChange={event => { setAmount(event.target.value); setErrors(prev => ({ ...prev, amount: '' })) }} /></Field>
          <Field label="From currency" required error={errors.currency}><CurrencySelect value={currency} onChange={value => { setCurrency(value); setErrors(previous => ({ ...previous, currency: '' })) }} className="w-full" ariaLabel="From currency" /></Field>
          <Field label="To amount" required error={errors.toAmount}><SmartAmountInput min="0.0000000001" value={toAmount} onChange={event => { setToAmount(event.target.value); setErrors(prev => ({ ...prev, toAmount: '' })) }} /></Field>
          <Field label="To currency" required error={errors.toCurrency}><CurrencySelect value={toCurrency} onChange={value => { setToCurrency(value); setErrors(prev => ({ ...prev, toCurrency: '' })) }} className="w-full" ariaLabel="To currency" /></Field>
        </>
      ) : (
        <>
          <Field label={currency ? `Amount (${currency})` : 'Amount'} required error={errors.amount}><SmartAmountInput min="0.0000000001" value={amount} onChange={event => { setAmount(event.target.value); setErrors(prev => ({ ...prev, amount: '' })) }} /></Field>
          <Field label="Currency" required error={errors.currency}><CurrencySelect value={currency} onChange={value => { setCurrency(value); setErrors(previous => ({ ...previous, currency: '' })) }} className="w-full" ariaLabel="Cash currency" /></Field>
        </>
      )}
      <Field label="Date" className="sm:col-span-2"><DatePicker value={date} onChange={setDate} max={today} className="w-full" /></Field>
    </FormGrid>
    <FormActions busy={busy} onCancel={() => { clearScan(); onCancel() }} submitLabel={initial ? 'Save changes' : type === 'Conversion' ? 'Record conversion' : type === 'Withdrawal' ? 'Record withdrawal' : 'Record deposit'} />
  </form>
}
