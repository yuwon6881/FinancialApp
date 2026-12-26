export interface VaultDocument {
  id: number
  originalFileName: string
  contentType: string
  sizeBytes: number
  taxYear: number
  reliefCategory?: string | null
  amount?: number | null
  amountCurrency: 'MYR' | 'OTHER'
  amountStatus: 'Pending' | 'NeedsReview' | 'Confirmed' | 'NotFound' | 'Failed' | 'Unavailable'
  amountConfidence?: number | null
  amountExtractionMessage?: string | null
  transactionId?: string | null
  uploadedAt: string
  retentionUntil: string
  isPendingSync?: boolean
  isPendingDelete?: boolean
}

export interface DocumentVaultUsage {
  totalBytes: number
  documentCount: number
  // Echoed from the server's DocumentVault:MaxTotalBytesPerUser so the usage meter
  // reports the real quota instead of assuming one.
  quotaBytes: number
}

export interface DocumentVaultConstraints {
  maxDocumentBytes: number
  maxBulkDocuments: number
  maxTotalBytesPerUser: number
  acceptedUploadTypes?: string[]
}

export interface TaxReliefCategoryDefinition {
  id: string
  name: string
  limit: number
  isInherited?: boolean
  /** The earlier year an inherited limit comes from. Absent from servers that predate it. */
  inheritedFromYear?: number | null
  /** Set only on a relief that is being put back: the shared cap it counted towards. */
  sharedCapId?: string
  isPendingSync?: boolean
  isPendingDelete?: boolean
  pendingSyncOperationId?: string
}

/** One limit that several reliefs of a tax year count towards together, on top of their own limits. */
export interface TaxReliefSharedCap {
  id: string
  name: string
  limit: number
  categoryIds: string[]
  isPendingSync?: boolean
  isPendingDelete?: boolean
  pendingSyncOperationId?: string
}

export interface TaxReliefCategorySummary extends TaxReliefCategoryDefinition {
  confirmedAmount: number
  pendingReviewAmount: number
  documentCount: number
  pendingReviewCount: number
  otherCurrencyDocumentCount?: number
}

export interface TaxYearReliefSummary {
  taxYear: number
  confirmedAmount: number
  pendingReviewAmount: number
  documentCount: number
  categories: TaxReliefCategorySummary[]
  /** Documents of this year in no category's row: unset, or under one no longer set up. */
  unassignedDocumentCount?: number
}

/**
 * One tax year's stored records measured against the date they stop being worth keeping.
 * `daysUntilKeepUntil` is negative once that date has passed, and is the only thing separating
 * records that can be cleared out now from ones still worth holding.
 */
export interface RetentionTaxYearSummary {
  taxYear: number
  documentCount: number
  totalBytes: number
  keepUntil: string
  daysUntilKeepUntil: number
}

/**
 * `noticeWindowDays` and `keepYears` are echoed by the server so no screen states the keep period
 * from its own copy of the number.
 */
export interface DocumentRetentionReview {
  taxYears: RetentionTaxYearSummary[]
  noticeWindowDays: number
  keepYears: number
}

export interface PendingVaultDocument {
  file: File
  taxYear: number
  reliefCategory: string
  amount?: number
  amountCurrency?: 'MYR' | 'OTHER'
  /** Names this one upload, so sending it again after a lost reply cannot file it twice. */
  uploadKey?: string
  /** Why the server would not take it. It stays on this device until the person changes it. */
  refusedReason?: string
}

export interface TransactionDocumentChanges {
  pending: PendingVaultDocument[]
  unlinkIds: number[]
  /**
   * Set when the form was opened on the changes already waiting for this transaction, so what it
   * hands back is all of them rather than more of them.
   */
  replacesStaged?: boolean
}
