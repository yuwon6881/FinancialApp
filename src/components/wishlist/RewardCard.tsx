import React from 'react'
import { CheckCircle2, Edit2, ShoppingBag, Trash2 } from 'lucide-react'
import { RewardIcon } from '../semanticIcons'
import type { WishlistItem } from '../../types'
import { IconButton } from '../ui/IconButton'
import { ProgressRing } from '../ui/ProgressRing'
import { getCategoryChartColor } from '../../lib/categoryColors'
import { OverflowMenu } from '../ui/OverflowMenu'
import { RowSyncStatus } from '../ui/RowSyncBadge'
import { GoalRowStrip } from './GoalRowStrip'

interface RewardCardProps {
  item: WishlistItem
  /** DOM id the shared highlight helper scrolls to when search jumps to this reward. */
  elementId?: string
  /** The one reward being saved toward: listed first and marked "Saving for this". */
  isFocused: boolean
  /**
   * Free-to-spend rewards. Progress is measured against this rather than the whole Rewards balance,
   * because committed money cannot buy a reward.
   */
  claimableBalance: number
  /** Free rewards after reserving the active goals' outstanding share for this cycle. */
  freeAfterGoalPace: number
  /** How long until this reward is affordable, when it is the focused one. */
  timeline?: string | null
  formatSensitive: (value: number) => React.ReactNode
  hideSensitive: boolean
  isSyncing: boolean
  isDeleting: boolean
  onClaim: (item: WishlistItem) => void
  onFocus: (item: WishlistItem) => void
  onEdit: (item: WishlistItem) => void
  onDelete: (id: number) => void
}

/**
 * One reward as a row of the rewards list, built on the commitment row's grid: a ring for how much
 * of the price the free rewards money already covers, the name over its price and priority, and a
 * strip that says plainly whether it can be claimed -- and, when claiming would cut into what this
 * cycle's commitments still need, says that instead of a contradictory "Ready". Claim takes the
 * action slot once the money is there; the rest is in the menu. The pool-wide figures (free
 * rewards, what is left after commitments) are said once above the list.
 */
