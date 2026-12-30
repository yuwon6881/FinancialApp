import type {
  ReceiptSplitCharge,
  ReceiptSplitItem,
  ReceiptSplitScanResult,
} from './api'

const SCALE = 1_000_000n
const MINOR_UNIT = 10_000n

function scaled(value: number | null | undefined): bigint {
  if (value == null || !Number.isFinite(value)) return 0n
  const sign = value < 0 ? -1n : 1n
  const text = Math.abs(value).toFixed(6)
  const [whole, fraction = ''] = text.split('.')
  return sign * (BigInt(whole) * SCALE + BigInt(fraction.padEnd(6, '0').slice(0, 6)))
}

function roundedDivide(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) return 0n
  const sign = numerator < 0n !== denominator < 0n ? -1n : 1n
  const n = numerator < 0n ? -numerator : numerator
  const d = denominator < 0n ? -denominator : denominator
  return sign * ((n + d / 2n) / d)
}

function multiply(left: bigint, right: bigint): bigint {
  return roundedDivide(left * right, SCALE)
}

function lineTotal(item: ReceiptSplitItem): bigint | null {
  if (item.lineTotal != null && Number.isFinite(item.lineTotal) && item.lineTotal >= 0)
    return scaled(item.lineTotal)
  if (item.unitPrice != null && Number.isFinite(item.unitPrice) && item.unitPrice >= 0 && item.quantity > 0)
    return multiply(scaled(item.unitPrice), scaled(item.quantity))
  return null
}

function toMoney(value: bigint): number {
  const minor = roundedDivide(value, MINOR_UNIT)
  return Number(minor) / 100
}

function selectedBaseForCharge(
  eligible: ReadonlySet<number> | null,
  itemShares: bigint[],
  /** Lines with no readable amount that the user did not take, per index. */
  unpricedOtherLines: boolean[],
): { selected: bigint; missingFromBase: boolean } {
  // Note: an empty eligibleItemIndexes array is the scan's encoding for "applies to all items".
  // Sentinel collision with an item-exclusive charge whose target items were deleted is prevented
  // by dropping the charge in removeItem.
  let selected = 0n
  let missingFromBase = false
  itemShares.forEach((share, index) => {
    if (eligible && !eligible.has(index)) return
    selected += share
    if (unpricedOtherLines[index]) missingFromBase = true
  })
  return { selected, missingFromBase }
}

interface ReceiptShareChargeLine {
  label: string
  operation: ReceiptSplitCharge['operation']
  amount: number
  ratePercent: number | null
}

export interface ReceiptShareCalculation {
  itemSubtotal: number
  chargeLines: ReceiptShareChargeLine[]
  total: number
  selectedItemCount: number
  invalidSelectedItemIndexes: number[]
  /**
   * A printed charge is being spread over a line nobody took that has no readable price, so
   * your share of that charge is higher than the receipt supports.
   */
  chargeBaseIncomplete: boolean
  receiptComputedTotal: number
  reconciliationDifference: number | null
  hasMismatch: boolean
  /**
   * Each line's part of `total`, charges included, rounded so the lines add up to it exactly. Rounding
   * every line on its own let three rows read RM 24.47 under a share of RM 24.48.
   */
  itemTotals: number[]
  /** Each line's part of `itemSubtotal`, before charges, rounded the same way. */
  itemSubtotals: number[]
}

