import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaxReliefCategoryDefinition, TransactionDocumentChanges, VaultDocument } from '../../../types'
import { TransactionDocumentsField, type TransactionDocumentsFieldRef } from './TransactionDocumentsField'

vi.mock('../../../contexts/AppContext', () => ({
  useAppPrefs: () => ({ hideSensitive }),
}))

let categories: TaxReliefCategoryDefinition[] = []
let categoriesByYear: Record<number, TaxReliefCategoryDefinition[]> = {}
let hideSensitive = false
let isOffline = false
vi.mock('../../../lib/api/documents', () => ({
  getDocumentConstraints: async () => ({
    maxDocumentBytes: 20 * 1024 * 1024,
    maxBulkDocuments: 10,
    maxTotalBytesPerUser: 2 * 1024 * 1024 * 1024,
  }),
  getTaxReliefCategories: async (year: number) => {
    if (isOffline) throw new Error('offline')
    return categoriesByYear[year] ?? categories
  },
  createDocumentUploadKey: () => 'key-new',
}))
vi.mock('../../../lib/financialDate', async importOriginal => ({
  ...await importOriginal<typeof import('../../../lib/financialDate')>(),
  financialDate: () => '2026-12-25',
}))

const filed: VaultDocument = {
  id: 7,
  originalFileName: 'dental-receipt.pdf',
  contentType: 'application/pdf',
  sizeBytes: 1000,
  taxYear: 2026,
  reliefCategory: 'dental',
  amount: 99,
  amountCurrency: 'MYR',
  amountStatus: 'Confirmed',
  uploadedAt: '2026-10-25T00:00:00Z',
  retentionUntil: '2033-12-31T00:00:00Z',
}

const renderField = (
  existingDocuments: VaultDocument[] = [],
  { defaultTaxYear = 2026, initialChanges }: { defaultTaxYear?: number; initialChanges?: TransactionDocumentChanges } = {},
) => {
  const ref = createRef<TransactionDocumentsFieldRef>()
  render(
    <TransactionDocumentsField
      ref={ref}
      existingDocuments={existingDocuments}
      defaultTaxYear={defaultTaxYear}
      initialChanges={initialChanges}
      transactionAmount="99"
      currency="MYR"
    />,
  )
  return ref
}

const attach = async (name = 'receipt.jpg') => {
  await vi.waitFor(() => expect((screen.getByRole('button', { name: /Attach/ }) as HTMLButtonElement).disabled).toBe(false))
  const input = document.querySelector('input[type="file"]') as HTMLInputElement
  Object.defineProperty(input, 'files', { value: [new File(['x'], name, { type: 'image/jpeg' })], configurable: true })
  fireEvent.change(input)
  await screen.findByText(name)
}

