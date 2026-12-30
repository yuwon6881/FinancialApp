import { describe, expect, it } from 'vitest'
import type { ReceiptScanResult } from './api'
import { reviewReceiptScan } from './receiptScanReview'

function scan(overrides: Partial<ReceiptScanResult> = {}): ReceiptScanResult {
  return {
    description: 'Kopi Tiam',
    amount: 23.4,
    date: '2026-12-20',
    category: 'Food',
    ledgerCategory: 'Essentials',
    txType: 'outflow',
    confidence: 0.92,
    currency: 'MYR',
    ...overrides,
  }
}

describe('reviewReceiptScan', () => {
  it('fills a clear ringgit receipt and asks nothing', () => {
    expect(reviewReceiptScan(scan(), 'MYR')).toEqual({ amount: 23.4, notes: [] })
  })

  it('treats a receipt with no printed currency as the ledger currency', () => {
    expect(reviewReceiptScan(scan({ currency: null }), 'MYR')).toEqual({ amount: 23.4, notes: [] })
    expect(reviewReceiptScan(scan({ currency: undefined }), 'myr').amount).toBe(23.4)
  })

  // A SGD 45.20 receipt used to be saved as RM 45.20.
  it('leaves a foreign total out of the amount and names it', () => {
    const review = reviewReceiptScan(scan({ amount: 45.2, currency: 'sgd' }), 'MYR')

    expect(review.amount).toBeNull()
    expect(review.notes).toEqual(['The total is SGD 45.20. Enter what you paid in MYR.'])
  })

  it('says when a foreign receipt had no readable total', () => {
    expect(reviewReceiptScan(scan({ amount: null, currency: 'THB' }), 'MYR').notes)
      .toEqual(['This receipt is in THB. Enter what you paid in MYR.'])
  })

  it('says what it could not read', () => {
    const review = reviewReceiptScan(scan({ amount: null, date: null, confidence: 0.4 }), 'MYR')

    expect(review.amount).toBeNull()
    expect(review.notes).toEqual([
      "The total couldn't be read. Enter the amount yourself.",
      'No date could be read. Check the date before saving.',
      'Parts of this receipt were hard to read. Check every field before saving.',
    ])
  })

  it('never fills a negative figure', () => {
    expect(reviewReceiptScan(scan({ amount: -12 }), 'MYR').amount).toBe(12)
  })
})
