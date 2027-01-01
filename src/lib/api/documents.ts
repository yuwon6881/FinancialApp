import type {
  VaultDocument,
  DocumentVaultUsage,
  DocumentVaultConstraints,
  TaxReliefCategoryDefinition,
  TaxReliefSharedCap,
  TaxYearReliefSummary,
  DocumentRetentionReview,
} from '../../types'
import {
  API_BASE_URL,
  request,
  requestVoid,
  cachedGet,
  apiFetch,
  throwApiError,
  primeCached,
  invalidateRevalidationPrefix,
  invalidateCacheKey,
} from './client'
import {
  DOCUMENT_CACHE_KEYS,
  DOCUMENT_CACHE_TTL,
  documentListCacheKey,
  invalidateDocumentDerivedData,
  invalidateDocumentReliefCategoryData,
} from './documentsCache'
import { downloadCsvBlob } from '../csvExport'
import { getErrorMessage } from '../errors'
import type { DocumentSort } from '../documentOrdering'

export async function uploadDocument(
  file: File,
  taxYear: number,
  transactionId?: string,
  clientKey?: string,
  reliefCategory?: string,
  amount?: number,
  amountCurrency?: 'MYR' | 'OTHER',
): Promise<{ id: number }> {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('taxYear', taxYear.toString())
  if (transactionId) formData.append('transactionId', transactionId)
  if (clientKey) formData.append('clientKey', clientKey)
  if (reliefCategory) formData.append('reliefCategory', reliefCategory)
  if (amount !== undefined && Number.isFinite(amount)) formData.append('amount', amount.toFixed(2))
  if (amountCurrency) formData.append('amountCurrency', amountCurrency)

  const response = await apiFetch('/documents', {
    method: 'POST',
    body: formData,
  })
  if (!response.ok) await throwApiError(response, 'Failed to upload document')
  const data = await response.json() as { id: number }
  invalidateDocumentDerivedData()
  return data
}

export interface BulkDocumentResult {
  fileName: string
  uploaded: boolean
  id?: number | null
  message?: string | null
}

export interface BulkDocumentCategoryUpdate {
  id: number
  reliefCategory: string
}

export interface BulkDocumentCategoryUpdateResult {
  id: number
  updated: boolean
  message?: string | null
}

export interface DocumentOverview {
  currentTaxYear?: number
  /** The last year whose limits can be set up. Absent from servers that only allow the current one. */
  maxConfigurableTaxYear?: number
  usage: DocumentVaultUsage
  availableYears: number[]
  retention: DocumentRetentionReview
  selectedTaxYear: number | null
  summary: TaxYearReliefSummary | null
  reliefCategories: TaxReliefCategoryDefinition[]
  /** Limits several reliefs share. Absent from servers that do not have them. */
  sharedCaps?: TaxReliefSharedCap[]
}

/** Seeds overview GETs from an authoritative partial-bootstrap response. */
export function primeDocumentOverview(overview: DocumentOverview): void {
  // A composite refresh has no validator for the individual overview route. Drop any older
  // per-route ETag so the first request after this seed expires cannot resurrect stale data via
  // a 304 response tied to the body that preceded the mutation.
  invalidateRevalidationPrefix('/documents/overview')
  primeCached(DOCUMENT_CACHE_KEYS.overview(), overview, DOCUMENT_CACHE_TTL.derived)
  if (overview.selectedTaxYear !== null) {
    primeCached(DOCUMENT_CACHE_KEYS.overview(overview.selectedTaxYear), overview, DOCUMENT_CACHE_TTL.derived)
  }
}

export function getDocumentOverview(taxYear?: number): Promise<DocumentOverview> {
  const query = taxYear === undefined ? '' : `?taxYear=${taxYear}`
  return cachedGet(DOCUMENT_CACHE_KEYS.overview(taxYear), () => request<DocumentOverview>(`/documents/overview${query}`, {
    method: 'GET',
    errorMessage: 'Failed to load document overview',
  }), { staleTime: DOCUMENT_CACHE_TTL.derived })
}

