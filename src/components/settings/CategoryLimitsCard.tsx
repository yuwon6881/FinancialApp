import React from 'react'
import { ChevronDown, Save } from 'lucide-react'
import type { CategoryBreakdown, CategoryLimitProgress, TransactionCategory } from '../../types'
import { isSpendingGuideCategory, isSystemCategoryName } from '../../lib/categoryFlow'
import { cn } from '../../lib/utils'
import { focusFirstInvalidField } from '../ui/formValidation'
import { Button } from '../ui/Button'
import { Badge } from '../ui/Badge'
import { panelClass } from '../ui/panelStyles'
import { useClientPagination } from '../ui/useClientPagination'
import { SETTINGS_LIST_PAGE_SIZE, SettingsListPagination } from './SettingsListPagination'
import { CategoryLimitRow } from './CategoryLimitRow'

interface CategoryLimitsCardProps {
  categories: TransactionCategory[]
  currency: string
  hideSensitive: boolean
  activeSyncId?: string | null
  activeSyncIds?: ReadonlyArray<string>
  onUpdate: (id: string, cycleLimit: number | null) => void
  last3CategoryBreakdown?: CategoryBreakdown[]
  last6CategoryBreakdown?: CategoryBreakdown[]
  /** The cycle's spend per category, for the "spent" figure and the meter on each row. */
  cycleSpend?: CategoryBreakdown[]
  /** The server's own reading of each limit this cycle, which also weighs pending bills. */
  limitProgress?: CategoryLimitProgress[]
}

const normalizedValue = (value: number | null | undefined) => value == null ? null : value.toFixed(2)

/**
 * Plan › Budget › Categories & limits: one row per spending category, reading as "how much of this
 * cycle's limit is used" -- the category, what it has spent, its limit and a meter. The amount is
 * edited in place: tapping the row opens its field, and switching a limit on opens it straight away.
 * Save appears with the changes and stays reachable while the list scrolls.
 */
