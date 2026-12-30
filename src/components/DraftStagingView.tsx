import { useEffect, useMemo, useRef, useState } from 'react'
import { Reorder } from 'framer-motion'
import { AlertTriangle, CheckCircle2, FileText, Paperclip, Plus } from 'lucide-react'
import type { DraftTransaction, TransactionCategory, TransactionDocumentChanges } from '../types'
import { cn, formatCurrencyVal } from '../lib/utils'
import { getErrorMessage } from '../lib/errors'
import { getDraftTransactionIssues } from '../lib/draftTransactionValidation'
import { balancesBeforeDraft, describeDraftShortfall, reviewDraftBuckets, totalDrafts } from '../lib/draftQueue'
import { draftDuplicateNotice } from '../lib/draftDuplicates'
import { getCurrentCycleEndDate } from '../lib/cycle'
import { useFinancialToday } from '../lib/useFinancialToday'
import { useSessionSafeDraftIds } from '../lib/sessionSafeDrafts'
import type { SensitivePreferenceStatus } from '../app/useAppPreferences'
import { useHighlightedElement } from './ui/useHighlightedElement'
import {
  TransactionFormSheet,
  type TransactionFormSheetProps,
  type TransactionFormSheetRef,
} from './ledger/TransactionFormSheet'
import { AlertBanner } from './ui/AlertBanner'
import { Button } from './ui/Button'
import { PageHeader } from './ui/PageHeader'
import { InfoHint } from './ui/InfoHint'
import { SensitiveMask } from './ui/SensitiveAmount'
import { DraftQueueCard } from './drafts/DraftQueueCard'
import { DraftReorderItem } from './drafts/DraftReorderItem'
import { EmptyState } from './ui/EmptyState'
import { StickyActionBar } from './ui/StickyActionBar'
import { panelClass } from './ui/panelStyles'

type EditorProps = Omit<TransactionFormSheetProps,
  | 'categories'
  | 'currency'
  | 'hideSensitive'
  | 'sensitivePreferenceStatus'
  | 'onAddTransaction'
  | 'onUpdateTransaction'
  | 'onUpdateDraftTransaction'
  | 'onLoadDraftDocumentChanges'
>

interface DraftStagingViewProps {
  draftTransactions: DraftTransaction[]
  onUpdateDraftTransaction: (id: string, updated: Omit<DraftTransaction, 'id'>, documentChanges: TransactionDocumentChanges) => Promise<void> | void
  onLoadDraftDocumentChanges: (id: string) => Promise<TransactionDocumentChanges>
  onDeleteDraftTransaction: (id: string) => void
  onReorderDraftTransactions: (drafts: DraftTransaction[]) => void
  onSyncDraftBatch: () => Promise<void> | void
  categories: TransactionCategory[]
  hideSensitive: boolean
  sensitivePreferenceStatus?: SensitivePreferenceStatus
  currency?: string
  onCancel: () => void
  onAddAnother?: () => void
  editorProps: EditorProps
  highlightedDraftId?: string | null
  onClearHighlightedDraft?: () => void
}

const RECORDING_ORDER = 'The top draft records first. In the Ledger’s default newest-first view, same-day drafts appear in reverse order.'
const CONFIRM_COMMITMENT_MOVE = 'This takes money set aside for commitments. Open it and tick Move it anyway, or move less.'

