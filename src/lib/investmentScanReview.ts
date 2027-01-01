import type { InvestmentActivity, InvestmentCashFlow, InvestmentTransactionType } from '../types'
import type { InvestmentActivityScanResult } from './api'
import { INVESTMENT_DECIMALS } from './investmentValidation'
import { amountText } from './math'

/** The figure the form derives from the other two; null when the user supplied all of them. */
export type WorkedOutField = 'units' | 'price' | 'gross' | null

export interface ScannedAmounts {
  units: string
  unitPrice: string
  cashAmount: string
  fees: string
  taxes: string
  workedOut: WorkedOutField
}

export interface ScanNote {
  id: string
  text: string
  /** Set on the one note the user can settle by adding what the image names. */
  offersInvestment?: boolean
}

/** What the image calls the investment, for a search box or a manual entry to start from. */
export interface InvestmentSuggestion {
  symbol: string
  name: string
  currency: string
}

type Trade = Extract<InvestmentTransactionType, 'Buy' | 'Sell'>
const isTrade = (type: InvestmentTransactionType): type is Trade => type === 'Buy' || type === 'Sell'

/** Up to six decimals and never fewer than two: a worked-out price is shown, not saved, this short. */
export const formatWorkedOutPrice = (value: number): string => {
  const [whole, decimals = ''] = value.toFixed(6).replace(/0+$/, '').split('.')
  return `${whole}.${decimals.padEnd(2, '0')}`
}
export const formatWorkedOutUnits = (value: number): string => value.toFixed(6).replace(/\.?0+$/, '')
/** A recorded price or amount exactly as it is, padded to cents. */
export const formatExactPrice = (value: number): string => amountText(value, INVESTMENT_DECIMALS)

/**
 * Amounts for the fields this type shows. A dividend or charge scan can still report a holding size
 * or a price; those inputs do not exist for it, so applying them would save numbers nobody saw.
 */
export function amountsFromScan(result: InvestmentActivityScanResult, type: InvestmentTransactionType): ScannedAmounts {
  const trade = isTrade(type)
  const units = trade ? result.units : null
  const price = trade ? result.unitPrice : null
  const gross = result.cashAmount
  const charges = type !== 'FeeTax' && type !== 'Split'
  const amounts: ScannedAmounts = {
    units: units != null ? String(units) : '',
    unitPrice: price != null ? formatExactPrice(price) : '',
    cashAmount: gross != null ? gross.toFixed(2) : '',
    fees: (charges ? result.fees ?? 0 : 0).toFixed(2),
    taxes: (charges ? result.taxes ?? 0 : 0).toFixed(2),
    workedOut: null,
  }
  if (!trade) return amounts
  if (units != null && gross != null) {
    // A broker often prints the price rounded. The gross is what was really paid, so it settles the
    // price; the server refuses three figures that do not multiply out.
    const agrees = price != null && Math.abs(units * price - gross) <= Math.max(0.01, gross * 1e-6)
    if (!agrees) return { ...amounts, unitPrice: formatWorkedOutPrice(gross / units), workedOut: 'price' }
  } else if (units != null && price != null) {
    return { ...amounts, cashAmount: (units * price).toFixed(2), workedOut: 'gross' }
  } else if (price != null && gross != null) {
    return { ...amounts, units: formatWorkedOutUnits(gross / price), workedOut: 'units' }
  }
  return amounts
}

/**
 * Which saved record the scan belongs to, or none. Falling back to the first in the list filed a
 * scan under whatever happened to sort first, so an unmatched one is left for the user to choose.
 */
export function scannedAccountId(result: InvestmentActivityScanResult, accounts: ReadonlyArray<{ id: string }>): string {
  if (accounts.some(account => account.id === result.accountId)) return result.accountId ?? ''
  return accounts.length === 1 ? accounts[0].id : ''
}
export function scannedInstrumentId(result: InvestmentActivityScanResult, instruments: ReadonlyArray<{ id: string }>): string {
  return instruments.some(instrument => instrument.id === result.instrumentId) ? result.instrumentId ?? '' : ''
}

export function investmentSuggestion(result: InvestmentActivityScanResult): InvestmentSuggestion | null {
  const symbol = (result.symbol ?? '').split(':').pop()?.trim().toUpperCase() ?? ''
  const name = result.instrumentName?.trim() ?? ''
  return symbol || name ? { symbol, name, currency: result.currency ?? '' } : null
}

const quoted = (...parts: Array<string | null | undefined>) => {
  const label = parts.map(part => part?.trim()).filter(Boolean).join(' · ')
  return label ? `“${label}”` : ''
}

