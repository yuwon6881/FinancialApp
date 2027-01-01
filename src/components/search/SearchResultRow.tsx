import { memo } from 'react'
import {
  ArrowDownLeft, ArrowLeftRight, ArrowRight, ArrowUpRight, CalendarClock, ChartPie, Compass, CreditCard, Download, Eye,
  FileEdit, FileText, Gift, History, Landmark, ListChecks, Receipt, ScanLine, Sparkles, SunMoon, Tag, TrendingDown, TrendingUp,
} from 'lucide-react'
import { Button } from '../ui/Button'
import { RowSyncStatus } from '../ui/RowSyncBadge'
import { CommitmentIcon, RewardIcon } from '../semanticIcons'
import { getCategoryBadgeClass } from '../../lib/categoryColors'
import { splitMatchedText } from '../../lib/search/matchedText'
import type { SearchActionId } from '../../lib/search/searchActions'
import type { SearchLeniency } from '../../lib/search/searchMatch'
import type { SearchResult } from '../../lib/search/searchSources'
import { cn } from '../../lib/utils'
import { searchOptionId, searchRowClass } from './searchShellStyles'

function SearchActionIcon({ action, className }: { action: SearchActionId; className?: string }) {
  switch (action) {
    case 'expense': return <ArrowUpRight className={className} />
    case 'income': return <ArrowDownLeft className={className} />
    case 'transfer': return <ArrowLeftRight className={className} />
    case 'scan-receipt': return <ScanLine className={className} />
    case 'ask-ai': return <Sparkles className={className} />
    case 'review-bills': return <ListChecks className={className} />
    case 'bill': return <CalendarClock className={className} />
    case 'reward': return <Gift className={className} />
    case 'investment': return <TrendingUp className={className} />
    case 'export-ledger': return <Download className={className} />
    case 'toggle-theme': return <SunMoon className={className} />
    case 'toggle-sensitive': return <Eye className={className} />
  }
}

/**
 * A component rather than an `iconFor(kind)` lookup: choosing a component in a render body and
 * rendering it as `<Icon />` trips `react-hooks/static-components`, the same reason
 * `documentRowParts` uses `DocumentTypeIcon`.
 */
function SearchResultIcon({ result, className }: { result: SearchResult; className?: string }) {
  if (result.target.to === 'action') return <SearchActionIcon action={result.target.action} className={className} />
  switch (result.kind) {
    case 'transaction': return <Receipt className={className} />
    case 'draft': return <FileEdit className={className} />
    case 'account': return <Landmark className={className} />
    case 'category': return <Tag className={className} />
    case 'bill': return <CreditCard className={className} />
    case 'loan': return <TrendingDown className={className} />
    case 'commitment': return <CommitmentIcon className={className} />
    case 'reward': return <RewardIcon className={className} />
    case 'investment': return <ChartPie className={className} />
    case 'document': return <FileText className={className} />
    case 'recent': return <History className={className} />
    default: return <Compass className={className} />
  }
}

/**
 * The tile colour comes from the record's own category or bucket, so a row in search carries the
 * colour it already carries in the Ledger. What has neither takes a plain surface rather than
 * borrowing an unrelated colour.
 */
const tileClassFor = (result: SearchResult): string => {
  if (result.kind === 'action') return 'bg-primary/10 text-accent-ink'
  return result.tone ? getCategoryBadgeClass(result.tone) : 'bg-muted/40 text-muted-foreground border-border/40'
}

interface MatchedTextProps {
  text: string
  tokens: readonly string[]
  leniency: SearchLeniency
}

/** The words the query named, picked out of the text so it is plain why the row is here. */
function MatchedText({ text, tokens, leniency }: MatchedTextProps) {
  return splitMatchedText(text, tokens, leniency).map((part, index) => part.isMatch
    ? <mark key={index} className="bg-transparent font-semibold text-accent-ink">{part.text}</mark>
    : part.text)
}

interface SearchResultRowProps {
  result: SearchResult
  index: number
  isActive: boolean
  /** What was looked for, to mark in the row. */
  tokens: readonly string[]
  leniency: SearchLeniency
  /** Already masked when sensitive mode is on; this component never formats money itself. */
  amountText: string | null
  /** True while amounts are masked, so the row can withhold everything the mask withholds. */
  maskAmounts: boolean
  onActivate: (index: number) => void
  onHover: (index: number) => void
}

export const SearchResultRow = memo(function SearchResultRow({
  result, index, isActive, tokens, leniency, amountText, maskAmounts, onActivate, onHover,
}: SearchResultRowProps) {
  // Lumen colours direction only for money coming in; spending reads as plain ink. Gated on the
  // mask, not just on the value: the amount text is replaced by the mask, but painting an inflow
  // green would still disclose the sign the mask withholds. Masked rows read neutral either way.
  // Only a record of money moving has a direction: a loan's debt or a bill's price is not income.
  const isMovement = result.kind === 'transaction' || result.kind === 'draft'
  const isInflow = !maskAmounts && isMovement && typeof result.amount === 'number' && result.amount > 0
  const detail = [result.subtitle, result.meta].filter(Boolean).join(' · ')

  return (
    <Button
      variant="tertiary"
      id={searchOptionId(index)}
      role="option"
      tabIndex={-1}
      aria-selected={isActive}
      data-active={isActive}
      onClick={() => onActivate(index)}
      // mousemove, not mouseenter: the list scrolls under a stationary cursor while arrow keys
      // drive it, and mouseenter fires on the row that arrives beneath the pointer, yanking the
      // selection away from the key press.
      onMouseMove={isActive ? undefined : () => onHover(index)}
      className={searchRowClass(isActive)}
    >
      <span className={cn('flex size-9 shrink-0 items-center justify-center rounded-[0.625rem] border border-transparent', tileClassFor(result))}>
        <SearchResultIcon result={result} className="size-4" />
      </span>

      <span className="min-w-0 flex-1">
        <span className="block truncate text-body font-medium text-foreground">
          <MatchedText text={result.title} tokens={tokens} leniency={leniency} />
        </span>
        {detail && (
          <span className="block truncate text-caption text-muted-foreground">
            <MatchedText text={detail} tokens={tokens} leniency={leniency} />
          </span>
        )}
      </span>

      <RowSyncStatus entityLabel={result.kind} isPending={result.isPendingSync} />

      {amountText && (
        <span className={cn(
          'shrink-0 text-label font-medium tabular-nums',
          isInflow ? 'text-emerald-600 dark:text-emerald-400' : 'text-foreground',
          result.isAmountMatch && !maskAmounts && '-mx-1 rounded-sm bg-primary/10 px-1',
        )}>
          {amountText}
        </span>
      )}

      <ArrowRight
        aria-hidden
        className={cn(
          'size-3.5 shrink-0 text-muted-foreground transition-[opacity,translate] duration-150 motion-reduce:transition-none',
          isActive ? 'translate-x-0 opacity-100' : '-translate-x-1 opacity-0',
        )}
      />
    </Button>
  )
})