/** Two at a time: each one is read by AI on the server, and a phone's uplink gains nothing from more. */
const UPLOAD_CONCURRENCY = 2
const uploadKeys = new WeakMap<File, string>()

export function createDocumentUploadKey(): string {
  return `vault-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`
}

/** The same picked file keeps its key, so pressing Upload again after a failure repeats, not adds. */
function uploadKeyFor(file: File, taxYear: number, reliefCategory: string | undefined): string {
  let key = uploadKeys.get(file)
  if (!key) {
    key = createDocumentUploadKey()
    uploadKeys.set(file, key)
  }
  // Re-filed under another year or category, it is a different request: answering it with the first
  // one's document would leave the file where the person has just moved it from.
  return `${key}-${taxYear}-${hashText(reliefCategory ?? '')}`
}

function hashText(value: string): string {
  let hash = 0
  for (let index = 0; index < value.length; index++) hash = (hash * 31 + value.charCodeAt(index)) >>> 0
  return hash.toString(36)
}

/**
 * Uploads a batch as one request per file. Sent together they shared one request, and anything
 * past 32 MB was turned away before it reached the app, so a few phone photos could fail at once.
 *
 * Resolves with a result per file, in order. When nothing was saved and every file failed for the
 * same reason, that reason is thrown instead: it is about the batch, not about any one file.
 */
export async function uploadDocuments(
  files: File[],
  taxYear: number,
  reliefCategory?: string,
): Promise<BulkDocumentResult[]> {
  const results: BulkDocumentResult[] = new Array(files.length)
  const failures: unknown[] = []
  let nextIndex = 0
  const worker = async () => {
    while (nextIndex < files.length) {
      const index = nextIndex++
      const file = files[index]
      try {
        const { id } = await uploadDocument(file, taxYear, undefined, uploadKeyFor(file, taxYear, reliefCategory), reliefCategory)
        results[index] = { fileName: file.name, uploaded: true, id }
      } catch (error) {
        failures.push(error)
        results[index] = { fileName: file.name, uploaded: false, message: getErrorMessage(error, 'The document could not be uploaded.') }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(UPLOAD_CONCURRENCY, files.length) }, worker))
  if (failures.length > 0 && failures.length === files.length
    && new Set(results.map(result => result.message)).size === 1) {
    throw failures[0]
  }
  return results
}

export async function listDocuments(
  taxYear?: number,
  transactionId?: string,
  skip = 0,
  take = 50,
  reliefCategories?: string[],
  sort: DocumentSort = 'uploaded-desc',
  amountStatus?: VaultDocument['amountStatus'],
): Promise<{ items: VaultDocument[]; totalCount: number }> {
  const params = new URLSearchParams()
  if (taxYear !== undefined) params.append('taxYear', taxYear.toString())
  if (transactionId) params.append('transactionId', transactionId)
  // Multiple categories are OR'd server-side by joining them into one comma-separated param.
  if (reliefCategories && reliefCategories.length > 0) params.append('reliefCategory', reliefCategories.join(','))
  params.append('skip', skip.toString())
  params.append('take', take.toString())
  params.append('sort', sort)
  if (amountStatus) params.append('amountStatus', amountStatus)

  const cacheKey = documentListCacheKey(taxYear, transactionId, skip, take, reliefCategories, sort, amountStatus)
  return cachedGet(cacheKey, () => request<{ items: VaultDocument[]; totalCount: number }>(`/documents?${params.toString()}`, {
    method: 'GET',
    errorMessage: 'Failed to load documents',
  }), { staleTime: DOCUMENT_CACHE_TTL.list })
}

const LIST_PAGE_LIMIT = 100

async function listEveryDocument(
  taxYear?: number,
  transactionId?: string,
  amountStatus?: VaultDocument['amountStatus'],
): Promise<VaultDocument[]> {
  const documents: VaultDocument[] = []
  while (true) {
    const page = await listDocuments(taxYear, transactionId, documents.length, LIST_PAGE_LIMIT, undefined, 'uploaded-desc', amountStatus)
    documents.push(...page.items)
    if (page.items.length === 0 || documents.length >= page.totalCount) {
      return documents
    }
  }
}

