import type { Ref } from 'react'
import { Tabs } from '../ui/Tabs'

export type InvestmentView = 'portfolio' | 'history' | 'activity'

// Today's holdings, the long view, and the record behind both: three questions, one at a time.
const investmentViews = [
  { value: 'portfolio', label: 'Portfolio', panelId: 'investment-view-portfolio-panel' },
  { value: 'history', label: 'History', panelId: 'investment-view-history-panel' },
  { value: 'activity', label: 'Activity', panelId: 'investment-view-activity-panel' },
] as const satisfies ReadonlyArray<{ value: InvestmentView; label: string; panelId: string }>

// Portfolio is the default view and needs no caption; the other two name what they hold.
const viewScope: Partial<Record<InvestmentView, string>> = {
  history: 'How your portfolio has grown over time.',
  activity: 'Every trade and cash movement you have recorded.',
}

/**
 * The switch for everything below it. The row stays pinned under the page header while the
 * reader scrolls, so every card further down reads as part of the selected view, and the caption
 * names what that view holds. Same sticky offsets as the Ledger filter bar.
 */
export function InvestmentViewTabs({ value, onValueChange, stickyRef }: {
  value: InvestmentView
  onValueChange: (value: InvestmentView) => void
  stickyRef: Ref<HTMLDivElement>
}) {
  // Siblings, not a wrapper: a sticky element only pins within its parent, which must be the page
  // column. The caption's negative margin pulls it in from the column's spacing.
  return (
    <>
      <div
        ref={stickyRef}
        className="sticky top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-30 -mx-4 bg-background/90 px-4 pt-2 backdrop-blur-md supports-[backdrop-filter]:bg-background/75 sm:top-0 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8"
      >
        <Tabs value={value} onValueChange={onValueChange} options={investmentViews} label="Investment views" idPrefix="investment-view" />
      </div>
      {viewScope[value] && <p className="-mt-3 text-caption text-muted-foreground">{viewScope[value]}</p>}
    </>
  )
}
