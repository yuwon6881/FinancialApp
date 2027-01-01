import type { ReactNode } from 'react'
import { TrendingDown, TrendingUp } from 'lucide-react'
import type { InsightTone } from '../../lib/cycleSummaryTone'
import { cn } from '../../lib/utils'

export function StatTile({ icon, label, value, className }: { icon: ReactNode; label: string; value: ReactNode; className?: string }) {
  return (
    <div className={`flex min-w-0 flex-col items-center justify-center rounded-control inset-group px-2 py-2.5 sm:flex-row sm:justify-between sm:px-3 ${className ?? ''}`}>
      <div className="flex items-center gap-1 text-label font-medium text-muted-foreground sm:text-xs">{icon}{label}</div>
      <div className="mt-1 max-w-full truncate text-caption font-semibold text-foreground sm:mt-0 sm:text-sm">{value}</div>
    </div>
  )
}

/** One line of a sum: what it is on the left, the amount on the right. */
export function FigureRow({ label, value, className }: { label: ReactNode; value: ReactNode; className?: string }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 text-caption">
      <dt className="min-w-0 text-muted-foreground">{label}</dt>
      <dd className={cn('shrink-0 font-medium tabular-nums text-foreground', className)}>{value}</dd>
    </div>
  )
}

// Red is kept for "over" and "below zero"; spending more than last time only asks for attention.
const INSIGHT_TONE_TEXT: Record<InsightTone, string> = {
  good: 'text-emerald-600 dark:text-emerald-400',
  warn: 'text-amber-700 dark:text-amber-300',
  neutral: 'text-foreground',
}

export function InsightCard({ title, value, detail, tone, trendUp, tooltipHint }: {
  title: string
  value: ReactNode
  // A node, not a string: some detail lines quote a figure and have to route it through
  // formatSensitive so the masked state holds here too.
  detail: ReactNode
  tone: InsightTone
  trendUp?: boolean
  tooltipHint?: string
}) {
  const toneClass = INSIGHT_TONE_TEXT[tone]
  const trendColor = trendUp === undefined ? 'text-muted-foreground' : toneClass
  return (
    <div className="rounded-control inset-group p-3.5">
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold text-muted-foreground" title={tooltipHint}>{title}</span>
        <div className="flex shrink-0 items-center gap-1">
          {trendUp !== undefined && (trendUp
            ? <TrendingUp className={`size-3 ${trendColor}`} />
            : <TrendingDown className={`size-3 ${trendColor}`} />)}
          <span className={`max-w-[10rem] truncate text-right text-caption font-semibold ${toneClass}`}>{value}</span>
        </div>
      </div>
      <p className="mt-1.5 text-xs leading-relaxed text-foreground">{detail}</p>
    </div>
  )
}