/** The whole vault, for search. */
export const listAllDocuments = (): Promise<VaultDocument[]> => listEveryDocument()

export const listAllDocumentsForTransaction = (transactionId: string): Promise<VaultDocument[]> =>
  listEveryDocument(undefined, transactionId)

export const listAllDocumentsForTaxYear = (taxYear: number): Promise<VaultDocument[]> =>
  listEveryDocument(taxYear)

/**
 * Every amount in the year still waiting to be checked. Filtered again here because a server that
 * predates the filter ignores it and answers with the whole year.
 */
export const listDocumentsToReview = async (taxYear?: number): Promise<VaultDocument[]> =>
  (await listEveryDocument(taxYear, undefined, 'NeedsReview')).filter(document => document.amountStatus === 'NeedsReview')

export function getDocumentContentUrl(id: number): string {
  return `/documents/${id}/content`
}

/** Same-origin URL for browser PDF/image viewers, which can send the auth cookie themselves. */
export function getDocumentPreviewUrl(id: number): string {
  return `${API_BASE_URL}${getDocumentContentUrl(id)}`
}

export async function updateDocument(
  id: number,
  updates: {
    taxYear?: number
    transactionId?: string | null
    reliefCategory?: string | null
    amount?: number | null
    amountCurrency?: 'MYR' | 'OTHER'
    amountStatus?: 'Confirmed' | 'NeedsReview'
  }
): Promise<VaultDocument> {
  const body: Record<string, unknown> = { ...updates }
  if ('reliefCategory' in updates) body.reliefCategorySpecified = true
  if ('amount' in updates) body.amountSpecified = true
  const data = await request<VaultDocument>(`/documents/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    errorMessage: 'Failed to update document',
  })
  invalidateDocumentDerivedData()
  return data
}

export async function bulkUpdateDocumentCategories(
  updates: BulkDocumentCategoryUpdate[],
): Promise<BulkDocumentCategoryUpdateResult[]> {
  const results: BulkDocumentCategoryUpdateResult[] = []
  try {
    for (let index = 0; index < updates.length; index += 100) {
      const batch = updates.slice(index, index + 100)
      const result = await request<{ results: BulkDocumentCategoryUpdateResult[] }>('/documents/bulk-update-categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: batch }),
        errorMessage: 'Failed to update document categories',
      })
      results.push(...result.results)
    }
  } finally {
    // Invalidated even when a later chunk throws: the earlier chunks were committed, so leaving the
    // list and summary caches in place would keep serving figures that no longer match the server.
    invalidateDocumentDerivedData()
  }
  return results
}

export function getDocumentConstraints(): Promise<DocumentVaultConstraints> {
  return cachedGet(DOCUMENT_CACHE_KEYS.constraints, () => request<DocumentVaultConstraints>('/documents/constraints', {
    method: 'GET',
    errorMessage: 'Failed to load upload limits',
  }), { staleTime: DOCUMENT_CACHE_TTL.constraints })
}

export function getTaxReliefCategories(taxYear: number, refresh = false): Promise<TaxReliefCategoryDefinition[]> {
  const key = DOCUMENT_CACHE_KEYS.reliefCategories(taxYear)
  if (refresh) invalidateCacheKey(key)
  return cachedGet(key, () => request<TaxReliefCategoryDefinition[]>(`/documents/relief-categories?taxYear=${taxYear}`, {
    method: 'GET',
    errorMessage: 'Failed to load tax relief categories',
  }), { staleTime: DOCUMENT_CACHE_TTL.reference })
}

export function getTaxReliefCategoryBatch(years: number[]) {
  const query = new URLSearchParams()
  for (const year of years) query.append('years', String(year))
  return request<Record<number, TaxReliefCategoryDefinition[]>>('/documents/relief-categories/batch?' + query, {
    method: 'GET',
    errorMessage: 'Failed to load tax relief categories',
  })
}

export interface TaxReliefCategoryInput {
  name: string
  limit: number
}

export async function addTaxReliefCategory(
  taxYear: number,
  input: TaxReliefCategoryInput & { sharedCapId?: string },
): Promise<TaxReliefCategoryDefinition> {
  const result = await request<TaxReliefCategoryDefinition>(`/documents/relief-categories/${taxYear}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
    errorMessage: 'Failed to add tax relief category',
  })
  invalidateDocumentReliefCategoryData()
  return result
}

