import {
  invalidateCacheKey,
  invalidateCachePrefix,
  invalidateRevalidationPrefix,
} from './client'
import type { DocumentSort } from '../documentOrdering'

export const DOCUMENT_CACHE_KEYS = {
  constraints: 'documents:constraints',
  retention: 'documents:retention',
  overviewPrefix: 'documents:overview:',
  overview: (taxYear?: number) => `documents:overview:${taxYear ?? 'latest'}`,
  listPrefix: 'documents:list:',
  reliefCategoriesPrefix: 'documents:relief-categories:',
  reliefCategories: (taxYear: number) => `documents:relief-categories:${taxYear}`,
} as const

export const DOCUMENT_CACHE_TTL = {
  constraints: 60 * 60_000,
  derived: 30_000,
  list: 15_000,
  reference: 60 * 60_000,
} as const

export function documentListCacheKey(
  taxYear: number | undefined,
  transactionId: string | undefined,
  skip: number,
  take: number,
  reliefCategories?: string[],
  sort: DocumentSort = 'uploaded-desc',
  amountStatus?: string,
): string {
  return DOCUMENT_CACHE_KEYS.listPrefix + JSON.stringify([
    taxYear ?? 'all',
    transactionId ?? 'none',
    skip,
    take,
    // Sorted so selection order never changes the cache key for the same set of categories.
    [...(reliefCategories ?? [])].sort(),
    sort,
    amountStatus ?? 'any',
  ])
}

let revision = 0
/** Goes up whenever documents may have changed, for a copy kept somewhere else to compare itself with. */
export const documentDataRevision = (): number => revision

export function invalidateDocumentDerivedData(): void {
  revision += 1
  invalidateCachePrefix(DOCUMENT_CACHE_KEYS.listPrefix)
  invalidateCachePrefix(DOCUMENT_CACHE_KEYS.overviewPrefix)
  invalidateCacheKey(DOCUMENT_CACHE_KEYS.retention)
  for (const prefix of ['/documents?', '/documents/overview', '/documents/retention']) {
    invalidateRevalidationPrefix(prefix)
  }
}

export function invalidateDocumentReliefCategoryData(): void {
  invalidateDocumentDerivedData()
  invalidateCachePrefix(DOCUMENT_CACHE_KEYS.reliefCategoriesPrefix)
  invalidateRevalidationPrefix('/documents/relief-categories')
}

export function invalidateAllDocumentCaches(): void {
  revision += 1
  invalidateCachePrefix('documents:')
  invalidateRevalidationPrefix('/documents')
}
