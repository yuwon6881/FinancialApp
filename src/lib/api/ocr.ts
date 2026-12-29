import { deobfuscateAmount } from './amounts'
import type { ScanUploadKind } from '../scanUploadStore'
import { request, requestVoid } from './client'

export interface ReceiptScanResult {
  description: string
  amount: number | null
  date: string | null
  category: string
  ledgerCategory: string
  txType: 'inflow' | 'outflow'
  confidence: number
  /** ISO code the total is printed in; null or missing when the receipt shows none. */
  currency?: string | null
}

export interface ReceiptScanJob {
  scanId: string
  status: 'queued' | 'processing' | 'completed' | 'failed'
  result: ReceiptScanResult | null
  errorMessage?: string | null
  createdAt: string
  updatedAt: string
  completedAt?: string | null
}

type ReceiptSplitChargeKind = 'tax' | 'service' | 'tip' | 'discount' | 'rounding' | 'other'
type ReceiptSplitChargeOperation = 'add' | 'subtract' | 'included'
type ReceiptSplitChargeBasis = 'subtotal' | 'runningTotal'

export interface ReceiptSplitItem {
  name: string
  quantity: number
  unitPrice: number | null
  lineTotal: number | null
  confidence: number
}

export interface ReceiptSplitCharge {
  label: string
  kind: ReceiptSplitChargeKind
  operation: ReceiptSplitChargeOperation
  basis: ReceiptSplitChargeBasis
  amount: number | null
  ratePercent: number | null
  sequence: number
  eligibleItemIndexes: number[]
  confidence: number
}

interface ReceiptSplitFieldConfidence {
  description: number
  date: number
  currency: number
  subtotal: number
  total: number
}

export interface ReceiptSplitScanResult {
  description: string
  date: string | null
  currency: string | null
  subtotal: number | null
  total: number | null
  category: string
  ledgerCategory: string
  items: ReceiptSplitItem[]
  charges: ReceiptSplitCharge[]
  fieldConfidence: ReceiptSplitFieldConfidence
  truncated: boolean
  warnings: string[]
  confidence: number
}

export interface ReceiptSplitScanJob {
  scanId: string
  status: ReceiptScanJob['status']
  result: ReceiptSplitScanResult | null
  errorMessage?: string | null
  createdAt: string
  updatedAt: string
  completedAt?: string | null
}

export interface InvestmentActivityScanResult {
  type: 'Buy' | 'Sell' | 'Dividend' | 'FeeTax' | 'Deposit' | 'Withdrawal' | 'Conversion' | null
  accountId: string | null
  instrumentId: string | null
  tradeDate: string | null
  units: number | null
  unitPrice: number | null
  cashAmount: number | null
  fees: number | null
  taxes: number | null
  currency?: string | null
  toCurrency?: string | null
  toAmount?: number | null
  /** What the image calls the investment and the account, whether or not either is saved here. */
  symbol?: string | null
  instrumentName?: string | null
  accountName?: string | null
  activityCount?: number
  /** Codes for what the reviewer has to settle; `lib/investmentScanReview.ts` words them. */
  checks?: string[] | null
  confidence: number
}

export interface InvestmentScanJob {
  scanId: string
  status: ReceiptScanJob['status']
  result: InvestmentActivityScanResult | null
  errorMessage?: string | null
  createdAt: string
  updatedAt: string
  completedAt?: string | null
}

type WireReceiptScanJob = Omit<ReceiptScanJob, 'result'> & {
  result: (Omit<ReceiptScanResult, 'amount'> & { amount: string | number | null }) | null
}

/**
 * Every scan starts through the durable upload queue rather than a bare fetch: the picked image
 * is written down before the request leaves, so a phone that sleeps, drops signal or is swiped
 * away mid-upload retries on its own instead of losing the photo. See `scanUploadQueue`.
 *
 * Imported lazily to keep the queue and its IndexedDB store off the eager critical path this
 * barrel sits on; starting a scan is already an async, user-initiated action.
 */
