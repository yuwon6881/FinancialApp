/** The page's frame below the app's own bars, shared with the start-up screen. */
export const PAGE_FRAME = 'pb-nav-safe relative flex-1 overflow-x-clip pt-2 sm:pt-8 lg:pt-10'

/** A section row and a cycle picker share one line on wide screens: where you are, and when. */
export const PAGE_BAR = 'mb-6 flex flex-col gap-3 sm:mb-8 lg:flex-row lg:flex-wrap lg:items-center lg:justify-between'

// Plain functions rather than components: they hold no state and are on the start-up path, where a
// component's memo cache costs more than the few elements it would save.

/** The size of the section tabs, with the row of pages beneath them where the section has one. */
export const sectionsPlaceholder = (showPages: boolean) => (
  <div className="flex flex-col gap-2 sm:flex-row sm:items-center" aria-hidden>
    <div className="h-13 w-64 rounded-full bg-surface-2 lg:h-11" />
    {showPages && <div className="my-3 h-5 w-40 rounded-full bg-surface-2" />}
  </div>
)

/** The cycle picker's size, with the way back to the current cycle beside it (beneath, on a phone). */
export const cyclePlaceholder = (isOtherCycle: boolean) => (
  <div className="flex flex-wrap items-center gap-2" aria-hidden>
    <div className="h-13.5 w-full rounded-full border border-border/60 bg-card sm:w-98 lg:h-12.5 lg:w-94" />
    {isOtherCycle && <div className="h-11 w-36 rounded-full bg-surface-2 lg:h-9" />}
  </div>
)