/** What still needs the user's eye, given what they have chosen since the scan came back. */
export function scanNotes(result: InvestmentActivityScanResult, form: {
  kind: 'activity' | 'cash'
  accountId: string
  /** The chosen investment; undefined until one is chosen, and always for a cash movement. */
  instrument?: { symbol: string; currency: string }
}): ScanNote[] {
  const notes: ScanNote[] = []
  const checks = result.checks ?? []
  const activity = form.kind === 'activity'
  if (!result.type) {
    notes.push({ id: 'type', text: activity
      ? 'We could not tell what kind of activity this is. Choose the type.'
      : 'We could not tell what kind of cash movement this is. Choose the type.' })
  }
  if (!form.accountId) {
    const label = quoted(result.accountName)
    notes.push({ id: 'account', text: label
      ? `${label} does not match one of your accounts. Choose the one this belongs to.`
      : 'The image does not say which account this is. Choose one.' })
  }
  if (activity && !form.instrument) {
    const label = quoted(result.symbol, result.instrumentName)
    notes.push(label
      ? { id: 'instrument', text: `${label} is not in your investments yet. Add it, or choose the one it belongs to.`, offersInvestment: true }
      : { id: 'instrument', text: 'We could not tell which investment this is. Choose it below.' })
  }
  if (activity && form.instrument && result.currency && result.currency !== form.instrument.currency) {
    notes.push({ id: 'currency', text: `The image is in ${result.currency}, but ${form.instrument.symbol} is recorded in ${form.instrument.currency}. Enter the ${form.instrument.currency} figures.` })
  }
  if (checks.includes('figuresDisagree')) {
    notes.push({ id: 'figures', text: 'The figures on the image do not add up. Check each one against your record.' })
  }
  if (checks.includes('feesWorkedOut')) {
    notes.push({ id: 'fees', text: 'No fee is named, so it was worked out from the total. Check it.' })
  }
  if (checks.includes('taxesWorkedOut')) {
    notes.push({ id: 'taxes', text: 'No tax is named, so it was worked out from the total. Check it.' })
  }
  if (!result.tradeDate) notes.push({ id: 'date', text: 'The date could not be read. Check the one below.' })
  else if (checks.includes('dateUnclear')) notes.push({ id: 'date', text: 'The date could be read another way. Check it.' })
  // The reader's own doubt about the image as a whole. Without it a blurry screenshot looked as
  // settled as a crisp contract note whenever the figures happened to agree.
  if (Number.isFinite(result.confidence) && result.confidence < 0.6) {
    notes.push({ id: 'unclear', text: 'Parts of this image were hard to read. Check every figure against your record.' })
  }
  if ((result.activityCount ?? 1) > 1) {
    notes.push({ id: 'several', text: `The image shows ${result.activityCount} activities and only this one was read. Record the others separately.` })
  }
  return notes
}

const near = (left: number | undefined, right: number | undefined, tolerance: number) =>
  Math.abs((left ?? 0) - (right ?? 0)) <= tolerance

/** Activity already recorded with the same facts: usually the same image, or its contract note, scanned twice. */
export function findRecordedActivity(
  draft: Pick<InvestmentActivity, 'accountId' | 'instrumentId' | 'type' | 'tradeDate'> & Partial<Pick<InvestmentActivity, 'units' | 'cashAmount' | 'fees' | 'taxes'>>,
  recorded: readonly InvestmentActivity[],
): InvestmentActivity | undefined {
  if (draft.cashAmount === undefined || draft.type === 'Split') return undefined
  return recorded.find(activity =>
    !activity.isPendingDelete && activity.accountId === draft.accountId && activity.instrumentId === draft.instrumentId &&
    activity.type === draft.type && activity.tradeDate.slice(0, 10) === draft.tradeDate &&
    near(activity.cashAmount, draft.cashAmount, 0.01) &&
    (!isTrade(draft.type) || near(activity.units, draft.units, 1e-6)))
}

export function findRecordedCashFlow(
  draft: Pick<InvestmentCashFlow, 'accountId' | 'type' | 'currency' | 'amount' | 'date'> & Pick<Partial<InvestmentCashFlow>, 'toCurrency' | 'toAmount'>,
  recorded: readonly InvestmentCashFlow[],
): InvestmentCashFlow | undefined {
  return recorded.find(flow =>
    !flow.isPendingDelete && flow.accountId === draft.accountId && flow.type === draft.type &&
    flow.currency.toUpperCase() === draft.currency.toUpperCase() && flow.date.slice(0, 10) === draft.date &&
    near(Math.abs(flow.amount), draft.amount, 0.01) &&
    (draft.type !== 'Conversion' || (
      (flow.toCurrency?.toUpperCase() ?? '') === (draft.toCurrency?.toUpperCase() ?? '') &&
      near(flow.toAmount, draft.toAmount, 0.01)
    )))
}

export const repeatNote: ScanNote = {
  id: 'repeat',
  text: 'The same activity is already recorded for this date. Save it only if it happened twice.',
}