/** `seen` is what this device had when the edit was made: the server keeps what the edit left alone. */
export async function updateTaxReliefCategory(
  taxYear: number,
  categoryId: string,
  input: TaxReliefCategoryInput,
  seen?: TaxReliefCategoryInput,
): Promise<TaxReliefCategoryDefinition> {
  const result = await request<TaxReliefCategoryDefinition>(
    `/documents/relief-categories/${taxYear}/${encodeURIComponent(categoryId)}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, ...(seen && { seen: { name: seen.name, limit: seen.limit } }) }),
      errorMessage: 'Failed to update tax relief category',
    },
  )
  invalidateDocumentReliefCategoryData()
  return result
}

export async function deleteTaxReliefCategory(taxYear: number, categoryId: string): Promise<void> {
  await requestVoid(
    `/documents/relief-categories/${taxYear}/${encodeURIComponent(categoryId)}`,
    {
      method: 'DELETE',
      errorMessage: 'Failed to delete tax relief category',
    },
  )
  invalidateDocumentReliefCategoryData()
}

/** Adds, changes or removes a limit that several reliefs share. The id is ours, so a resend is safe. */
export async function saveTaxReliefSharedCap(
  method: 'POST' | 'PATCH' | 'DELETE',
  taxYear: number,
  id: string,
  input?: { name: string; limit: number; categoryIds: string[] },
  seen?: { name: string; limit: number; categoryIds: string[] },
): Promise<void> {
  await requestVoid(`/documents/relief-shared-caps/${taxYear}${method === 'POST' ? '' : `/${encodeURIComponent(id)}`}`, {
    method,
    ...(input && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      id,
      ...input,
      ...(seen && { seen: { name: seen.name, limit: seen.limit, categoryIds: seen.categoryIds } }),
    }) }),
    errorMessage: 'Failed to save the shared cap',
  })
  invalidateDocumentReliefCategoryData()
}

export function getDocumentRetentionReview(): Promise<DocumentRetentionReview> {
  return cachedGet(DOCUMENT_CACHE_KEYS.retention, () => request<DocumentRetentionReview>('/documents/retention', {
    method: 'GET',
    errorMessage: 'Failed to load retention alerts',
  }), { staleTime: DOCUMENT_CACHE_TTL.derived })
}

/**
 * The most documents one bulk delete or bulk download may carry. The server rejects anything larger
 * outright, so the UI must stop the user before they get there rather than after — selection persists
 * across pages, which is how a 50-per-page list reaches three figures.
 */
export const DOCUMENT_BULK_LIMIT = 100

export interface BulkDocumentTransactionLink {
  id: number
  /** Null detaches the document from the transaction it currently has. */
  transactionId: string | null
}

export interface BulkDocumentTransactionLinkResult {
  id: number
  updated: boolean
  message?: string | null
}

/**
 * Re-points or detaches several documents' owning transaction in one call.
 *
 * Chunked to the same ceiling the server enforces, for the same reason `bulkUpdateDocumentCategories`
 * is: post-sync reconciliation walks every synced transaction's document changes at once, so a batch
 * of drafts pushed together can carry more link changes than one request may hold.
 */
export async function bulkUpdateDocumentTransactionLinks(
  updates: BulkDocumentTransactionLink[],
): Promise<BulkDocumentTransactionLinkResult[]> {
  const results: BulkDocumentTransactionLinkResult[] = []
  if (updates.length === 0) return results
  try {
    for (let index = 0; index < updates.length; index += DOCUMENT_BULK_LIMIT) {
      const batch = updates.slice(index, index + DOCUMENT_BULK_LIMIT)
      const result = await request<{ results: BulkDocumentTransactionLinkResult[] }>('/documents/bulk-update-transaction-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ updates: batch }),
        errorMessage: 'Failed to update document links',
      })
      results.push(...result.results)
    }
  } finally {
    // Earlier chunks are committed even when a later one throws, so the list and summary caches
    // would otherwise keep serving links that no longer exist.
    invalidateDocumentDerivedData()
  }
  return results
}

export interface BulkDocumentDeleteResult {
  id: number
  deleted: boolean
  message?: string | null
}

export async function bulkDeleteDocuments(ids: number[]): Promise<BulkDocumentDeleteResult[]> {
  const results: BulkDocumentDeleteResult[] = []
  try {
    for (let index = 0; index < ids.length; index += DOCUMENT_BULK_LIMIT) {
      const result = await request<{ results: BulkDocumentDeleteResult[] }>('/documents/bulk-delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: ids.slice(index, index + DOCUMENT_BULK_LIMIT) }),
        errorMessage: 'Failed to delete documents',
      })
      results.push(...result.results)
    }
  } finally {
    // The files of a chunk that went through are gone even when the next one fails.
    invalidateDocumentDerivedData()
  }
  return results
}

/** Deletes the documents of a deleted transaction, and says how many the server kept. */
export async function deleteTransactionDocuments(ids: number[]): Promise<void> {
  const kept = (await bulkDeleteDocuments(ids)).filter(result => !result.deleted).length
  if (kept > 0) {
    throw new Error(`The transaction was deleted, but ${kept} of its ${ids.length} documents could not be removed. You can delete ${kept === 1 ? 'it' : 'them'} in your Document Vault.`)
  }
}

export async function downloadDocumentArchive(taxYear?: number): Promise<void> {
  const query = taxYear === undefined ? '' : `?taxYear=${taxYear}`
  const response = await apiFetch(`/documents/export${query}`)
  if (!response.ok) await throwApiError(response, 'Failed to export documents')
  await downloadCsvBlob(await response.blob(), taxYear === undefined ? 'tax-vault-all-tax-years.zip' : `tax-vault-${taxYear}.zip`)
}

export async function downloadSelectedDocumentArchive(ids: number[]): Promise<void> {
  const response = await apiFetch('/documents/export-selected', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  })
  if (!response.ok) await throwApiError(response, 'Failed to export selected documents')
  await downloadCsvBlob(await response.blob(), 'tax-vault-selected.zip')
}

export async function deleteDocument(id: number): Promise<void> {
  await requestVoid(`/documents/${id}`, {
    method: 'DELETE',
    errorMessage: 'Failed to delete document',
  })
  invalidateDocumentDerivedData()
}

export async function downloadDocument(id: number, fileName: string): Promise<void> {
  const { blob, fileName: responseFileName } = await getDocumentContent(id, fileName)
  await downloadCsvBlob(blob, responseFileName)
}

export interface DocumentContent {
  blob: Blob
  fileName: string
  contentType: string
}

export async function getDocumentContent(id: number, fileName: string): Promise<DocumentContent> {
  const response = await apiFetch(getDocumentContentUrl(id))
  if (!response.ok) await throwApiError(response, 'Failed to download document')
  const blob = await response.blob()
  const contentDisposition = response.headers.get('content-disposition')
  const encodedName = contentDisposition?.match(/filename\*=UTF-8''([^;]+)/i)?.[1]
  const quotedName = contentDisposition?.match(/filename="([^"]+)"/i)?.[1]
  const resolvedName = encodedName
    ? decodeURIComponent(encodedName)
    : quotedName || fileName
  return {
    blob,
    fileName: resolvedName,
    contentType: response.headers.get('content-type') || blob.type || 'application/octet-stream',
  }
}
