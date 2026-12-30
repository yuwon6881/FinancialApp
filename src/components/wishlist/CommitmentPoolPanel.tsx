import React from 'react'
import { AlertTriangle, History } from 'lucide-react'
import type { GoalPoolSummary } from '../../lib/savingsGoals'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { isCommitmentFundingBucket } from '../../lib/ledgerCategories'
import { cn } from '../../lib/utils'
import { CommitmentIcon } from '../semanticIcons'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { CategoryIcon } from '../ui/CategoryIcon'
import { OverflowMenu } from '../ui/OverflowMenu'
import { panelClass } from '../ui/panelStyles'
import { SegmentedMeter } from '../ui/SegmentedMeter'

interface CommitmentPoolPanelProps {
  pool: GoalPoolSummary
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  isOffline: boolean
  isFunding: boolean
  onFundCycle: () => void
  onViewHistory?: () => void
  /** The bucket's commitment rows. */
  children: React.ReactNode
}

const BILLS_COLOR = 'color-mix(in srgb, var(--foreground) 45%, transparent)'
const FREE_COLOR = 'color-mix(in srgb, var(--foreground) 16%, transparent)'

/**
 * One bucket and the commitments it pays for. The header splits the balance into the claims on it,
 * which always add up to what the bucket holds, and carries the bucket's one action.
 */
export function CommitmentPoolPanel({
  pool,
  formatSensitive,
  hideSensitive,
  isOffline,
  isFunding,
  onFundCycle,
  onViewHistory,
  children,
}: CommitmentPoolPanelProps) {
  const bucket = pool.fundingBucket
  const headingId = React.useId()
  const color = getCategoryChartColor(bucket)
  const cycleDone = pool.outstandingThisCycleTotal <= 0
  // The amount named is the amount that will move, which stops at what is free.
  // A commitment saved in Stability or Growth before the rule takes no more money there.
  const canFund = isCommitmentFundingBucket(bucket) && !cycleDone && (pool.fundableNow > 0 || isFunding)

  const claims = [
    { label: 'Set aside', value: pool.totalEarmarked, color },
    ...(pool.billsReserved > 0 ? [{ label: 'Bills to pay', value: pool.billsReserved, color: BILLS_COLOR }] : []),
    { label: 'Free', value: pool.unassigned, color: FREE_COLOR },
  ]

  return (
    <section aria-labelledby={headingId} className={cn(panelClass, '@container overflow-hidden')}>
      <div className="space-y-3 px-4 py-4 sm:px-5">
        <div className="flex items-center gap-3">
          <CategoryIcon category={bucket} size="md" />
          <div className="min-w-0 flex-1">
            <h3 id={headingId} className="text-subsection text-foreground">{bucket}</h3>
            <p className="text-caption text-muted-foreground">
              <span className="tabular-nums">{formatSensitive(pool.ledgerBalance)}</span> balance
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {cycleDone && <Badge tone="success" size="md">Done this cycle</Badge>}
            {onViewHistory && (
              <OverflowMenu
                className="-mr-2"
                entityLabel={`your ${bucket.toLowerCase()} pool`}
                items={[{ label: 'View history', icon: History, onSelect: onViewHistory }]}
              />
            )}
          </div>
        </div>

        <SegmentedMeter
          label={hideSensitive ? `How your ${bucket} balance is claimed` : `${bucket} balance: ${claims.map(claim => claim.label.toLowerCase()).join(', ')}`}
          segments={claims}
        />
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          <dl data-detail-body="" className="flex min-w-0 flex-wrap gap-x-5 gap-y-1.5 text-label">
            {claims.map(claim => (
              <div key={claim.label} className="flex min-w-0 items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: claim.color }} aria-hidden />
                <dt className="text-muted-foreground">{claim.label}</dt>
                <dd className="font-medium tabular-nums text-foreground">{formatSensitive(claim.value)}</dd>
              </div>
            ))}
          </dl>
          {canFund && (
            <Button
              size="sm"
              className="ml-auto"
              onClick={onFundCycle}
              disabled={hideSensitive || isOffline}
              loading={isFunding}
              loadingLabel="Setting aside…"
              title={isOffline
                ? `Setting money aside needs a connection, to check your real ${bucket} balance`
                : hideSensitive
                  ? 'Unhide balances to set money aside'
                  : `Set aside what your ${bucket} commitments still need this cycle`}
            >
              <CommitmentIcon className="size-3.5" aria-hidden /> Set aside {formatSensitive(pool.fundableNow)}
            </Button>
          )}
        </div>

        {pool.overclaimed > 0 ? (
          <p className="flex items-start gap-2 text-label text-destructive">
            <AlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
            <span>
              Bills and commitments claim {formatSensitive(pool.overclaimed)} more than {bucket} holds. Release money from a
              commitment, or wait for more to come in.
            </span>
          </p>
        ) : pool.uncoveredThisCycle > 0 ? (
          <p className="text-label text-muted-foreground">
            This cycle needs {formatSensitive(pool.uncoveredThisCycle)} more than {bucket} has free right now.
          </p>
        ) : null}
      </div>
      <ul className="divide-y divide-border/60 border-t border-border/60">{children}</ul>
    </section>
  )
}
