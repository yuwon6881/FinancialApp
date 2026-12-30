import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, Info, Paperclip, Pencil, Trash2 } from 'lucide-react'
import type { Transaction } from '../../types'
import { formatOccurrenceDate } from '../../lib/formatOccurrenceDate'
import { LedgerAllocationBadge } from '../ledger/LedgerAllocationBadge'
import { LedgerAmount } from '../ledger/LedgerRows'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { IconButton } from '../ui/IconButton'
import { SwipeableRow } from '../ui/SwipeableRow'

interface DraftQueueCardProps {
  draft: Transaction
  grip: ReactNode
  issues: string[]
  /** What recording this, with the drafts before it, leaves its bucket short of. */
  shortfall?: string | null
  /** The entry, bill or draft this may be a second copy of. */
  duplicate?: string | null
  documentCount: number
  currency: string
  hideSensitive: boolean
  canEdit?: boolean
  hint: boolean
  onEdit: () => void
  onDelete: () => void
}

export function DraftQueueCard({ draft, grip, issues, shortfall, duplicate, documentCount, currency, hideSensitive, canEdit, hint, onEdit, onDelete }: DraftQueueCardProps) {
  const isAccountMove = draft.ledgerCategory.toLowerCase() === 'accountmove'
  const isTransfer = draft.ledgerCategory.startsWith('Transfer:') || isAccountMove
  const needsReview = issues.length > 0
  const editDisabled = !(canEdit ?? !hideSensitive)
  const actionHint = 'Reveal sensitive data to edit earlier drafts'

  return (
    <SwipeableRow
      id={`draft-row-${draft.id}`}
      hint={hint}
      className={`rounded-panel border bg-card transition-colors ${needsReview ? 'border-amber-500/40' : 'border-border/70'}`}
      contentClassName="rounded-panel bg-card p-3 sm:p-4"
      actionsWidth={144}
      // On a phone the card itself opens the draft, as a row in Activity does.
      onTap={editDisabled ? undefined : onEdit}
      actionsLabel={`Actions for ${draft.description}`}
      actions={<>
        <Button variant="tertiary" onClick={onEdit} disabled={editDisabled} aria-label={`Edit ${draft.description}`} className="flex-1 flex-col gap-1 bg-surface-3 text-caption font-semibold text-foreground hover:bg-surface-3"><Pencil className="size-4" aria-hidden="true" />Edit</Button>
        <Button variant="tertiary" onClick={onDelete} disabled={editDisabled} aria-label={`Delete ${draft.description}`} className="flex-1 flex-col gap-1 bg-destructive text-caption font-semibold text-destructive-foreground hover:bg-destructive/90"><Trash2 className="size-4" aria-hidden="true" />Delete</Button>
      </>}
      desktopActions={false}
    >
      <div className="flex min-w-0 items-start gap-2.5 sm:gap-3">
        {grip}
        <CategoryIcon category={isTransfer ? 'Transfer' : draft.category} className="mt-0.5 hidden sm:inline-grid" />
        <div className="min-w-0 flex-1">
          <div className="flex min-h-9 min-w-0 items-center justify-between gap-2">
            <p className="min-w-0 flex-1 truncate text-body font-medium text-foreground" title={draft.description}>{draft.description}</p>
            <LedgerAmount transaction={draft} currency={currency} masked={hideSensitive} className="max-w-[45%] shrink-0 text-body font-semibold" />
            <div className="hidden shrink-0 items-center gap-1 sm:flex">
              <IconButton onClick={onEdit} disabled={editDisabled} label={`Edit ${draft.description}`} tooltip={editDisabled ? actionHint : 'Edit draft'} className="text-muted-foreground hover:text-foreground">
                <Pencil className="size-4" aria-hidden="true" />
              </IconButton>
              <IconButton onClick={onDelete} disabled={editDisabled} label={`Delete ${draft.description}`} tooltip={editDisabled ? actionHint : 'Delete draft'} className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive">
                <Trash2 className="size-4" aria-hidden="true" />
              </IconButton>
            </div>
          </div>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-caption text-muted-foreground">
            <Badge tone={needsReview ? 'warning' : 'success'}>
              {needsReview ? <AlertTriangle className="size-3" aria-hidden="true" /> : <CheckCircle2 className="size-3" aria-hidden="true" />}
              {needsReview ? 'Needs review' : 'Ready'}
            </Badge>
            <span className="shrink-0 tabular-nums">{formatOccurrenceDate(draft.date)}</span>
            {documentCount > 0 && <span className="inline-flex min-w-0 items-center gap-1"><Paperclip className="size-3 shrink-0" aria-hidden="true" /><span className="truncate">{documentCount} attachment{documentCount === 1 ? '' : 's'}</span></span>}
          </div>
          <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-1.5 text-caption">
            <LedgerAllocationBadge ledgerCategory={draft.ledgerCategory} transactionId={draft.id} compact />
            {!isTransfer && <span className="min-w-0 max-w-full truncate text-muted-foreground" title={draft.category}>{draft.category}</span>}
          </div>
          {(shortfall || duplicate) && (
            <ul className="mt-2 space-y-1 text-caption text-muted-foreground">
              {shortfall && (
                <li className="flex items-start gap-1.5">
                  <AlertTriangle className="mt-0.5 size-3 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="min-w-0 tabular-nums">{shortfall}</span>
                </li>
              )}
              {duplicate && (
                <li className="flex items-start gap-1.5">
                  <Info className="mt-0.5 size-3 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 [overflow-wrap:anywhere]">{duplicate}</span>
                </li>
              )}
            </ul>
          )}
        </div>
      </div>
      {needsReview && (
        <p className="mt-3 rounded-control bg-amber-500/10 p-3 text-label text-foreground">{issues.join(' ')}</p>
      )}
    </SwipeableRow>
  )
}