export function DraftStagingView({
  draftTransactions, highlightedDraftId = null, onClearHighlightedDraft,
  onUpdateDraftTransaction, onLoadDraftDocumentChanges, onDeleteDraftTransaction,
  onReorderDraftTransactions, onSyncDraftBatch, categories, hideSensitive, sensitivePreferenceStatus,
  currency = 'USD', onCancel, onAddAnother, editorProps,
}: DraftStagingViewProps) {
  const formRef = useRef<TransactionFormSheetRef>(null)
  const [documentCounts, setDocumentCounts] = useState<Record<string, number>>({})
  const [documentLoadError, setDocumentLoadError] = useState<string | null>(null)
  const [attachmentRevision, setAttachmentRevision] = useState(0)
  const [attachmentsLoading, setAttachmentsLoading] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const sessionSafeDraftIds = useSessionSafeDraftIds()
  const canEditDraft = (id: string) => !hideSensitive || sessionSafeDraftIds.has(id)

  const [openDraftId, setOpenDraftId] = useState<string | null>(null)
  const { accounts, transactions, cycleDay, ledgerSummaries, savingsGoals, reservedBills, activeRecurringPayments } = editorProps
  const { essentialsAlloc, growthAlloc, stabilityAlloc, rewardsAlloc, stabilityTarget } = editorProps
  const cycleEnd = getCurrentCycleEndDate(cycleDay, useFinancialToday())

  // An Ask AI salary has no split yet; the plan's shares stand in for it so it can pay for the rest.
  const countedDrafts = useMemo(() => {
    const plan = `IncomeSplit:${[essentialsAlloc, growthAlloc, stabilityAlloc, rewardsAlloc].map(share => share * 100).join(',')}`
    return draftTransactions.map(draft => draft.ledgerCategory === 'Income' ? { ...draft, ledgerCategory: plan } : draft)
  }, [draftTransactions, essentialsAlloc, growthAlloc, rewardsAlloc, stabilityAlloc])
  const bucketReviews = useMemo(() => reviewDraftBuckets(countedDrafts, {
    categories: ledgerSummaries, savingsGoals, reservedBills, activeRecurringPayments, targetStabilityFund: stabilityTarget, cycleEnd,
  }), [activeRecurringPayments, countedDrafts, cycleEnd, ledgerSummaries, reservedBills, savingsGoals, stabilityTarget])
  // The open draft starts from what the others leave, so the form and the queue never disagree.
  const openDraftSummaries = useMemo(() => ledgerSummaries && openDraftId
    ? balancesBeforeDraft(countedDrafts, openDraftId, ledgerSummaries, cycleEnd)
    : ledgerSummaries, [countedDrafts, cycleEnd, ledgerSummaries, openDraftId])

  const issuesById = useMemo(() => new Map(draftTransactions.map(draft => [draft.id, [
    ...getDraftTransactionIssues(draft, categories, accounts),
    ...(bucketReviews.get(draft.id)?.needsConfirmation ? [CONFIRM_COMMITMENT_MOVE] : []),
  ]])), [accounts, bucketReviews, categories, draftTransactions])
  const actionableDrafts = hideSensitive
    ? draftTransactions.filter(draft => canEditDraft(draft.id))
    : draftTransactions
  const firstInvalidDraft = actionableDrafts.find(draft => (issuesById.get(draft.id)?.length ?? 0) > 0)
  const invalidCount = draftTransactions.filter(draft => (issuesById.get(draft.id)?.length ?? 0) > 0).length
  const primaryBlockedByPrivacy = hideSensitive && draftTransactions.length > 0 && (
    actionableDrafts.length === 0 || (invalidCount > 0 && !firstInvalidDraft)
  )
  const totals = useMemo(() => totalDrafts(draftTransactions), [draftTransactions])
  const money = (value: number) => formatCurrencyVal(value, currency)
  const attachmentCount = useMemo(() => Object.values(documentCounts).reduce((sum, count) => sum + count, 0), [documentCounts])

  const draftIdsKey = useMemo(
    () => draftTransactions.map(draft => draft.id).sort().join(','),
    [draftTransactions],
  )

  useEffect(() => {
    if (draftTransactions.length === 0) {
      setDocumentCounts({})
      setDocumentLoadError(null)
      setAttachmentsLoading(false)
      return
    }
    let active = true
    setDocumentLoadError(null)
    setAttachmentsLoading(true)
    void Promise.all(draftTransactions.map(async draft => {
      const changes = await onLoadDraftDocumentChanges(draft.id)
      return [draft.id, changes.pending.length] as const
    })).then(entries => {
      if (active) setDocumentCounts(Object.fromEntries(entries))
    }).catch(() => {
      if (active) setDocumentLoadError('Draft attachments could not be checked. Retry before adding these transactions.')
    }).finally(() => {
      if (active) setAttachmentsLoading(false)
    })
    return () => { active = false }
  }, [attachmentRevision, draftIdsKey, onLoadDraftDocumentChanges])

  useHighlightedElement(highlightedDraftId ? `draft-row-${highlightedDraftId}` : null, onClearHighlightedDraft)

  const openDraft = (draft: DraftTransaction) => {
    setOpenDraftId(draft.id)
    void formRef.current?.handleStartDraft(draft).catch(() => setDocumentLoadError('This draft’s attachments could not be opened. Please retry.'))
  }

  const handleUpdateDraft = async (
    id: string,
    updated: Omit<DraftTransaction, 'id'>,
    documentChanges: TransactionDocumentChanges,
  ) => {
    await onUpdateDraftTransaction(id, updated, documentChanges)
    setDocumentCounts(prev => ({ ...prev, [id]: documentChanges.pending.length }))
  }

  const handlePrimaryAction = async () => {
    if (firstInvalidDraft) { if (canEditDraft(firstInvalidDraft.id)) openDraft(firstInvalidDraft); return }
    if (actionableDrafts.length === 0) return
    if (documentLoadError || isSubmitting) return
    setSubmitError(null)
    setIsSubmitting(true)
    try {
      await onSyncDraftBatch()
    } catch (error) {
      setSubmitError(getErrorMessage(error, 'Could not add these drafts to the Ledger. Please try again.'))
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleReorderDrafts = (reordered: DraftTransaction[]) => {
    if (hideSensitive && draftTransactions.some(draft => !canEditDraft(draft.id)
      && reordered.findIndex(item => item.id === draft.id) !== draftTransactions.findIndex(item => item.id === draft.id))) return
    onReorderDraftTransactions(reordered)
  }

  const moveDraft = (draftId: string, direction: -1 | 1) => {
    const sourceIndex = draftTransactions.findIndex(draft => draft.id === draftId)
    const targetIndex = sourceIndex + direction
    if (sourceIndex < 0 || targetIndex < 0 || targetIndex >= draftTransactions.length) return
    if (!canEditDraft(draftTransactions[sourceIndex].id) || !canEditDraft(draftTransactions[targetIndex].id)) return
    const reordered = [...draftTransactions]
    const [moved] = reordered.splice(sourceIndex, 1)
    if (!moved) return
    reordered.splice(targetIndex, 0, moved)
    handleReorderDrafts(reordered)
  }

  const shortfallOf = (id: string) => {
    const warning = hideSensitive ? undefined : bucketReviews.get(id)?.warning
    return warning ? describeDraftShortfall(warning, money) : null
  }

  // One draft says everything on its own card. A total, an order and a summary only help a queue.
  const isQueue = draftTransactions.length > 1
  const actionMessage = primaryBlockedByPrivacy
    ? 'Reveal sensitive data first'
    : invalidCount > 0
      ? `${invalidCount} ${invalidCount === 1 ? 'needs' : 'need'} review`
      : 'Ready to add'

  return (
    <section className="max-w-5xl space-y-4 sm:space-y-5" aria-labelledby="draft-transactions-title">
      <PageHeader
        titleId="draft-transactions-title"
        title={<span data-page-title-text="draft-transactions" className="inline-block whitespace-nowrap">Review drafts</span>}
        titleActionsAtEnd
        titleActions={onAddAnother && draftTransactions.length > 0 && (
          <Button variant="secondary" onClick={onAddAnother} size="sm">
            <Plus className="size-4" aria-hidden="true" />
            Add draft
          </Button>
        )}
        description={isQueue && (
          <p className="flex flex-wrap items-center gap-1">
            {draftTransactions.length} drafts, recorded from the top down
            <InfoHint text={RECORDING_ORDER} label="draft recording order" align="left" />
            <span className="sr-only">{RECORDING_ORDER}</span>
          </p>
        )}
      />

      {draftTransactions.length === 0 ? (
        <EmptyState
          icon={<FileText className="size-5" aria-hidden="true" />}
          title="Your draft queue is clear"
          actions={<>
            <Button variant="secondary" onClick={onCancel}>Back to Ledger</Button>
            {onAddAnother && <Button onClick={onAddAnother}>Post Transaction</Button>}
          </>}
        />
      ) : (
        <>
          {isQueue && (
            <section
              className={cn(panelClass, 'flex flex-wrap items-center gap-x-5 gap-y-2 px-4 py-3.5 sm:px-5')}
              aria-label="Queue summary"
            >
              <dl className="mr-auto flex min-w-0 flex-wrap gap-x-6 gap-y-2">
                {([['Money out', totals.moneyOut], ['Money in', totals.moneyIn], ['Moved', totals.moved]] as const)
                  .filter(([, value]) => value > 0)
                  .map(([label, value]) => (
                    <div key={label} className="min-w-0">
                      <dt className="text-label text-muted-foreground">{label}</dt>
                      <dd className="truncate text-title text-foreground tabular-nums">
                        {hideSensitive ? <SensitiveMask /> : money(value)}
                      </dd>
                    </div>
                  ))}
              </dl>
              <span className={cn('inline-flex items-center gap-1.5 text-label font-medium', invalidCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300')}>
                {invalidCount > 0
                  ? <AlertTriangle className="size-3.5" aria-hidden="true" />
                  : <CheckCircle2 className="size-3.5" aria-hidden="true" />}
                {invalidCount > 0 ? `${invalidCount} ${invalidCount === 1 ? 'needs' : 'need'} review` : 'All ready'}
              </span>
              <span className={cn('inline-flex items-center gap-1.5 text-label', documentLoadError ? 'text-destructive' : 'text-muted-foreground')}>
                <Paperclip className="size-3.5" aria-hidden="true" />
                {attachmentsLoading
                  ? 'Checking attachments…'
                  : documentLoadError
                    ? 'Attachment check failed'
                    : attachmentCount === 0
                      ? 'No attachments'
                      : `${attachmentCount} attachment${attachmentCount === 1 ? '' : 's'}`}
              </span>
            </section>
          )}

          {submitError && <AlertBanner variant="error">{submitError}</AlertBanner>}
          {documentLoadError && <div className="flex flex-col gap-3 rounded-control bg-destructive/10 px-4 py-3 text-body text-destructive sm:flex-row sm:items-center sm:justify-between" role="alert"><span>{documentLoadError}</span><Button variant="secondary" size="sm" onClick={() => setAttachmentRevision(revision => revision + 1)} className="shrink-0">Retry</Button></div>}

          <Reorder.Group axis="y" values={draftTransactions} onReorder={handleReorderDrafts} className="space-y-3" aria-label="Draft transaction recording order">
            {draftTransactions.map((draft, index) => (
              <DraftReorderItem key={draft.id} value={draft} position={index + 1} count={draftTransactions.length} disabled={!canEditDraft(draft.id)} onMove={direction => moveDraft(draft.id, direction)}>
                {grip => <DraftQueueCard draft={draft} grip={grip} issues={issuesById.get(draft.id) ?? []} shortfall={shortfallOf(draft.id)} duplicate={hideSensitive ? null : draftDuplicateNotice(draft, draftTransactions, transactions, activeRecurringPayments)} documentCount={documentCounts[draft.id] ?? 0} currency={currency} hideSensitive={hideSensitive} canEdit={canEditDraft(draft.id)} hint={index === 0} onEdit={() => openDraft(draft)} onDelete={() => { if (canEditDraft(draft.id)) onDeleteDraftTransaction(draft.id) }} />}
              </DraftReorderItem>
            ))}
          </Reorder.Group>

          {/* The page's one Review button. It opens the first draft that needs a look, or records them all. */}
          <StickyActionBar message={actionMessage}>
            <Button
              onClick={() => void handlePrimaryAction()}
              aria-label={firstInvalidDraft
                ? `Review ${firstInvalidDraft.description || 'draft'}`
                : primaryBlockedByPrivacy
                  ? 'Reveal sensitive data to add earlier drafts to Ledger'
                  : `Add ${actionableDrafts.length} draft${actionableDrafts.length === 1 ? '' : 's'} to Ledger`}
              disabled={primaryBlockedByPrivacy || Boolean(documentLoadError) || attachmentsLoading || isSubmitting}
              title={primaryBlockedByPrivacy
                ? firstInvalidDraft ? 'Reveal sensitive data to review earlier drafts' : 'Reveal sensitive data to add earlier drafts to the Ledger'
                : undefined}
              className="shrink-0 sm:min-w-44"
            >
              {invalidCount > 0 && (firstInvalidDraft || primaryBlockedByPrivacy) ? 'Review' : isSubmitting ? 'Adding…' : 'Add to Ledger'}
            </Button>
          </StickyActionBar>
        </>
      )}

      <TransactionFormSheet ref={formRef} {...editorProps} ledgerSummaries={openDraftSummaries} categories={categories} currency={currency} hideSensitive={hideSensitive} sensitivePreferenceStatus={sensitivePreferenceStatus} onAddTransaction={() => undefined} onUpdateDraftTransaction={handleUpdateDraft} onLoadDraftDocumentChanges={onLoadDraftDocumentChanges} />
    </section>
  )
}