export const RewardCard: React.FC<RewardCardProps> = ({
  item,
  elementId,
  isFocused,
  claimableBalance,
  freeAfterGoalPace,
  timeline,
  formatSensitive,
  hideSensitive,
  isSyncing,
  isDeleting,
  onClaim,
  onFocus,
  onEdit,
  onDelete,
}) => {
  const pct = item.price > 0
    ? Math.max(0, Math.min(100, (claimableBalance / item.price) * 100))
    : 0
  const canAfford = claimableBalance >= item.price
  const goalPaceShortfall = Math.max(0, item.price - freeAfterGoalPace)
  const cutsIntoCommitments = canAfford && item.price > freeAfterGoalPace
  // A change that waits for a connection can still be corrected; one on its way cannot.
  const isInFlight = isSyncing || isDeleting
  const isBusy = isInFlight || item.isPendingSync === true
  // The date in brackets is for the tooltip; the row only has room for the span.
  // A timeline is the hidden balance divided by its pace, so masking hides it too.
  const visibleTimeline = hideSensitive ? null : timeline
  const rewardsColor = getCategoryChartColor('Rewards')
  const timelineShort = visibleTimeline ? visibleTimeline.replace(/ \(.*\)$/, '').replace(/^about/, 'in about') : null

  const statusTone = cutsIntoCommitments
    ? 'text-amber-700 dark:text-amber-300'
    : canAfford ? 'text-emerald-700 dark:text-emerald-300' : 'text-muted-foreground'

  return (
    <li id={elementId} className="py-3.5 pl-4 pr-2 transition-colors duration-300 sm:pl-5 sm:pr-3">
      {/* The same grid as a commitment row, so the two lists share one rhythm: ring, title and
          meta, a fixed-width strip on a wide list (stacked under on a phone), then the actions. */}
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2.5 @2xl:grid-cols-[auto_minmax(0,1fr)_minmax(0,19rem)_auto] @2xl:gap-x-4">
        {/* Pink is the Rewards bucket colour everywhere else in the app; the ring turns green only once
            the price fits in what is safe to spend, so it never reads ready beside a warning. */}
        <ProgressRing
          percent={pct}
          size={44}
          thickness={4}
          color={!hideSensitive && canAfford && !cutsIntoCommitments ? 'var(--color-emerald-500)' : rewardsColor}
          label={hideSensitive
            ? 'Share of this reward covered by free rewards'
            : canAfford
              ? 'Enough free rewards to claim this'
              : `${pct.toFixed(0)}% of this reward covered by free rewards`}
          valueHidden={hideSensitive}
        >
          <span className="text-micro font-semibold tabular-nums text-foreground">{hideSensitive ? '•' : `${pct.toFixed(0)}%`}</span>
        </ProgressRing>

        <div className="min-w-0">
          <h4 className="flex min-w-0 items-center gap-1.5 text-body font-medium text-foreground">
            {isFocused && <span className="sr-only">Focused reward: </span>}
            <span className="line-clamp-2 break-words @md:line-clamp-1" title={item.name}>{item.name}</span>
            <RowSyncStatus isDeleting={isDeleting} isSyncing={isSyncing} isPending={item.isPendingSync} entityLabel="item" />
          </h4>
          <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-caption text-muted-foreground">
            <span className="shrink-0 font-medium tabular-nums text-foreground">{formatSensitive(item.price)}</span>
            <span aria-hidden="true">·</span>
            {isFocused
              ? <span className="truncate font-medium text-pink-600 dark:text-pink-300">Saving for this</span>
              : <span className="truncate">{item.priority} priority</span>}
          </p>
        </div>

        <GoalRowStrip
          // The row's right padding is short so the menu's glyph lines up with the edge. The strip has
          // a visible edge of its own, so it takes the difference back while it spans the row.
          className="col-span-3 row-start-2 mr-2 @2xl:col-span-1 @2xl:col-start-3 @2xl:row-start-1 @2xl:mr-0"
          summary={hideSensitive ? (
            <p className="text-muted-foreground">Unhide to check funding</p>
          ) : cutsIntoCommitments ? (
            <p className={statusTone} title="Buying this leaves your commitments short of what they need this cycle">
              Leaves commitments <span className="font-semibold tabular-nums">{formatSensitive(goalPaceShortfall)}</span> short
            </p>
          ) : canAfford ? (
            'Free rewards cover it'
          ) : (
            <p>Need <span className="font-semibold tabular-nums text-foreground">{formatSensitive(item.price - claimableBalance)}</span> more</p>
          )}
          status={hideSensitive
            ? null
            : cutsIntoCommitments
              ? 'Claimable'
              : canAfford
                ? <><CheckCircle2 className="size-3.5 shrink-0" aria-hidden />Ready to claim</>
                : <span className="font-normal" title={visibleTimeline ?? undefined}>{timelineShort}</span>}
          statusClassName={!hideSensitive && canAfford ? statusTone : 'text-muted-foreground'}
          percent={pct}
          color={!hideSensitive && canAfford && !cutsIntoCommitments ? 'var(--color-emerald-500)' : rewardsColor}
          meterLabel={hideSensitive ? 'Share of this reward covered' : `${pct.toFixed(0)}% of this reward covered`}
          valueHidden={hideSensitive}
        />

        <div className="col-start-3 row-start-1 flex items-center gap-1 @2xl:col-start-4">
          {/* The claim slot keeps its size on every row, so the menus line up down the list; it
              only holds a button once the free money covers the price. */}
          <span className="flex size-11 shrink-0 items-center justify-center lg:size-9">
            {!hideSensitive && canAfford && (
              <IconButton
                variant={cutsIntoCommitments ? 'secondary' : 'primary'}
                onClick={() => onClaim(item)}
                disabled={isBusy || hideSensitive}
                label={`Claim ${item.name}`}
                tooltip="Claim this reward and log it to your ledger"
              >
                <ShoppingBag className="size-4" />
              </IconButton>
            )}
          </span>
          <OverflowMenu
            entityLabel={item.name}
            disabled={isInFlight}
            items={[
              ...(isFocused ? [] : [{
                label: 'Save toward this next',
                icon: RewardIcon,
                onSelect: () => onFocus(item),
                disabled: hideSensitive,
                hint: 'Unhide balances to change focus',
              }]),
              {
                label: 'Edit',
                icon: Edit2,
                onSelect: () => onEdit(item),
                disabled: hideSensitive,
                hint: 'Unhide balances to edit',
              },
              {
                label: 'Delete',
                icon: Trash2,
                tone: 'danger' as const,
                onSelect: () => onDelete(item.id),
                disabled: hideSensitive,
                hint: 'Unhide balances to delete',
              },
            ]}
          />
        </div>
      </div>
    </li>
  )
}
