import { useEffect, useId, useState } from 'react'
import { ChevronDown, Pencil, Sparkles } from 'lucide-react'
import type { TaxReliefCategoryDefinition, TaxReliefCategorySummary, TaxYearReliefSummary } from '../../../types'
import { Button } from '../../ui/Button'
import { CollapsibleBody } from '../../ui/CollapsibleBody'
import { useAppPrefs } from '../../../contexts/AppContext'
import { cn, formatCurrencyVal, SENSITIVE_AMOUNT_MASK } from '../../../lib/utils'
import { orderTaxReliefCategories } from '../../../lib/taxReliefOrdering'
import { totalTaxRelief } from '../../../lib/taxReliefTotals'
import { TAX_YEAR_LOOKBACK } from '../../../lib/documentUploadTypes'
import { financialDate } from '../../../lib/financialDate'
import { TaxReliefLimitsSheet, type TaxReliefEditing } from './TaxReliefLimitsSheet'
import { TaxReliefRows } from './TaxReliefRows'
import { Meter } from '../../ui/Meter'
import { Skeleton } from '../../ui/Skeleton'
import { panelClass } from '../../ui/panelStyles'

interface TaxReliefOverviewProps extends TaxReliefEditing {
  currentYear?: number
  /** The last year the server lets limits be set up for: next year, so its figures can be ready early. */
  maxConfigurableYear?: number
  summary: TaxYearReliefSummary | null
  categories: TaxReliefCategoryDefinition[]
  taxYear?: number
  currency: string
  isLoading: boolean
  /** Whether the reliefs behind the line are showing. The page keeps this, so it outlives a change of year. */
  isOpen: boolean
  onToggle: () => void
  /** Amounts read by AI in this tax year that still need a look. */
  reviewCount?: number
  onReview?: () => void
  /** The relief categories the document list is currently narrowed to, marked on their rows. */
  selectedReliefCategories?: string[]
  /** Narrows the document list to one category and brings it into view (the row's "n docs" link). */
  onShowReliefDocuments: (categoryId: string) => void
}

function blockedDeleteReason(summary: TaxReliefCategorySummary | undefined): string | null {
  if (!summary || !summary.documentCount) return null
  const count = summary.documentCount
  const otherCount = summary.otherCurrencyDocumentCount ?? 0
  const otherNote = otherCount > 0
    ? ` (${otherCount} in other ${otherCount === 1 ? 'currency' : 'currencies'})`
    : ''
  return count === 1
    ? `Move the 1 document${otherNote} filed under this category to another one before deleting it.`
    : `Move the ${count} documents${otherNote} filed under this category to another one before deleting it.`
}

function zeroSummary(category: TaxReliefCategoryDefinition): TaxReliefCategorySummary {
  return {
    ...category,
    confirmedAmount: 0,
    pendingReviewAmount: 0,
    documentCount: 0,
    pendingReviewCount: 0,
    otherCurrencyDocumentCount: 0,
  }
}

/**
 * Tax relief as one line above the documents: what is claimed out of the year's limits. It opens in
 * place to every relief, its limit and its documents.
 */