describe('TransactionDocumentsField', () => {
  // Which years can be filed depends on today, so today is this file's own.
  afterEach(() => { vi.useRealTimers() })
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-09-15T04:00:00Z'), toFake: ['Date'] })
    categoriesByYear = {}
    hideSensitive = false
    isOffline = false
    categories = [
      { id: 'dental', name: 'Dental examination', limit: 1000 },
      { id: 'medical', name: 'Medical', limit: 1000 },
    ]
    globalThis.URL.createObjectURL = vi.fn(() => 'blob:preview')
    globalThis.URL.revokeObjectURL = vi.fn()
  })

  it('waits for a save attempt before calling a missing category an error', async () => {
    const ref = renderField()
    await attach()

    expect(screen.queryByText(/before saving/i)).toBeNull()
    expect(screen.getByRole('combobox', { name: /Tax relief category for receipt.jpg/ }).getAttribute('aria-invalid')).not.toBe('true')

    let message: string | null = null
    act(() => { message = ref.current!.getValidationError() })
    expect(message).toBe('Choose a tax relief category for receipt.jpg.')
    expect(await screen.findByText('Choose where this document counts before saving.')).toBeTruthy()
  })

  it('files a new document under the only category without asking', async () => {
    categories = [{ id: 'medical', name: 'Medical', limit: 1000 }]
    const ref = renderField()
    await attach()

    expect(ref.current!.getValidationError()).toBeNull()
    expect(ref.current!.getChanges().pending[0]).toMatchObject({ reliefCategory: 'medical', taxYear: 2026, amount: 99 })
  })

  it('stages a detach that can be undone before saving', async () => {
    const ref = renderField([filed])
    fireEvent.click(await screen.findByRole('button', { name: 'Detach dental-receipt.pdf from this transaction' }))

    expect(screen.getByText(/Detaches when you save/)).toBeTruthy()
    expect(ref.current!.getChanges().unlinkIds).toEqual([7])

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(ref.current!.getChanges().unlinkIds).toEqual([])
    expect(await screen.findByText(/Dental examination · RM\s?99\.00 · YA 2026/)).toBeTruthy()
  })

  it('names the relief from the document’s own tax year, and says when that relief is gone', async () => {
    categoriesByYear = { 2024: [{ id: 'dental', name: 'Dental (2024 rules)', limit: 500 }] }
    renderField([
      { ...filed, taxYear: 2024 },
      { ...filed, id: 8, originalFileName: 'old.pdf', taxYear: 2024, reliefCategory: 'relief-1766600000-x1' },
    ])

    expect(await screen.findByText(/Dental \(2024 rules\)/)).toBeTruthy()
    expect(await screen.findByText(/Relief no longer set up/)).toBeTruthy()
    expect(screen.queryByText(/relief-1766600000-x1/)).toBeNull()
  })

  it('says why nothing can be attached to a transaction from outside the years that can be filed', async () => {
    renderField([], { defaultTaxYear: 2015 })

    expect(await screen.findByText(/Documents can be filed for 2019 to 2026, and this transaction is dated 2015/)).toBeTruthy()
    expect((screen.getByRole('button', { name: /Attach/ }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('opens on the files still waiting on this device and hands every one of them back', async () => {
    const file = new File(['x'], 'waiting.jpg', { type: 'image/jpeg' })
    const ref = renderField([], {
      initialChanges: {
        pending: [{ file, taxYear: 2026, reliefCategory: 'dental', amount: 10, uploadKey: 'key-1', refusedReason: 'Storage quota exceeded.' }],
        unlinkIds: [],
        replacesStaged: true,
      },
    })

    expect(await screen.findByText('waiting.jpg')).toBeTruthy()
    expect(screen.getByText(/Not filed yet: Storage quota exceeded\./)).toBeTruthy()
    expect(ref.current!.getChanges()).toMatchObject({
      replacesStaged: true,
      pending: [{ uploadKey: 'key-1', reliefCategory: 'dental' }],
    })

    fireEvent.click(screen.getByRole('button', { name: /Remove waiting\.jpg/ }))
    expect(ref.current!.getChanges()).toMatchObject({ replacesStaged: true, pending: [] })
  })

  it('lets a draft with a filed receipt be saved offline, but not moved to a year it cannot check', async () => {
    isOffline = true
    const file = new File(['x'], 'waiting.jpg', { type: 'image/jpeg' })
    const initialChanges = {
      pending: [{ file, taxYear: 2026, reliefCategory: 'dental', amount: 10, uploadKey: 'key-1' }],
      unlinkIds: [],
    }
    const sameYear = renderField([], { initialChanges })
    await screen.findByText('waiting.jpg')
    await vi.waitFor(() => expect(sameYear.current!.getValidationError()).toBeNull())
    expect(sameYear.current!.getChanges().pending[0]).toMatchObject({ reliefCategory: 'dental', taxYear: 2026 })

    const otherYear = renderField([], { initialChanges, defaultTaxYear: 2025 })
    await vi.waitFor(() => expect(otherYear.current!.getValidationError()).toMatch(/could not be loaded/))
  })

  it('hides limits and pictures in privacy mode', async () => {
    hideSensitive = true
    renderField([filed])
    const preview = await screen.findByRole('button', { name: /Preview dental-receipt\.pdf/ })
    expect((preview as HTMLButtonElement).disabled).toBe(true)
    expect(document.body.textContent).not.toContain('1,000')
  })

  it('files an attachment under the amount and currency the form holds when it is saved', async () => {
    const ref = createRef<TransactionDocumentsFieldRef>()
    const field = (amount: string, currency: string) => (
      <TransactionDocumentsField ref={ref} existingDocuments={[]} defaultTaxYear={2026} transactionAmount={amount} currency={currency} />
    )
    const { rerender } = render(field('9', 'MYR'))
    await attach()

    rerender(field('12.50', 'USD'))

    expect(ref.current?.getChanges().pending).toEqual([
      expect.objectContaining({ amount: 12.5, amountCurrency: 'OTHER' }),
    ])
  })
})
