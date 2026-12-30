import type { ReceiptScanResult } from './api'

/** Below this the reader itself was unsure, so the form says so instead of only "scanned". */
const LOW_CONFIDENCE = 0.6

export interface ReceiptScanReview {
  /** The figure for the amount field, or null to leave it for the person to fill. */
  amount: number | null
  /** What the person should check before saving, in the order they meet it on the form. */
  notes: string[]
}

function printedTotal(amount: number, currency: string): string {
  return `${currency} ${amount.toLocaleString('en-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/**
 * What a finished receipt scan puts in the form, and what it should ask the person to check.
 *
 * The ledger records one currency. A receipt printed in another used to fill the amount with its
 * foreign figure as though it were ringgit, and nothing on screen said so; it now leaves the amount
 * empty and names the printed total. A scan that could not read the total, the date, or much of the
 * receipt says that too, instead of the same green "scanned" every time.
 */
export function reviewReceiptScan(result: ReceiptScanResult, ledgerCurrency: string): ReceiptScanReview {
  const notes: string[] = []
  const printed = result.currency?.trim().toUpperCase() || null
  const ledger = ledgerCurrency.trim().toUpperCase()
  const foreign = printed !== null && printed !== ledger
  const read = result.amount != null && Number.isFinite(result.amount) ? Math.abs(result.amount) : null

  if (foreign && read != null) {
    notes.push(`The total is ${printedTotal(read, printed)}. Enter what you paid in ${ledger}.`)
  } else if (foreign) {
    notes.push(`This receipt is in ${printed}. Enter what you paid in ${ledger}.`)
  } else if (read == null) {
    notes.push("The total couldn't be read. Enter the amount yourself.")
  }
  if (!result.date) notes.push('No date could be read. Check the date before saving.')
  if (Number.isFinite(result.confidence) && result.confidence < LOW_CONFIDENCE) {
    notes.push('Parts of this receipt were hard to read. Check every field before saving.')
  }

  return { amount: foreign ? null : read, notes }
}
