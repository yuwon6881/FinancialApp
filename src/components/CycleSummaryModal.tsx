import { useEffect, useMemo, useRef, useState } from 'react'
import { ChartNoAxesCombined, FileBarChart, LoaderCircle } from 'lucide-react'
import type { LoanLoadStatus } from '../app/financialData/useLoanData'
import type { CycleComparison, DashboardData, Loan, Transaction, WishlistItem } from '../types'
import { useAppPrefs } from '../contexts/AppContext'
import { buildCycleSummary } from '../lib/cycleSummary'
import { hasCycleActivity } from '../lib/cycleSummaryActivity'
import { BottomSheet } from './ui/BottomSheet'
import { Button } from './ui/Button'
import { BucketsChapter } from './cycle-summary/BucketsChapter'
import { CycleActivityChapter } from './cycle-summary/CycleActivitySections'
import {
  CompareChapter, GuidesChapter, MomentsChapter, NetChapter, SpendingBreakdown, type ComparisonStatus,
} from './cycle-summary/RecapChapters'
import { RecapStory, type RecapStep } from './cycle-summary/RecapStory'

interface CycleSummaryModalProps {
  isOpen: boolean
  onClose: () => void
  data: DashboardData | null
  previousData: CycleComparison | null
  /** How the request for last cycle's figures stands. */
  comparisonStatus: ComparisonStatus
  onRetryComparison?: () => void
  isLoading: boolean
  loadError: string | null
  wishlist: WishlistItem[]
  transactions?: Transaction[]
  loans?: Loan[]
  loanStatus?: LoanLoadStatus
  onRetryLoans?: () => void
  monthIndex: number
  year: number
  cycleDay: number
  variant: 'auto' | 'manual'
  onViewLedger?: () => void
  onRetry?: () => void
}

export function CycleSummaryModal({
  isOpen,
  onClose,
  data,
  previousData,
  comparisonStatus,
  onRetryComparison,
  isLoading,
  loadError,
  wishlist,
  transactions,
  loans = [],
  loanStatus = 'ready',
  onRetryLoans,
  monthIndex,
  year,
  cycleDay,
  variant,
  onViewLedger,
  onRetry,
}: CycleSummaryModalProps) {
  const prefs = useAppPrefs()
  const { formatSensitive } = prefs
  const hideSensitive = prefs.maskPassiveFinancialFigures ?? prefs.hideSensitive
  const headingRef = useRef<HTMLDivElement>(null)
  const summary = useMemo(
    () => data ? buildCycleSummary(data, previousData, wishlist, year, monthIndex, cycleDay, transactions, loans) : null,
    [data, previousData, wishlist, year, monthIndex, cycleDay, transactions, loans],
  )

  const [stepId, setStepId] = useState('net')
  // Every opening, and every other cycle, starts the story from the top.
  useEffect(() => { if (isOpen) setStepId('net') }, [isOpen, monthIndex, year])

  const showsRecap = !isLoading && summary != null && summary.hasActivity
  const dismissButton = (
    <Button variant="secondary" size="sm" onClick={onClose}>
      {variant === 'auto' ? 'Got it' : 'Close'}
    </Button>
  )
  const closeActions = (
    <>
      {onViewLedger && summary?.hasActivity && (
        <Button variant="secondary" size="sm" onClick={onViewLedger}>
          View ledger
        </Button>
      )}
      <Button variant="primary" size="sm" onClick={onClose}>
        {variant === 'auto' ? 'Got it' : 'Close'}
      </Button>
    </>
  )

  return (
    <BottomSheet
      isOpen={isOpen}
      onClose={onClose}
      maxWidthClassName="max-w-3xl"
      panelClassName="scroll-pb-20"
      initialFocusRef={headingRef}
      ariaLabel="Cycle summary"
      title={
        <div ref={headingRef} tabIndex={-1} className="flex items-center gap-2.5 outline-none">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-accent-ink">
            <ChartNoAxesCombined className="size-4" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold text-foreground sm:text-base">
              {variant === 'auto' ? 'Your cycle wrapped up' : 'Cycle summary'}
            </div>
            {summary && <div className="truncate text-xs font-medium text-muted-foreground">{summary.cycleLabel}</div>}
          </div>
        </div>
      }
      // The recap carries its own action row; the footer is only for the states that have no recap.
      footer={showsRecap ? undefined : (
        <div className="flex gap-2 sm:justify-end">{closeActions}</div>
      )}
    >
      {isLoading ? (
        <div className="flex min-h-64 flex-col items-center justify-center gap-3 p-8 text-center text-xs text-muted-foreground">
          <LoaderCircle className="size-5 animate-spin text-accent-ink" />
          Loading cycle summary…
        </div>
      ) : !summary ? (
        <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-full bg-surface-2 text-muted-foreground">
            <FileBarChart className="size-6" />
          </span>
          <h3 className="mt-4 text-subsection text-foreground">Summary unavailable</h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            {loadError || 'Could not load this cycle. Please close the summary and try again.'}
          </p>
          {onRetry && (
            <Button variant="secondary" size="sm" onClick={onRetry} className="mt-4">
              Retry
            </Button>
          )}
        </div>
      ) : !summary.hasActivity ? (
        <div className="flex min-h-64 flex-col items-center justify-center px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
            <FileBarChart className="size-6" />
          </span>
          <h3 className="mt-4 text-subsection text-foreground">No activity recorded</h3>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
            This cycle has no money in or out, no bills due and no claimed rewards to summarize.
          </p>
        </div>
      ) : (
        (() => {
          // The recap as a short story, one chapter at a time: the bottom line first, then the
          // buckets, the guides, how it compares, the moments, and where the money went. What is
          // still loading never adds or removes a chapter the reader is on the way to.
          const chapter = { summary, formatSensitive, hideSensitive }
          const steps: RecapStep[] = [
            { id: 'net', title: 'The bottom line', node: <NetChapter {...chapter} /> },
            { id: 'buckets', title: 'Your buckets', node: <BucketsChapter {...chapter} /> },
            ...(summary.categoryLimits.length > 0 ? [{ id: 'guides', title: 'Spending guides', node: <GuidesChapter {...chapter} /> }] : []),
            {
              id: 'compare', title: 'Since last cycle',
              node: <CompareChapter {...chapter} status={comparisonStatus} onRetry={onRetryComparison} />,
            },
            // Every one of these is about an expense, so a cycle that had none goes without.
            ...(summary.expenses > 0 || summary.transactionCount > 0
              ? [{ id: 'moments', title: 'Spending moments', node: <MomentsChapter {...chapter} /> }] : []),
            ...(summary.topCategories.length > 0
              ? [{ id: 'where', title: 'Where it went', node: <SpendingBreakdown {...chapter} /> }] : []),
            ...(hasCycleActivity(summary, loanStatus)
              ? [{ id: 'activity', title: 'Cycle activity', node: <CycleActivityChapter {...chapter} loanStatus={loanStatus} onRetryLoans={onRetryLoans} /> }] : []),
          ]
          const found = steps.findIndex(item => item.id === stepId)
          const step = found < 0 ? steps.length - 1 : found
          return (
            <RecapStory
              steps={steps}
              step={step}
              onStepChange={next => {
                if (next === step) return
                setStepId(steps[next].id)
                headingRef.current?.closest('[role="dialog"]')?.scrollTo({ top: 0, behavior: 'instant' })
              }}
              finalActions={closeActions}
              dismissAction={dismissButton}
            />
          )
        })()
      )}
    </BottomSheet>
  )
}
