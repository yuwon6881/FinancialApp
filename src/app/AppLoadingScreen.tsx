import type { AppTab } from '../types'
import { AppLogo } from '../components/ui/AppLogo'
import { PageContainer } from '../components/ui/PageContainer'
import { getCurrentCycleYearAndMonth, MONTH_NAMES } from '../lib/cycle'
import { useAppLocationKey } from '../lib/useAppLocationKey'
import { ContentViewFallback } from './ContentViewFallback'
import { pageBarState } from './pageBar'
import { cyclePlaceholder, PAGE_BAR, PAGE_FRAME, sectionsPlaceholder } from './PageBarPlaceholder'

/** The cycle day is part of the figures still loading; this is what an account starts with. */
const DEFAULT_CYCLE_DAY = 28

/** An address can name an older cycle; without one the app opens on the current cycle. */
function isOtherCycle(month: string, year: number) {
  const current = getCurrentCycleYearAndMonth(DEFAULT_CYCLE_DAY)
  return Boolean(month) && (month !== MONTH_NAMES[current.monthIndex - 1] || year !== current.year)
}

/**
 * The first load, before there is anything saved to show. It stands exactly where the app will: the
 * mark in the top bar on a phone and in the sidebar beyond it, then the page's own bar and shape,
 * so nothing moves when the figures arrive.
 */
export function AppLoadingScreen({ tab, draftCount, month, year }: { tab: AppTab; draftCount: number; month: string; year: number }) {
  const { showSections, showPages, showCyclePicker } = pageBarState(tab, useAppLocationKey(), draftCount)
  return (
    <div data-testid="app-loading-skeleton" className="app-shell min-h-screen min-h-dvh text-foreground" aria-busy="true">
      <div className="pt-[env(safe-area-inset-top,0px)] sm:fixed sm:inset-y-0 sm:left-0 sm:w-(--app-sidebar-w) sm:overflow-hidden sm:border-r sm:border-sidebar-border sm:bg-sidebar">
        <div className="flex h-14.25 items-center gap-2.5 px-4.5 sm:h-16 sm:px-5">
          <AppLogo className="size-8 rounded-[0.625rem]" animated />
          <p role="status" className="text-caption text-muted-foreground sm:max-lg:sr-only">Loading your financial data securely…</p>
        </div>
      </div>
      <PageContainer className={PAGE_FRAME}>
        {(showSections || showCyclePicker) && (
          <div className={PAGE_BAR}>
            {showSections && sectionsPlaceholder(showPages)}
            {showCyclePicker && cyclePlaceholder(isOtherCycle(month, year))}
          </div>
        )}
        <ContentViewFallback tab={tab} draftCount={draftCount} />
      </PageContainer>
    </div>
  )
}