export function CategoryLimitsCard({
  categories,
  currency,
  hideSensitive,
  activeSyncId,
  activeSyncIds,
  onUpdate,
  last3CategoryBreakdown = [],
  last6CategoryBreakdown = [],
  cycleSpend = [],
  limitProgress = [],
}: CategoryLimitsCardProps) {
  const spendingCategories = React.useMemo(
    () => categories.filter(category => !isSystemCategoryName(category.name) && isSpendingGuideCategory(category)),
    [categories],
  )
  const [drafts, setDrafts] = React.useState<Record<string, string | null>>({})
  const [errors, setErrors] = React.useState<Record<string, string>>({})
  const [expandedId, setExpandedId] = React.useState<string | null>(null)
  const dirtyIdsRef = React.useRef(new Set<string>())
  const sectionRef = React.useRef<HTMLElement>(null)
  const idPrefix = React.useId().replace(/:/g, '')

  const suggestedByCategory = React.useMemo(() => {
    const suggestions = new Map<string, number>()
    for (const item of last6CategoryBreakdown) suggestions.set(item.category, item.amount / 6)
    for (const item of last3CategoryBreakdown) suggestions.set(item.category, item.amount / 3)
    return suggestions
  }, [last3CategoryBreakdown, last6CategoryBreakdown])
  const spendByCategory = React.useMemo(
    () => new Map(cycleSpend.map(item => [item.category, item.amount])),
    [cycleSpend],
  )
  const progressByCategory = React.useMemo(
    () => new Map(limitProgress.map(item => [item.category, item])),
    [limitProgress],
  )

  React.useEffect(() => {
    setDrafts(previous => Object.fromEntries(spendingCategories.map(category => {
      const serverValue = normalizedValue(category.cycleLimit)
      const draft = previous[category.id]
      if (dirtyIdsRef.current.has(category.id) && draft !== undefined && draft !== serverValue) {
        return [category.id, draft]
      }
      dirtyIdsRef.current.delete(category.id)
      return [category.id, serverValue]
    })))
    setErrors(previous => Object.fromEntries(Object.entries(previous).filter(([id]) => dirtyIdsRef.current.has(id))))
  }, [spendingCategories])

  React.useEffect(() => {
    if (!hideSensitive) return
    dirtyIdsRef.current.clear()
    setDrafts(Object.fromEntries(spendingCategories.map(category => [category.id, normalizedValue(category.cycleLimit)])))
    setErrors({})
  }, [hideSensitive, spendingCategories])

  const changedCategories = spendingCategories.filter(category => {
    const draft = drafts[category.id]
    const current = normalizedValue(category.cycleLimit)
    if (draft == null) return current != null
    const amount = Number(draft)
    return current == null || (Number.isFinite(amount) && Math.abs(amount - Number(current)) >= 0.005)
  })
  const saved = React.useMemo(() => ({
    tracked: spendingCategories.filter(category => category.cycleLimit != null),
    untracked: spendingCategories.filter(category => category.cycleLimit == null),
  }), [spendingCategories])
  const trackedPage = useClientPagination(saved.tracked.length, SETTINGS_LIST_PAGE_SIZE)
  const untrackedPage = useClientPagination(saved.untracked.length, SETTINGS_LIST_PAGE_SIZE)

  const save = () => {
    if (hideSensitive) return
    const nextErrors: Record<string, string> = {}
    const updates: Array<{ id: string; amount: number | null }> = []

    for (const category of changedCategories) {
      const draft = drafts[category.id]
      if (draft == null) {
        updates.push({ id: category.id, amount: null })
        continue
      }
      const amount = Number(draft)
      if (!draft.trim() || !Number.isFinite(amount) || amount <= 0) {
        nextErrors[category.id] = 'Enter an amount greater than zero.'
      } else if (amount > 9_999_999_999.99) {
        nextErrors[category.id] = 'Amount is above the supported range.'
      } else {
        updates.push({ id: category.id, amount })
      }
    }

    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
      // Reveal the first error even when its amount editor is on a different page.
      const trackedIndex = saved.tracked.findIndex(category => nextErrors[category.id])
      const page = trackedIndex >= 0 ? trackedPage : untrackedPage
      const index = trackedIndex >= 0 ? trackedIndex : saved.untracked.findIndex(category => nextErrors[category.id])
      page.setPage(Math.floor(index / page.pageSize) + 1)
      requestAnimationFrame(() => {
        if (sectionRef.current) focusFirstInvalidField(sectionRef.current)
      })
      return
    }
    updates.forEach(update => {
      dirtyIdsRef.current.delete(update.id)
      onUpdate(update.id, update.amount)
    })
    setExpandedId(null)
  }

  const discard = () => {
    dirtyIdsRef.current.clear()
    setDrafts(Object.fromEntries(spendingCategories.map(category => [category.id, normalizedValue(category.cycleLimit)])))
    setErrors({})
    setExpandedId(null)
  }

  const setDraft = (id: string, value: string | null) => {
    dirtyIdsRef.current.add(id)
    setDrafts(previous => ({ ...previous, [id]: value }))
    setErrors(previous => ({ ...previous, [id]: '' }))
  }

  const [showUntracked, setShowUntracked] = React.useState(false)
  // Open by default when nothing is tracked yet, and whenever a folded row holds an unsaved change.
  const untrackedOpen = showUntracked
    || saved.tracked.length === 0
    || saved.untracked.some(category => drafts[category.id] != null)
  const hasPagination = trackedPage.totalPages > 1 || (untrackedOpen && untrackedPage.totalPages > 1)

  const hasChanges = changedCategories.length > 0

  const syncIds = activeSyncIds?.length ? activeSyncIds : activeSyncId ? [activeSyncId] : []
  const renderRow = (category: TransactionCategory) => (
    <CategoryLimitRow
      key={category.id}
      category={category}
      draft={drafts[category.id]}
      error={errors[category.id]}
      expanded={expandedId === category.id}
      editorPrefix={idPrefix}
      currency={currency}
      hideSensitive={hideSensitive}
      isSyncing={syncIds.includes(category.id) || Boolean(category.pendingSyncOperationId && syncIds.includes(category.pendingSyncOperationId))}
      suggested={suggestedByCategory.get(category.name)}
      cycleSpend={spendByCategory.get(category.name) ?? 0}
      progress={progressByCategory.get(category.name)}
      onToggleExpanded={() => setExpandedId(current => current === category.id ? null : category.id)}
      onToggleTracking={() => {
        const enabled = drafts[category.id] != null
        setDraft(category.id, enabled ? null : (normalizedValue(category.cycleLimit) ?? ''))
        setExpandedId(enabled ? null : category.id)
      }}
      onChange={value => setDraft(category.id, value)}
    />
  )


  return (
    <section ref={sectionRef} id="category-limits-card" aria-labelledby={`${idPrefix}-heading`} className={cn(panelClass, '@container min-w-0 overflow-hidden')}>
      <div className="flex items-start justify-between gap-3 px-4 pb-2 pt-4 sm:px-5 sm:pt-5">
        <div className="min-w-0">
          <h2 id={`${idPrefix}-heading`} className="text-section text-foreground">Spending limits</h2>
          <p className="mt-0.5 text-caption text-muted-foreground">How much each category may spend in a cycle</p>
        </div>
        <Badge tone="neutral" className="mt-1 shrink-0">{saved.tracked.length} tracked</Badge>
      </div>

      {spendingCategories.length === 0 ? (
        <p className="mx-4 mb-4 rounded-control inset-group p-3 text-caption text-muted-foreground sm:mx-5">
          Inflow categories do not use spending limits.
        </p>
      ) : saved.tracked.length > 0 && (
        <>
          <ul className="divide-y divide-border/60">
            {saved.tracked.slice(trackedPage.start, trackedPage.end).map(renderRow)}
          </ul>
          <SettingsListPagination label="Tracked limits pagination" totalItems={saved.tracked.length} pagination={trackedPage} />
        </>
      )}

      {/* Categories without a limit fold under one row: a phone does not need to scroll past a
          dozen "No limit" switches to reach the ones that matter. Grouping follows what is saved,
          so a switch flipped here does not move its row until the change is kept. */}
      {saved.untracked.length > 0 && (
        <div className={cn(saved.tracked.length > 0 && 'border-t border-border/60')}>
          <Button
            variant="tertiary"
            type="button"
            onClick={() => setShowUntracked(open => !open)}
            aria-expanded={untrackedOpen}
            aria-controls={`${idPrefix}-untracked`}
            className="h-auto min-h-12 w-full justify-between rounded-none px-4 py-3 font-medium text-muted-foreground hover:bg-surface-2/60 hover:text-foreground active:scale-100 sm:px-5"
          >
            <span>{saved.tracked.length > 0 ? 'Without a limit' : 'Categories'} · {saved.untracked.length}</span>
            <ChevronDown aria-hidden="true" className={cn('size-4 transition-transform duration-200', untrackedOpen && 'rotate-180')} />
          </Button>
          {untrackedOpen && (
            <div id={`${idPrefix}-untracked`}>
              <ul className="divide-y divide-border/60 border-t border-border/60">
                {saved.untracked.slice(untrackedPage.start, untrackedPage.end).map(renderRow)}
              </ul>
              <SettingsListPagination label="Categories without limits pagination" totalItems={saved.untracked.length} pagination={untrackedPage} />
            </div>
          )}
        </div>
      )}

      {/* Keep the action in the footer when paging so the floating save bar cannot cover controls. */}
      {hasChanges ? (
        <div className={cn(
          'glass-surface m-3 flex items-center gap-2 rounded-full p-2 pl-5 shadow-(--app-shadow-overlay) animate-in fade-in duration-150',
          !hasPagination && 'sticky bottom-[calc(88px+env(safe-area-inset-bottom,0px))] z-20 sm:bottom-4',
        )}>
          <span className="min-w-0 flex-1 truncate text-label font-medium text-foreground">
            {changedCategories.length} {changedCategories.length === 1 ? 'limit' : 'limits'} changed
          </span>
          <Button variant="tertiary" size="sm" type="button" onClick={discard}>Discard</Button>
          <Button type="button" size="sm" onClick={save} disabled={hideSensitive}>
            <Save className="size-3.5" aria-hidden="true" /> Save limits
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 px-4 py-3 sm:px-5">
          <p className="min-w-0 flex-[1_1_14rem] text-caption text-muted-foreground">
            Changes apply from this cycle on; earlier cycles keep their original limits.
          </p>
          <Button type="button" size="sm" onClick={save} disabled className="ml-auto shrink-0">
            <Save className="size-3.5" aria-hidden="true" /> Save limits
          </Button>
        </div>
      )}
    </section>
  )
}
