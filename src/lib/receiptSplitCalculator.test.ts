import { describe, expect, it } from 'vitest'
import type { ReceiptSplitScanResult } from './api'
import { calculateReceiptShare } from './receiptSplitCalculator'

function receipt(overrides: Partial<ReceiptSplitScanResult> = {}): ReceiptSplitScanResult {
  return {
    description: 'Test Restaurant',
    date: '2026-07-28',
    currency: 'MYR',
    subtotal: 20,
    total: 23.2,
    category: 'Food',
    ledgerCategory: 'Essentials',
    items: [
      { name: 'Food', quantity: 1, unitPrice: 16, lineTotal: 16, confidence: 1 },
      { name: 'Water', quantity: 1, unitPrice: 4, lineTotal: 4, confidence: 1 },
    ],
    charges: [
      { label: 'Tax', kind: 'tax', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 10, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      { label: 'Service', kind: 'service', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 6, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
    ],
    fieldConfidence: { description: 1, date: 1, currency: 1, subtotal: 1, total: 1 },
    truncated: false,
    warnings: [],
    confidence: 1,
    ...overrides,
  }
}

describe('calculateReceiptShare', () => {
  it('calculates additive tax and service percentages deterministically', () => {
    const result = calculateReceiptShare(receipt(), [1, 1])

    expect(result.itemSubtotal).toBe(20)
    expect(result.chargeLines.map(line => line.amount)).toEqual([2, 1.2])
    expect(result.total).toBe(23.2)
    expect(result.hasMismatch).toBe(false)
  })

  it('applies a running-total percentage after prior charges', () => {
    const input = receipt({
      total: 23.32,
      charges: [
        { label: 'Service', kind: 'service', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 6, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
        { label: 'Tax', kind: 'tax', operation: 'add', basis: 'runningTotal', amount: null, ratePercent: 10, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    expect(calculateReceiptShare(input, [1, 1]).total).toBe(23.32)
  })

  it('compounds only the prior charges attributable to eligible lines', () => {
    const input = receipt({
      charges: [
        { ...receipt().charges[0], ratePercent: 10, eligibleItemIndexes: [0] },
        { ...receipt().charges[1], ratePercent: 10, basis: 'runningTotal', eligibleItemIndexes: [1] },
      ],
    })

    expect(calculateReceiptShare(input, [1, 1]).total).toBe(22)
    expect(calculateReceiptShare(input, [1, 0]).total).toBe(17.6)
    expect(calculateReceiptShare(input, [0, 1]).total).toBe(4.4)
  })

  it('prorates printed running-total tax after an item-specific discount', () => {
    const result = calculateReceiptShare(receipt({
      items: [
        { name: 'First', quantity: 1, unitPrice: 100, lineTotal: 100, confidence: 1 },
        { name: 'Second', quantity: 1, unitPrice: 100, lineTotal: 100, confidence: 1 },
      ],
      charges: [
        { label: 'Discount', kind: 'discount', operation: 'subtract', basis: 'subtotal', amount: 50, ratePercent: null, sequence: 0, eligibleItemIndexes: [0], confidence: 1 },
        { label: 'Tax', kind: 'tax', operation: 'add', basis: 'runningTotal', amount: 15, ratePercent: 10, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
      ],
      subtotal: 200,
      total: 165,
    }), [1, 0])
    expect(result.chargeLines.map(line => line.amount)).toEqual([50, 5])
    expect(result.total).toBe(55)
    expect(result.reconciliationDifference).toBe(0)
  })

  it('prefers a printed charge and allocates it proportionally', () => {
    const input = receipt({
      subtotal: 100,
      total: 116,
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 20, lineTotal: 20, confidence: 1 },
        { name: 'Others', quantity: 1, unitPrice: 80, lineTotal: 80, confidence: 1 },
      ],
      charges: [
        { label: 'Combined charge', kind: 'other', operation: 'add', basis: 'subtotal', amount: 16, ratePercent: 99, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1, 0])
    expect(result.chargeLines[0].amount).toBe(3.2)
    expect(result.total).toBe(23.2)
  })

  it('supports fractional grouped quantities and currency rounding', () => {
    const input = receipt({
      subtotal: 12,
      total: 12,
      items: [{ name: 'Shared platter', quantity: 3, unitPrice: 4, lineTotal: 12, confidence: 1 }],
      charges: [],
    })

    expect(calculateReceiptShare(input, [0.5]).total).toBe(2)
    expect(calculateReceiptShare(input, [1 / 3]).total).toBe(1.33)
  })

  it('does not add included tax and subtracts discounts', () => {
    const input = receipt({
      subtotal: 20,
      total: 18,
      charges: [
        { label: 'Included tax', kind: 'tax', operation: 'included', basis: 'subtotal', amount: 1.2, ratePercent: 6, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
        { label: 'Discount', kind: 'discount', operation: 'subtract', basis: 'subtotal', amount: 2, ratePercent: null, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1, 1])
    expect(result.total).toBe(18)
    expect(result.chargeLines[0].amount).toBe(1.2)
  })

  it('applies a charge only to eligible selected items', () => {
    const input = receipt({
      total: 22,
      charges: [
        { label: 'Food tax', kind: 'tax', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 12.5, sequence: 0, eligibleItemIndexes: [0], confidence: 1 },
      ],
    })

    expect(calculateReceiptShare(input, [0, 1]).total).toBe(4)
    expect(calculateReceiptShare(input, [1, 0]).total).toBe(18)
  })

  it('reports selected items whose amounts are missing and receipt mismatches', () => {
    const input = receipt({
      total: 99,
      items: [{ name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 }],
      charges: [],
    })

    const result = calculateReceiptShare(input, [1])
    expect(result.invalidSelectedItemIndexes).toEqual([0])
    expect(result.hasMismatch).toBe(true)
  })

  it('flags a printed charge spread over lines with no readable price', () => {
    const input = receipt({
      subtotal: 100,
      total: 105,
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 20, lineTotal: 20, confidence: 1 },
        { name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 },
      ],
      charges: [
        { label: 'Service', kind: 'service', operation: 'add', basis: 'subtotal', amount: 5, ratePercent: null, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1, 0])

    // The whole printed charge lands on the only line with a price, which is why the
    // caller has to be told the proration base was incomplete.
    expect(result.chargeLines[0].amount).toBe(5)
    expect(result.chargeBaseIncomplete).toBe(true)
    expect(result.invalidSelectedItemIndexes).toEqual([])
  })

  it('does not flag an incomplete base once every eligible line has a price', () => {
    const result = calculateReceiptShare(receipt(), [1, 1])
    expect(result.chargeBaseIncomplete).toBe(false)
  })

  it('leaves a selected unreadable line to the invalid-selection message instead', () => {
    const input = receipt({
      subtotal: 100,
      total: 105,
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 20, lineTotal: 20, confidence: 1 },
        { name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 },
      ],
      charges: [
        { label: 'Service', kind: 'service', operation: 'add', basis: 'subtotal', amount: 5, ratePercent: null, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1, 1])

    expect(result.invalidSelectedItemIndexes).toEqual([1])
    expect(result.chargeBaseIncomplete).toBe(false)
  })

  it('keeps a zeroed line in the full receipt base for flat charges', () => {
    const input = receipt({
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 16, lineTotal: 16, confidence: 1 },
        { name: 'Not mine', quantity: 1, unitPrice: 4, lineTotal: 4, confidence: 1 },
      ],
      total: 23.2,
    })

    const result = calculateReceiptShare(input, [0, 1])

    expect(result.itemSubtotal).toBe(4)
    expect(result.total).toBe(4.64)
    expect(result.receiptComputedTotal).toBe(23.2)
  })

  it('reconciles against the lines it read rather than the printed subtotal', () => {
    // The printed subtotal covers a line whose price the scan could not read. Folding it into the
    // reconciliation quoted a figure built partly from a number the sheet never shows and that no
    // selection can reproduce, so "these lines add up to" named an amount the lines do not.
    const input = receipt({
      subtotal: 100,
      total: 110,
      items: [
        { name: 'Read', quantity: 1, unitPrice: 60, lineTotal: 60, confidence: 1 },
        { name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 },
      ],
      charges: [
        { label: 'Tax', kind: 'tax', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 10, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1, 0])

    expect(result.receiptComputedTotal).toBe(66)
    expect(result.hasMismatch).toBe(true)
  })

  it('makes taking the whole receipt come to the reconciliation figure', () => {
    const input = receipt({
      subtotal: 100,
      total: 110,
      items: [
        { name: 'Food', quantity: 2, unitPrice: 16, lineTotal: 32, confidence: 1 },
        { name: 'Water', quantity: 1, unitPrice: 4, lineTotal: 4, confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [2, 1])

    expect(result.total).toBe(result.receiptComputedTotal)
  })

  it('removes a deleted line from the proration base', () => {
    const input = receipt({
      items: [{ name: 'Mine', quantity: 1, unitPrice: 4, lineTotal: 4, confidence: 1 }],
      subtotal: 4,
      total: 4.4,
      charges: [
        { label: 'Flat service charge', kind: 'service', operation: 'add', basis: 'subtotal', amount: 0.4, ratePercent: null, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1])

    expect(result.total).toBe(4.4)
    expect(result.receiptComputedTotal).toBe(4.4)
    expect(result.hasMismatch).toBe(false)
  })

  it('prefers a rate when proration base is incomplete for a mixed charge', () => {
    const input = receipt({
      subtotal: 100,
      total: 110,
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 20, lineTotal: 20, confidence: 1 },
        { name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 },
      ],
      charges: [
        { label: 'Tax', kind: 'tax', operation: 'add', basis: 'subtotal', amount: 10, ratePercent: 10, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1, 0])

    // With unpriced lines, proration base is broken. Since ratePercent (10%) is available,
    // it calculates 10% of 20 = 2, rather than attributing the entire 10 flat charge.
    expect(result.chargeLines[0].amount).toBe(2)
    expect(result.total).toBe(22)
    expect(result.chargeBaseIncomplete).toBe(false)
  })

  it('clamps running total base at zero when prior discount exceeds subtotal', () => {
    const input = receipt({
      subtotal: 20,
      total: 10,
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 20, lineTotal: 20, confidence: 1 },
      ],
      charges: [
        { label: 'Big voucher', kind: 'discount', operation: 'subtract', basis: 'subtotal', amount: 30, ratePercent: null, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
        { label: 'Tax', kind: 'tax', operation: 'add', basis: 'runningTotal', amount: null, ratePercent: 10, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    const result = calculateReceiptShare(input, [1])

    // Running subtotal is 20 - 30 = -10. Tax rate 10% applied to clamped 0 base should yield 0, not -1.
    expect(result.chargeLines[1].amount).toBe(0)
    expect(result.total).toBe(-10)
  })
})

describe('lines that add up to the share', () => {
  const dinner = receipt({
    subtotal: 41.8,
    total: 48.48,
    items: [
      { name: 'Nasi lemak ayam', quantity: 1, unitPrice: 15.9, lineTotal: 15.9, confidence: 1 },
      { name: 'Teh tarik', quantity: 2, unitPrice: 3.4, lineTotal: 6.8, confidence: 1 },
      { name: 'Roti canai', quantity: 3, unitPrice: 1.8, lineTotal: 5.4, confidence: 1 },
      { name: 'Mee goreng mamak', quantity: 1, unitPrice: 9.5, lineTotal: 9.5, confidence: 1 },
    ],
    charges: [
      { label: 'Service charge', kind: 'service', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 10, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      { label: 'SST', kind: 'tax', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 6, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
    ],
  })

  // Each line alone rounds to 18.44, 3.94 and 2.09, which is RM 24.47 under a share of RM 24.48.
  it('rounds each line so the rows add up to the share exactly', () => {
    const share = calculateReceiptShare(dinner, [1, 1, 1, 0])
    expect(share.total).toBe(24.48)
    expect(share.itemTotals).toEqual([18.44, 3.95, 2.09, 0])
    expect(share.itemSubtotals).toEqual([15.9, 3.4, 1.8, 0])
    expect(Math.round(share.itemTotals.reduce((sum, value) => sum + value, 0) * 100) / 100).toBe(share.total)
  })

  it('adds up for a share of a line split between people', () => {
    const share = calculateReceiptShare(dinner, [0, 2 / 3, 1, 1 / 3])
    const sum = Math.round(share.itemTotals.reduce((total, value) => total + value, 0) * 100) / 100
    expect(sum).toBe(share.total)
  })
})