export function TaxReliefOverview({
  currentYear = Number(financialDate().slice(0, 4)),
  maxConfigurableYear = currentYear,
  summary,
  categories,
  taxYear,
  isLoading,
  isOpen,
  onToggle,
  reviewCount = 0,
  onReview,
  selectedReliefCategories = [],
  onShowReliefDocuments,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  sharedCaps,
  onSaveSharedCap,
  onDeleteSharedCap,
  activeSyncIds = [],
  deletingId: activeDeletingId,
}: TaxReliefOverviewProps) {
  const currency = 'MYR'
  const { hideSensitive } = useAppPrefs()
  const [editorOpen, setEditorOpen] = useState(false)
  const summaryId = useId()
  const detailsId = useId()

  useEffect(() => {
    if (!hideSensitive) return
    setEditorOpen(false)
  }, [hideSensitive])

  const selectedYear = summary?.taxYear ?? taxYear

  const isEditableTaxYear = selectedYear !== undefined
    && selectedYear <= maxConfigurableYear
    && selectedYear >= currentYear - TAX_YEAR_LOOKBACK
  const notEditableMessage = `Only tax years ${currentYear - TAX_YEAR_LOOKBACK} to ${maxConfigurableYear} can be edited.`
  const isUpcomingYear = selectedYear !== undefined && selectedYear > currentYear
  const summaryByCategory = new Map((summary?.categories ?? []).map(category => [category.id, category]))
  const trackerCategories = categories.map(category => ({
    ...zeroSummary(category),
    ...summaryByCategory.get(category.id),
    ...category,
  }))
  const totals = totalTaxRelief(orderTaxReliefCategories(trackerCategories), sharedCaps ?? [])
  const money = (value: number) => hideSensitive ? SENSITIVE_AMOUNT_MASK : formatCurrencyVal(value, currency)
  const { limit: totalLimit, claimed: totalClaimed } = totals

  // A refresh keeps the figures already on screen; only a year with nothing to show yet is drawn unfilled.
  const isUnfilled = isLoading && !summary
  const title = selectedYear ? `${selectedYear} tax relief` : 'Tax relief'
  const manageLimits = selectedYear !== undefined && (
    <Button variant="secondary" size="sm" type="button" disabled={hideSensitive || (isLoading && categories.length === 0)} onClick={() => setEditorOpen(true)} className="shrink-0">
      {isEditableTaxYear && <Pencil className="size-3.5" aria-hidden="true" />}
      {isEditableTaxYear ? 'Manage limits' : 'View limits'}
    </Button>
  )

  return (
    <section className={cn(panelClass, '@container overflow-clip p-0')} aria-labelledby="tax-relief-overview">
      {!isUnfilled && trackerCategories.length === 0 ? (
        // Nothing to open yet, so the line carries the one step that starts it.
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
          <div className="min-w-0 flex-[1_1_12rem]">
            <h2 id="tax-relief-overview" className="text-body font-semibold text-foreground">{title}</h2>
            <p className="mt-0.5 text-caption text-muted-foreground">Add the reliefs you claim and their limits.</p>
          </div>
          <div className="ml-auto">{manageLimits}</div>
        </div>
      ) : (
        <>
          <div className="relative px-4 py-3 transition-colors has-[>button:hover]:bg-surface-2/60 sm:px-5">
            <Button
              variant="tertiary"
              type="button"
              onClick={onToggle}
              aria-expanded={isOpen}
              aria-controls={detailsId}
              aria-label={`Details for ${title}`}
              aria-describedby={summaryId}
              className="absolute inset-0 z-0 size-full min-h-0 rounded-none p-0 hover:bg-transparent focus-visible:-outline-offset-2"
            />
            <div id={summaryId} className="pointer-events-none relative flex min-h-11 items-center gap-3 lg:min-h-9">
              <div className="min-w-0 flex-1 @2xl:flex @2xl:items-center @2xl:gap-5">
                <h2 id="tax-relief-overview" className="text-body font-semibold text-foreground @2xl:shrink-0">{title}</h2>
                {isUnfilled ? <Skeleton className="mt-1.5 h-3.5 w-52 max-w-full @2xl:order-3 @2xl:mt-0" /> : (
                  <p className="mt-0.5 text-label text-muted-foreground tabular-nums @2xl:order-3 @2xl:mt-0 @2xl:shrink-0">
                    {summary && totalLimit > 0
                      ? <><span className="font-semibold text-foreground">{money(totalClaimed)}</span> of {money(totalLimit)} claimed</>
                      : `${categories.length} relief${categories.length === 1 ? '' : 's'} set up`}
                  </p>
                )}
                {isUnfilled
                  ? <Skeleton className="mt-2 h-1.5 w-full rounded-full @2xl:mt-0 @2xl:w-auto @2xl:flex-1" />
                  : summary && totalLimit > 0 && (
                    <Meter
                      size="sm"
                      className="mt-2 @2xl:mt-0 @2xl:w-auto @2xl:flex-1"
                      percent={Math.min(100, totalClaimed / totalLimit * 100)}
                      tone="bg-primary"
                      valueHidden={hideSensitive}
                      label={hideSensitive ? 'Tax relief claimed, hidden' : 'Tax relief claimed'}
                    />
                  )}
              </div>
              <ChevronDown aria-hidden="true" className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-(--duration-enter) ease-fluid', isOpen && 'rotate-180')} />
            </div>
          </div>

          <CollapsibleBody id={detailsId} open={isOpen} lazy>
            <div className="border-t border-border/60 px-4 py-3 sm:px-5" aria-busy={isLoading}>
              <div className="flex items-center justify-between gap-3">
                <p className="min-w-0 text-caption text-muted-foreground">
                  {isUnfilled ? 'Loading reliefs…' : <>{categories.length} relief{categories.length === 1 ? '' : 's'}
                  {summary && summary.pendingReviewAmount > 0 && <> · <span className="whitespace-nowrap text-amber-700 dark:text-amber-300">{money(summary.pendingReviewAmount)} to review</span></>}</>}
                </p>
                {manageLimits}
              </div>
              {isUpcomingYear && (
                <p className="mt-1 text-caption text-muted-foreground">You can set these limits up now. Documents can be filed for {selectedYear} once the year begins.</p>
              )}
              {categories.some(category => category.isInherited) && (
                <p className="mt-1 text-caption text-muted-foreground">These limits are carried forward from an earlier year. Check them for {selectedYear}.</p>
              )}
              <TaxReliefRows
                categories={totals.ungrouped}
                groups={totals.groups}
                isLoading={isUnfilled}
                currency={currency}
                hideSensitive={hideSensitive}
                money={money}
                selectedIds={selectedReliefCategories}
                onShowDocuments={onShowReliefDocuments}
              />
              {Boolean(summary?.unassignedDocumentCount) && (
                <p className="mt-2 text-caption font-medium text-amber-700 dark:text-amber-300">
                  {summary!.unassignedDocumentCount} document{summary!.unassignedDocumentCount === 1 ? ' has' : 's have'} no relief set up for {selectedYear}, so {summary!.unassignedDocumentCount === 1 ? 'its amount is' : 'their amounts are'} not counted here.
                </p>
              )}
              <p className="mt-2 text-caption text-muted-foreground">Tracking aid only; tax rules may also apply.</p>
            </div>
          </CollapsibleBody>
        </>
      )}

      {/* Amounts read by AI belong to the relief they would add to, so they wait here. */}
      {reviewCount > 0 && !hideSensitive && (
        <div className="flex items-center gap-3 border-t border-border/60 px-4 py-2.5 sm:px-5">
          <Sparkles className="size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h3 className="text-label font-medium text-foreground">{reviewCount} amount{reviewCount === 1 ? '' : 's'} to check</h3>
            <p className="text-caption text-muted-foreground">
              Read by AI from your {selectedYear} receipts<span className="hidden sm:inline">. {reviewCount === 1 ? 'It counts' : 'They count'} towards your relief once you confirm.</span>
            </p>
          </div>
          <Button variant="secondary" size="sm" type="button" className="shrink-0" onClick={onReview}>Review</Button>
        </div>
      )}

      {selectedYear !== undefined && editorOpen && (
        <TaxReliefLimitsSheet
          onClose={() => setEditorOpen(false)}
          selectedYear={selectedYear}
          readOnlyReason={isEditableTaxYear ? null : notEditableMessage}
          categories={categories}
          deleteBlockedById={new Map(categories.map(category => [category.id, blockedDeleteReason(summaryByCategory.get(category.id))]))}
          totalLimit={totalLimit}
          currency={currency}
          money={money}
          onAddCategory={onAddCategory}
          onUpdateCategory={onUpdateCategory}
          onDeleteCategory={onDeleteCategory}
          sharedCaps={sharedCaps}
          onSaveSharedCap={onSaveSharedCap}
          onDeleteSharedCap={onDeleteSharedCap}
          activeSyncIds={activeSyncIds}
          deletingId={activeDeletingId}
        />
      )}
    </section>
  )
}