export function calculateReceiptShare(
  receipt: ReceiptSplitScanResult,
  selectedQuantities: number[],
): ReceiptShareCalculation {
  const fullLines = receipt.items.map(lineTotal)
  const invalidSelectedItemIndexes: number[] = []
  const itemShares = receipt.items.map((item, index) => {
    const selected = selectedQuantities[index] ?? 0
    if (!(selected > 0)) return 0n
    const total = fullLines[index]
    if (total == null || !(item.quantity > 0)) {
      invalidSelectedItemIndexes.push(index)
      return 0n
    }
    const bounded = Math.min(selected, item.quantity)
    return roundedDivide(total * scaled(bounded), scaled(item.quantity))
  })

  // A printed charge is prorated by your share of the lines it covers. An unreadable price on a
  // line you did not take still shrinks that denominator, silently growing your cut of the
  // charge — and unlike a selected line with no price, nothing else on the sheet mentions it.
  const unpricedOtherLines = fullLines.map((value, index) =>
    value == null && !((selectedQuantities[index] ?? 0) > 0))

  const fullRunningBases: bigint[] = []
  const calculateCharges = (shares: bigint[], useFullReceipt: boolean) => {
    let runningImpact = 0n
    const itemImpacts = shares.map(() => 0n)
    let prorationBaseIncomplete = false
    const lines: Array<{ charge: ReceiptSplitCharge; allocation: bigint }> = []
    const ordered = [...receipt.charges].sort((a, b) => a.sequence - b.sequence)
    for (const [index, charge] of ordered.entries()) {
      const eligible = charge.eligibleItemIndexes.length ? new Set(charge.eligibleItemIndexes) : null
      const weights = charge.basis === 'runningTotal'
        ? shares.map((share, itemIndex) => share + itemImpacts[itemIndex])
        : shares
      const { selected: selectedBase, missingFromBase } = selectedBaseForCharge(eligible, weights, unpricedOtherLines)
      if (useFullReceipt) fullRunningBases[index] = selectedBase
      const fullBase = fullRunningBases[index]
      let allocation = 0n
      const hasPrintedAmount = charge.amount != null && Number.isFinite(charge.amount)
      const hasRatePercent = charge.ratePercent != null && Number.isFinite(charge.ratePercent)

      if (hasPrintedAmount && (useFullReceipt || !missingFromBase || !hasRatePercent)) {
        const printed = scaled(Math.abs(charge.amount!))
        allocation = useFullReceipt
          ? printed
          : fullBase <= 0n || selectedBase <= 0n ? 0n : roundedDivide(printed * selectedBase, fullBase)
        if (!useFullReceipt && missingFromBase && selectedBase > 0n) prorationBaseIncomplete = true
      } else if (hasRatePercent) {
        const clampedBase = selectedBase < 0n ? 0n : selectedBase
        allocation = roundedDivide(clampedBase * scaled(Math.abs(charge.ratePercent!)), SCALE * 100n)
      }
      const impact = charge.operation === 'add' ? allocation
        : charge.operation === 'subtract' ? -allocation : 0n
      runningImpact += impact
      if (impact && selectedBase > 0n) {
        // Cumulative rounding keeps the attributed shares equal to the exact charge.
        let cumulativeWeight = 0n
        let attributed = 0n
        weights.forEach((weight, itemIndex) => {
          if (eligible && !eligible.has(itemIndex)) return
          cumulativeWeight += weight
          const nextAttributed = roundedDivide(impact * cumulativeWeight, selectedBase)
          itemImpacts[itemIndex] += nextAttributed - attributed
          attributed = nextAttributed
        })
      }
      lines.push({ charge, allocation })
    }
    return { impact: runningImpact, lines, prorationBaseIncomplete, itemImpacts }
  }

  const selectedSubtotal = itemShares.reduce((sum, value) => sum + value, 0n)
  const fullShares = fullLines.map(value => value ?? 0n)
  // The reconciliation is built from the lines, never from the receipt's printed subtotal. Your
  // share is derived entirely from these lines, so a check that quietly swapped in a printed
  // number could report the receipt as adding up while the share behind it was short a line the
  // scan could not read -- and the figure it quoted was one nothing on the sheet could reproduce.
  // Reading it from the lines also makes taking the whole receipt come to exactly this total.
  const fullSubtotal = fullShares.reduce((sum, value) => sum + value, 0n)
  const fullCharges = calculateCharges(fullShares, true)
  const selectedCharges = calculateCharges(itemShares, false)
  const receiptComputed = fullSubtotal + fullCharges.impact
  const difference = receipt.total == null ? null : toMoney(receiptComputed - scaled(receipt.total))

  // Cumulative rounding: each line gets the rounded running total less what earlier lines took.
  const apportion = (parts: bigint[]) => {
    let running = 0n
    let taken = 0n
    return parts.map(part => {
      running += part
      const rounded = roundedDivide(running, MINOR_UNIT)
      const line = rounded - taken
      taken = rounded
      return Number(line) / 100
    })
  }

  return {
    itemSubtotal: toMoney(selectedSubtotal),
    itemTotals: apportion(itemShares.map((share, index) => share + selectedCharges.itemImpacts[index])),
    itemSubtotals: apportion(itemShares),
    chargeLines: selectedCharges.lines.map(({ charge, allocation }) => ({
      label: charge.label,
      operation: charge.operation,
      amount: toMoney(allocation),
      ratePercent: charge.ratePercent,
    })),
    total: toMoney(selectedSubtotal + selectedCharges.impact),
    selectedItemCount: selectedQuantities.filter(value => value > 0).length,
    invalidSelectedItemIndexes,
    chargeBaseIncomplete: selectedCharges.prorationBaseIncomplete,
    receiptComputedTotal: toMoney(receiptComputed),
    reconciliationDifference: difference,
    hasMismatch: difference != null && Math.abs(difference) > 0.01,
  }
}
