import { AlertTriangle, ChevronRight } from 'lucide-react'
import type { DocumentRetentionReview, RetentionTaxYearSummary } from '../../types'
import {
  describeKeepUntil,
  groupRetentionReview,
  hasRetentionNotice,
  retentionNoticeHeading,
} from '../../lib/documentRetention'
import { formatBytes, formatDate } from './view/formatters'
import { Button } from '../ui/Button'
import { NoticeCard } from '../ui/NoticeCard'

/** Shown inline before the rest go behind a disclosure, so eight years cannot dominate a screen. */
const INLINE_YEAR_LIMIT = 3

interface VaultRetentionNoticeProps {
  review: DocumentRetentionReview
  /** A jump into the Vault. Omitted on the Vault page itself, which is already there. */
  onOpenVault?: () => void
  /** On the Vault page: what can be done about a year that is past its date. */
  cleanUp?: RetentionCleanUpActions
}

export interface RetentionCleanUpActions {
  onReviewYear: (taxYear: number) => void
  onDownloadYear: (taxYear: number) => void
  /** Opens the confirmation; nothing is deleted from here. */
  onDeleteYear: (taxYear: number) => void
  downloadingYear: number | null
  disabled: boolean
}

/**
 * Today and the Vault surface tax-document retention as an advisory exception only.
 * Nothing is automatically pruned; the user decides what stays and what goes.
 */
export function VaultRetentionNotice({ review, onOpenVault, cleanUp }: VaultRetentionNoticeProps) {
  // Nothing to say means nothing on screen: a notice whose whole message is "all is well" costs a
  // scroll on every visit and teaches the eye to skip the region a real alert lands in.
  if (!hasRetentionNotice(review)) return null

  const groups = groupRetentionReview(review)
  const ordered = [...groups.past, ...groups.approaching]
  const inline = ordered.slice(0, INLINE_YEAR_LIMIT)
  const rest = ordered.slice(INLINE_YEAR_LIMIT)

  return (
    <NoticeCard
      tone="attention"
      icon={<AlertTriangle />}
      titleId="vault-retention-notice-heading"
      title={retentionNoticeHeading(groups)}
      description={<>Tax records are worth keeping for {review.keepYears} years after their tax year ends.</>}
      actions={onOpenVault && (
        <Button variant="secondary" size="sm" type="button" onClick={onOpenVault}>
          Review in the Vault
          <ChevronRight className="size-3.5" aria-hidden="true" />
        </Button>
      )}
    >
      <ul className="divide-y divide-foreground/10 rounded-control inset-group px-3">
        {inline.map(year => <RetentionYearRow key={year.taxYear} year={year} cleanUp={cleanUp} />)}
      </ul>
      {rest.length > 0 && (
        <details className="mt-2">
          <summary className="cursor-pointer text-label font-medium text-accent-ink">
            Show all {ordered.length} years
          </summary>
          <ul className="mt-2 divide-y divide-foreground/10 rounded-control inset-group px-3">
            {rest.map(year => <RetentionYearRow key={year.taxYear} year={year} cleanUp={cleanUp} />)}
          </ul>
        </details>
      )}

      <p className="mt-3 text-caption font-medium text-muted-foreground">
        Nothing is ever deleted for you. Delete them yourself once you are sure you no longer need them.
      </p>
    </NoticeCard>
  )
}

function RetentionYearRow({ year, cleanUp }: { year: RetentionTaxYearSummary; cleanUp?: RetentionCleanUpActions }) {
  const isPast = year.daysUntilKeepUntil < 0
  return (
    <li className="py-2 text-caption text-muted-foreground">
      <span className="font-semibold text-foreground tabular-nums">{year.taxYear}</span>
      {' — '}
      {year.documentCount} file{year.documentCount === 1 ? '' : 's'}, {formatBytes(year.totalBytes)}.{' '}
      {isPast ? 'You only needed to keep these until' : 'Keep these until'} {formatDate(year.keepUntil)}
      {' '}({describeKeepUntil(year.daysUntilKeepUntil)}).
      {isPast && cleanUp && (
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <Button variant="secondary" size="sm" type="button" disabled={cleanUp.disabled} onClick={() => cleanUp.onReviewYear(year.taxYear)} aria-label={`Look through ${year.taxYear}`}>Look through</Button>
          <Button variant="secondary" size="sm" type="button" disabled={cleanUp.disabled || cleanUp.downloadingYear !== null} loading={cleanUp.downloadingYear === year.taxYear} onClick={() => cleanUp.onDownloadYear(year.taxYear)} aria-label={`Download ${year.taxYear} as a ZIP`}>Download</Button>
          <Button variant="tertiary" size="sm" type="button" disabled={cleanUp.disabled} onClick={() => cleanUp.onDeleteYear(year.taxYear)} className="text-destructive hover:text-destructive" aria-label={`Delete all ${year.taxYear} documents`}>Delete…</Button>
        </div>
      )}
    </li>
  )
}