async function startScan(kind: ScanUploadKind, imageFile: File): Promise<{ scanId: string; status: string }> {
  // Capture the owner before the lazy queue module or image compression yields control. If the
  // account changes while either is in progress, the upload remains held for its original owner.
  const ownerId: string | null = (() => {
    try {
      return typeof globalThis.localStorage === 'undefined'
        ? null
        : globalThis.localStorage.getItem('auth_username')?.trim().toLowerCase() || null
    } catch {
      return null
    }
  })()
  const { startScanUpload } = await import('./scanUploadQueue')
  return startScanUpload(kind, imageFile, ownerId)
}

export function startReceiptScan(imageFile: File): Promise<{ scanId: string; status: string }> {
  return startScan('receipt', imageFile)
}

export function startReceiptSplitScan(imageFile: File): Promise<{ scanId: string; status: string }> {
  return startScan('receipt-split', imageFile)
}

export function startInvestmentScan(imageFile: File): Promise<{ scanId: string; status: string }> {
  return startScan('investment', imageFile)
}

export async function fetchReceiptScanJob(scanId: string): Promise<ReceiptScanJob> {
  const job = await request<WireReceiptScanJob>(`/ocr/scan-receipt/jobs/${scanId}`, {
    errorMessage: 'Could not fetch receipt scan status.',
  })
  return {
    ...job,
    result: job.result
      ? { ...job.result, amount: job.result.amount == null ? null : deobfuscateAmount(job.result.amount) }
      : null,
  }
}

export async function deleteReceiptScanJob(scanId: string): Promise<void> {
  await requestVoid(`/ocr/scan-receipt/jobs/${scanId}`, {
    method: 'DELETE',
    errorMessage: 'Could not clear receipt scan job.',
  })
}

type ObfuscatedAmount = string | number | null
type WireReceiptSplitScanJob = Omit<ReceiptSplitScanJob, 'result'> & {
  result: (Omit<ReceiptSplitScanResult, 'subtotal' | 'total' | 'items' | 'charges'> & {
    subtotal: ObfuscatedAmount
    total: ObfuscatedAmount
    items: Array<Omit<ReceiptSplitItem, 'unitPrice' | 'lineTotal'> & {
      unitPrice: ObfuscatedAmount
      lineTotal: ObfuscatedAmount
    }>
    charges: Array<Omit<ReceiptSplitCharge, 'amount'> & { amount: ObfuscatedAmount }>
  }) | null
}

export async function fetchReceiptSplitScanJob(scanId: string): Promise<ReceiptSplitScanJob> {
  const job = await request<WireReceiptSplitScanJob>(`/ocr/scan-receipt/jobs/${scanId}`, {
    errorMessage: 'Could not fetch receipt split scan status.',
  })
  const decode = (value: ObfuscatedAmount) => value == null ? null : deobfuscateAmount(value)
  return {
    ...job,
    result: job.result ? {
      ...job.result,
      subtotal: decode(job.result.subtotal),
      total: decode(job.result.total),
      items: job.result.items.map(item => ({
        ...item,
        unitPrice: decode(item.unitPrice),
        lineTotal: decode(item.lineTotal),
      })),
      charges: job.result.charges.map(charge => ({
        ...charge,
        amount: decode(charge.amount),
      })),
    } : null,
  }
}

type WireInvestmentScanJob = Omit<InvestmentScanJob, 'result'> & {
  result: (Omit<InvestmentActivityScanResult, 'units' | 'unitPrice' | 'cashAmount' | 'fees' | 'taxes' | 'toAmount'> & {
    units: string | number | null
    unitPrice: string | number | null
    cashAmount: string | number | null
    fees: string | number | null
    taxes: string | number | null
    toAmount?: string | number | null
  }) | null
}

export async function fetchInvestmentScanJob(scanId: string): Promise<InvestmentScanJob> {
  const job = await request<WireInvestmentScanJob>(`/ocr/scan-receipt/jobs/${scanId}`, {
    errorMessage: 'Could not fetch investment scan status.',
  })
  const decode = (value: string | number | null) => value == null ? null : deobfuscateAmount(value)
  return {
    ...job,
    result: job.result ? {
      ...job.result,
      units: decode(job.result.units),
      unitPrice: decode(job.result.unitPrice),
      cashAmount: decode(job.result.cashAmount),
      fees: decode(job.result.fees),
      taxes: decode(job.result.taxes),
      toAmount: decode(job.result.toAmount ?? null),
    } : null,
  }
}
