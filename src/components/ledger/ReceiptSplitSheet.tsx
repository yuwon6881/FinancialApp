import { Input } from '../ui/Input'
import { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronDown, Minus, Plus } from 'lucide-react'
import type { ReceiptSplitItem, ReceiptSplitScanResult } from '../../lib/api'
import type { ReceiptSplitDraft } from '../../lib/useReceiptSplitPolling'
import { calculateReceiptShare } from '../../lib/receiptSplitCalculator'
import {
  MAX_SHARING_PEOPLE,
  MIN_SHARING_PEOPLE,
  NOT_MINE,
  clampPeople,
  convertedShare,
  evenShare,
  othersOwe,
  parseRate,
  selectedQuantity,
  takeLine,
  type LineChoice,
} from '../../lib/receiptSplitPlan'
import { formatCurrencyVal } from '../../lib/utils'
import { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'
import { BottomSheet } from '../ui/BottomSheet'
import { DatePicker } from '../ui/DatePicker'
import { Button } from '../ui/Button'
import { FormField } from '../ui/FormField'
import { ModalActions } from '../ui/ModalActions'
import { Tabs } from '../ui/Tabs'
import { ReceiptSplitItemRow } from './ReceiptSplitItemRow'
import type { TransactionPrefillDraft } from './TransactionFormSheet'

interface Props {
  isOpen: boolean
  currency: string
  /** The scan is started from the transaction form's picker; this sheet is purely the editor. */
  draft: ReceiptSplitDraft | null
  onClear: (scanId: string) => void | Promise<void>
  onClose: () => void
  onUseResult: (draft: TransactionPrefillDraft) => void
}

type SplitMode = 'items' | 'even'

const MODE_OPTIONS = [
  { value: 'items', label: 'Pick my items' },
  { value: 'even', label: 'Split evenly' },
] as const

/** The closed Receipt details row read "2026-12-28" while the date field under it read "Dec 28, 2026". */
function readableDate(value: string | null | undefined): string | null {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? formatOccurrenceDate(value) : value ?? null
}

/** The receipt's own currency when it differs from the ledger's; the share then needs a rate. */
function foreignCurrency(receipt: ReceiptSplitScanResult | null, accountCurrency: string): string | null {
  const printed = receipt?.currency?.trim().toUpperCase()
  if (!printed) return null
  return printed === accountCurrency.trim().toUpperCase() ? null : printed
}

function receiptQuantity(item: ReceiptSplitItem): number {
  return Math.max(1, Math.floor(item.quantity))
}

function editableUnitPrice(item: ReceiptSplitItem): number | null {
  if (item.unitPrice != null && Number.isFinite(item.unitPrice)) return item.unitPrice
  const quantity = receiptQuantity(item)
  if (item.lineTotal != null && Number.isFinite(item.lineTotal)) return item.lineTotal / quantity
  return null
}

function parsedPrice(value: string): number | null {
  if (!value.trim()) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? Math.max(0, parsed) : null
}

/**
 * Splitting one shared receipt, from the scan to what you owe.
 *
 * Two ways in, because shared bills are settled two ways: pick what you had (each line is not
 * mine, mine, or shared between a number of people), or split the whole bill evenly. Both start
 * from nothing chosen, so the figure at the top is always your part and never the whole bill.
 *
 * The answer stays pinned at the top. A receipt printed in another currency asks for the rate and
 * records the converted figure; nothing here guesses one. Below the lines, the tax, service and
 * discount lines show what each added, and if you paid the bill, what everyone else owes you.
 */
export function ReceiptSplitSheet({
  isOpen,
  currency,
  draft,
  onClear,
  onClose,
  onUseResult,
}: Props) {
  const [receipt, setReceipt] = useState<ReceiptSplitScanResult | null>(null)
  const [itemKeys, setItemKeys] = useState<string[]>([])
  const [choices, setChoices] = useState<LineChoice[]>([])
  const [mode, setMode] = useState<SplitMode>('items')
  const [people, setPeople] = useState(MIN_SHARING_PEOPLE)
  const [rateEntry, setRateEntry] = useState('')
  const [activeJobId, setActiveJobId] = useState<string | null>(null)
  const appliedJobRef = useRef<string | null>(null)

  useEffect(() => {
    if (!draft || appliedJobRef.current === draft.jobId) return
    appliedJobRef.current = draft.jobId
    setActiveJobId(draft.jobId)
    setReceipt({
      ...draft.result,
      items: draft.result.items.map(item => ({ ...item, quantity: receiptQuantity(item) })),
    })
    setItemKeys(draft.result.items.map((_, index) => `${draft.jobId}:${index}`))
    setChoices(draft.result.items.map(() => NOT_MINE))
    setMode('items')
    setPeople(MIN_SHARING_PEOPLE)
    setRateEntry('')
  }, [draft])

  const selectedQuantities = useMemo(
    () => receipt ? receipt.items.map((item, index) => selectedQuantity(choices[index] ?? NOT_MINE, receiptQuantity(item))) : [],
    [receipt, choices],
  )

  const calculation = useMemo(
    () => receipt ? calculateReceiptShare(receipt, selectedQuantities) : null,
    [receipt, selectedQuantities],
  )

  const itemCalculations = useMemo(() => {
    if (!receipt) return []
    return receipt.items.map((item, itemIndex) => {
      const chosen = selectedQuantities[itemIndex] ?? 0
      // An unchosen line is costed as one of it, so the row can still tell what taking it would add.
      const quantity = chosen > 0 ? chosen : selectedQuantity(takeLine(), receiptQuantity(item))
      const quantities = receipt.items.map((__, index) => index === itemIndex ? quantity : 0)
      const alone = calculateReceiptShare(receipt, quantities)
      // A chosen line shows its part of the whole share, so the rows add up to the figure at the top.
      return chosen > 0 && calculation && !alone.invalidSelectedItemIndexes.length
        ? { ...alone, total: calculation.itemTotals[itemIndex], itemSubtotal: calculation.itemSubtotals[itemIndex] }
        : alone
    })
  }, [receipt, selectedQuantities, calculation])

  const printedCurrency = foreignCurrency(receipt, currency)
  const receiptCurrency = printedCurrency ?? currency
  const rate = printedCurrency ? parseRate(rateEntry) : 1

  // The whole bill: what was printed, or what the lines add up to when no total could be read.
  const billTotal = receipt?.total ?? calculation?.receiptComputedTotal ?? null
  const even = billTotal != null ? evenShare(billTotal, people) : null

  const itemsReady = Boolean(
    calculation
    && calculation.selectedItemCount > 0
    && calculation.invalidSelectedItemIndexes.length === 0
    && calculation.total >= 0,
  )
  const shareReady = mode === 'even' ? Boolean(even && billTotal != null && billTotal > 0) : itemsReady
  const share = mode === 'even' ? even?.each ?? 0 : calculation?.total ?? 0
  const ledgerShare = printedCurrency ? convertedShare(share, rate) : share
  const canUse = Boolean(receipt && shareReady && ledgerShare != null && ledgerShare >= 0)

  /**
   * Dismissing is not discarding. This sheet closes on a downward flick from anywhere on it, on
   * the browser/Android back button, and on any tab navigation — deleting the scan on those would
   * throw away a whole itemised receipt, and the photo and AI call behind it, on a mis-swipe. A
   * dismissed scan stays on the Ledger's "Scan ready for review" banner; only the explicit
   * Discard below, and consuming the result, clear it.
   */
  const discardAndClose = () => {
    if (activeJobId) void onClear(activeJobId)
    onClose()
  }

  const useResult = () => {
    if (!receipt || !canUse || ledgerShare == null) return
    onUseResult({
      description: receipt.description || 'Shared receipt',
      amount: ledgerShare,
      date: receipt.date,
      category: receipt.category,
      ledgerCategory: receipt.ledgerCategory,
      txType: 'outflow',
    })
    discardAndClose()
  }

  const updatePrice = (index: number, value: string) => {
    setReceipt(current => {
      if (!current) return current
      const price = parsedPrice(value)
      return {
        ...current,
        items: current.items.map((item, itemIndex) => itemIndex === index ? {
          ...item,
          unitPrice: price,
          lineTotal: price == null ? null : price * receiptQuantity(item),
        } : item),
      }
    })
  }

  const removeItem = (index: number) => {
    setReceipt(current => {
      if (!current) return current
      const nextCharges = current.charges
        .filter(charge => {
          if (charge.eligibleItemIndexes.length > 0) {
            const remaining = charge.eligibleItemIndexes.filter(itemIndex => itemIndex !== index)
            if (remaining.length === 0) return false
          }
          return true
        })
        .map(charge => ({
          ...charge,
          eligibleItemIndexes: charge.eligibleItemIndexes
            .filter(itemIndex => itemIndex !== index)
            .map(itemIndex => itemIndex > index ? itemIndex - 1 : itemIndex),
        }))

      return {
        ...current,
        items: current.items.filter((_, itemIndex) => itemIndex !== index),
        charges: nextCharges,
      }
    })
    setItemKeys(current => current.filter((_, itemIndex) => itemIndex !== index))
    setChoices(current => current.filter((_, itemIndex) => itemIndex !== index))
  }

  const changeChoice = (index: number, choice: LineChoice) => {
    setChoices(current => current.map((value, itemIndex) => itemIndex === index ? choice : value))
  }

  const selectEvery = (all: boolean) => {
    if (!receipt) return
    setChoices(receipt.items.map(item => all ? { kind: 'mine', count: receiptQuantity(item) } : NOT_MINE))
  }

  const selectedLines = choices.filter(choice => choice.kind !== 'none').length
  const hasNotices = Boolean(receipt && calculation && (receipt.truncated || receipt.warnings.length > 0
    || receipt.confidence < 0.7 || calculation.hasMismatch || (mode === 'items' && calculation.chargeBaseIncomplete)))
  const shareOfReceipt = billTotal != null && billTotal > 0 && shareReady
    ? Math.min(100, Math.max(0, (share / billTotal) * 100))
    : null
  const owedToYou = billTotal != null && shareReady ? othersOwe(billTotal, share) : null
  const chargeLines = calculation?.chargeLines.filter(line => line.operation !== 'included') ?? []

  const heroText = shareReady
    ? formatCurrencyVal(share, receiptCurrency)
    : mode === 'items' && calculation && calculation.invalidSelectedItemIndexes.length > 0
      ? 'Price needed'
      : mode === 'items'
        ? 'Pick your items'
        : 'Total needed'

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Split receipt"
      maxWidthClassName="max-w-2xl"
      footer={receipt ? (
        <ModalActions>
          <Button variant="secondary" type="button" onClick={discardAndClose}>
            Discard
          </Button>
          <Button type="button" disabled={!canUse} onClick={useResult}>
            {canUse && ledgerShare != null
              ? `Use ${formatCurrencyVal(ledgerShare, currency)}`
              : printedCurrency && shareReady ? 'Enter the rate first' : 'Use this amount'}
          </Button>
        </ModalActions>
      ) : undefined}
    >
      {receipt && calculation && (
        <div className="space-y-5">
          {/* The answer first, pinned over the sheet's own padding so lines never show through. */}
          <section aria-label="Your share" className="sticky -top-4 z-10 -mx-4 -mt-4 bg-popover px-4 pb-4 pt-4 sm:-top-6 sm:-mx-6 sm:-mt-6 sm:px-6 sm:pt-6">
            <div className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <p className="text-label text-muted-foreground">Your share</p>
                <strong
                  data-testid="receipt-share-total"
                  className={`mt-1 block text-display font-semibold tabular-nums sm:text-hero ${shareReady ? 'text-foreground' : heroText === 'Price needed' ? 'text-amber-700 dark:text-amber-300' : 'text-muted-foreground'}`}
                >
                  {heroText}
                </strong>
                {printedCurrency && shareReady && (
                  <p data-testid="receipt-share-converted" className="mt-1 text-caption text-muted-foreground tabular-nums">
                    {ledgerShare != null ? `≈ ${formatCurrencyVal(ledgerShare, currency)} at the rate below` : `Enter the rate below to record it in ${currency}`}
                  </p>
                )}
              </div>
              <span className="shrink-0 pb-1.5 text-label text-muted-foreground tabular-nums">
                {mode === 'even'
                  ? `${people} people`
                  : `${selectedLines} of ${receipt.items.length} item${receipt.items.length === 1 ? '' : 's'}`}
              </span>
            </div>
            {billTotal != null && (
              <>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
                  <div className="h-full rounded-full bg-primary transition-[width] duration-300 ease-fluid" style={{ width: `${shareOfReceipt ?? 0}%` }} />
                </div>
                <p data-testid="receipt-share-context" className="mt-2 text-caption text-muted-foreground tabular-nums">
                  of {formatCurrencyVal(billTotal, receiptCurrency)} {receipt.total != null ? 'on the receipt' : 'from the lines read'}
                  {shareOfReceipt != null && <> · {Math.round(shareOfReceipt)}%</>}
                </p>
              </>
            )}
          </section>

          <Tabs
            variant="segmented"
            label="How to split this receipt"
            idPrefix="receipt-split-mode"
            value={mode}
            onValueChange={value => setMode(value)}
            options={MODE_OPTIONS}
            className="w-full [&>*]:flex-1"
          />

          {printedCurrency && (
            <div className="rounded-control bg-amber-500/10 px-3.5 py-3 text-caption text-amber-700 dark:text-amber-300">
              <p>
                This receipt is printed in {printedCurrency}. Enter the rate you paid at, and your share
                is recorded in {currency}.
              </p>
              <div className="mt-2 flex items-center gap-2 text-foreground">
                <label htmlFor="receipt-split-rate" className="shrink-0 text-caption">1 {printedCurrency} =</label>
                <Input
                  id="receipt-split-rate"
                  aria-label={`${currency} for 1 ${printedCurrency}`}
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={rateEntry}
                  onChange={event => {
                    const value = event.target.value
                    if (/^\d{0,9}(?:\.\d{0,8})?$/.test(value)) setRateEntry(value)
                  }}
                  controlSize="sm"
                  className="w-28 text-right font-semibold"
                />
                <span className="text-caption">{currency}</span>
              </div>
            </div>
          )}

          {hasNotices && (
            <div className="rounded-control bg-amber-500/10 px-3.5 py-3 text-caption text-amber-700 dark:text-amber-300">
              <p className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="size-4 shrink-0" aria-hidden="true" /> Check what was read
              </p>
              <div className="mt-1 space-y-1 pl-6">
                {receipt.truncated && <p>Some lines on the receipt may be missing.</p>}
                {receipt.warnings.map((warning, index) => <p key={index}>{warning}</p>)}
                {receipt.confidence < 0.7 && !receipt.truncated && receipt.warnings.length === 0 && (
                  <p>Parts of this receipt were hard to read. Check the prices against it.</p>
                )}
                {/* The lines and charges read add up to something the receipt does not print, so
                    at least one of them is wrong, and an itemised share is built from them. */}
                {calculation.hasMismatch && receipt.total != null && (
                  <p>
                    These lines add up to {formatCurrencyVal(calculation.receiptComputedTotal, receiptCurrency)},
                    but the receipt says {formatCurrencyVal(receipt.total, receiptCurrency)}.
                    {mode === 'items' ? ' Fix the prices before trusting your share.' : ' An even split uses the printed total.'}
                  </p>
                )}
                {mode === 'items' && calculation.chargeBaseIncomplete && (
                  <p>
                    A charge is being split across lines with no readable price, which overstates your
                    share of it. Add those prices, including on lines that are not yours.
                  </p>
                )}
              </div>
            </div>
          )}

          {mode === 'even' ? (
            <section aria-label="Split evenly" className="rounded-panel border border-border/70 bg-card px-4 py-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-body font-medium text-foreground">People sharing the bill</p>
                <div className="flex shrink-0 items-center rounded-full bg-surface-2 p-0.5">
                  <Button size="icon" variant="tertiary" type="button"
                    onClick={() => setPeople(current => clampPeople(current - 1))}
                    disabled={people <= MIN_SHARING_PEOPLE}
                    className="rounded-full text-foreground hover:bg-surface-3 disabled:opacity-30 lg:size-8"
                    aria-label="Fewer people"
                  >
                    <Minus className="size-3.5" />
                  </Button>
                  <span aria-label="People" className="min-w-10 text-center text-label tabular-nums text-foreground">{people}</span>
                  <Button size="icon" variant="tertiary" type="button"
                    onClick={() => setPeople(current => clampPeople(current + 1))}
                    disabled={people >= MAX_SHARING_PEOPLE}
                    className="rounded-full text-foreground hover:bg-surface-3 disabled:opacity-30 lg:size-8"
                    aria-label="More people"
                  >
                    <Plus className="size-3.5" />
                  </Button>
                </div>
              </div>
              {even && billTotal != null ? (
                <p className="mt-2 text-caption text-muted-foreground tabular-nums">
                  {formatCurrencyVal(billTotal, receiptCurrency)} ÷ {people} = {formatCurrencyVal(even.each, receiptCurrency)} each, tax and
                  service included.
                  {even.leftover > 0 && <> {formatCurrencyVal(even.leftover, receiptCurrency)} is left over from rounding; whoever paid covers it.</>}
                </p>
              ) : (
                <p className="mt-2 text-caption text-amber-700 dark:text-amber-300">
                  No total could be read off this receipt. Pick your items instead, or discard the scan and
                  enter the amount yourself.
                </p>
              )}
            </section>
          ) : (
            <section aria-labelledby="receipt-items-heading">
              <div className="mb-2 flex items-center justify-between gap-3 px-1">
                <div className="min-w-0">
                  <h3 id="receipt-items-heading" className="text-subsection text-foreground">Items</h3>
                  {receipt.items.length > 0 && (
                    <p className="text-caption text-muted-foreground">Mark what you had. Use Shared for a dish split between people.</p>
                  )}
                </div>
                {receipt.items.length > 0 && (
                  <div className="-mr-2.5 flex shrink-0 items-center">
                    <Button variant="tertiary" size="sm" type="button" onClick={() => selectEvery(true)} className="shrink-0 whitespace-nowrap text-accent-ink">
                      All mine
                    </Button>
                    <Button variant="tertiary" size="sm" type="button" onClick={() => selectEvery(false)} className="shrink-0 whitespace-nowrap text-muted-foreground hover:text-foreground">
                      Clear
                    </Button>
                  </div>
                )}
              </div>

              {/* A receipt with nothing left on it is a dead end otherwise: the total reads zero,
                  Use is disabled, and nothing says why or what to do about it. */}
              {receipt.items.length === 0 ? (
                <p className="rounded-control inset-group px-3 py-4 text-center text-caption text-muted-foreground">
                  No lines were read off this receipt.{billTotal != null ? ' Split it evenly instead,' : ''} or discard the
                  scan and enter the amount yourself.
                </p>
              ) : (
                <div className="divide-y divide-border/60 overflow-hidden rounded-panel border border-border/70 bg-card">
                  {receipt.items.map((item, index) => (
                    <ReceiptSplitItemRow
                      key={itemKeys[index]}
                      item={item}
                      index={index}
                      currency={receiptCurrency}
                      maximum={receiptQuantity(item)}
                      choice={choices[index] ?? NOT_MINE}
                      unitPrice={editableUnitPrice(item)}
                      itemCalculation={itemCalculations[index]}
                      onChangeChoice={changeChoice}
                      onUpdatePrice={updatePrice}
                      onRemove={removeItem}
                    />
                  ))}
                </div>
              )}

              {calculation.invalidSelectedItemIndexes.length > 0 && (
                <p className="mt-3 rounded-control bg-destructive/10 px-3.5 py-2.5 text-caption text-destructive">
                  Add the price for every line you marked that has no readable amount.
                </p>
              )}

              {/* Use is disabled below zero; without this the button was simply dead. */}
              {calculation.total < 0 && calculation.selectedItemCount > 0 && (
                <p className="mt-3 rounded-control bg-destructive/10 px-3.5 py-2.5 text-caption text-destructive">
                  The discounts read off this receipt come to more than the items you picked, so your
                  share works out below zero. Check the discount lines before using this amount.
                </p>
              )}
            </section>
          )}

          {/* Who owes what, once there is a share to settle. */}
          {shareReady && owedToYou != null && owedToYou > 0 && (
            <p data-testid="receipt-split-settle" className="rounded-control inset-group px-3.5 py-3 text-caption text-muted-foreground tabular-nums">
              You pay <span className="font-semibold text-foreground">{formatCurrencyVal(share, receiptCurrency)}</span>.
              {' '}If you paid the whole bill, the others owe you{' '}
              <span className="font-semibold text-foreground">{formatCurrencyVal(owedToYou, receiptCurrency)}</span>
              {mode === 'even' && people > 2 && <> ({formatCurrencyVal(even?.each ?? 0, receiptCurrency)} each)</>}.
            </p>
          )}

          {/* The secondary material, folded: how the answer was reached, and what the receipt was. */}
          <div className="divide-y divide-border/60 overflow-hidden rounded-panel border border-border/70 bg-card">
            {mode === 'items' && (
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-body font-medium text-foreground">
                  How your share was worked out
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true" />
                </summary>
                <dl className="space-y-2 px-4 pb-4 text-caption">
                  <div className="flex justify-between gap-4">
                    <dt className="text-muted-foreground">The items you marked</dt>
                    <dd className="text-foreground tabular-nums">{formatCurrencyVal(calculation.itemSubtotal, receiptCurrency)}</dd>
                  </div>
                  {/* Each printed charge by name, so a 10% service charge reads as one. */}
                  {chargeLines.map((line, index) => (
                    <div key={`${line.label}-${index}`} className="flex justify-between gap-4">
                      <dt className="min-w-0 truncate text-muted-foreground">
                        {line.label}{line.ratePercent != null ? ` ${Number(line.ratePercent.toFixed(2))}%` : ''}
                      </dt>
                      <dd className={line.operation === 'subtract' ? 'text-emerald-600 tabular-nums dark:text-emerald-400' : 'text-foreground tabular-nums'}>
                        {line.operation === 'subtract' ? '−' : '+'}{formatCurrencyVal(line.amount, receiptCurrency)}
                      </dd>
                    </div>
                  ))}
                  <div className="flex justify-between gap-4 border-t border-border/60 pt-2 text-body font-semibold text-foreground">
                    <dt>What you pay</dt>
                    <dd className="tabular-nums">{formatCurrencyVal(calculation.total, receiptCurrency)}</dd>
                  </div>
                </dl>
              </details>
            )}
            <details className="group">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 px-4 text-body font-medium text-foreground">
                <span className="shrink-0">Receipt details</span>
                <span className="flex min-w-0 items-center gap-2 text-caption font-normal text-muted-foreground">
                  <span className="truncate">{[receipt.description, readableDate(receipt.date)].filter(Boolean).join(' · ')}</span>
                  <ChevronDown className="size-4 shrink-0 transition-transform group-open:rotate-180" aria-hidden="true" />
                </span>
              </summary>
              <div className="grid gap-3 px-4 pb-4 sm:grid-cols-[minmax(0,2fr)_minmax(12rem,1fr)]">
                <FormField
                  label="Description"
                  labelClassName={receipt.fieldConfidence.description < 0.65 ? 'text-amber-700 dark:text-amber-300' : undefined}
                >
                  <Input
                    aria-label="Description"
                    value={receipt.description}
                    onChange={event => setReceipt({ ...receipt, description: event.target.value })}
                  />
                </FormField>
                <FormField
                  label="Date"
                  labelClassName={receipt.fieldConfidence.date < 0.65 ? 'text-amber-700 dark:text-amber-300' : undefined}
                >
                  <DatePicker
                    value={receipt.date ?? ''}
                    onChange={value => setReceipt({ ...receipt, date: value || null })}
                    className="w-full"
                    align="right"
                  />
                </FormField>
              </div>
            </details>
          </div>
        </div>
      )}
    </BottomSheet>
  )
}
