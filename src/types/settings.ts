/** One recorded income plan. Shares and redirect from before they were tracked arrive as null. */
export interface IncomePlanRevision {
  effectiveAt: string
  target: number
  essentialsAlloc: number | null
  growthAlloc: number | null
  stabilityAlloc: number
  rewardsAlloc: number | null
  stabilityOverflowRedirect: string | null
}

export interface FinancialSetting {
  targetStabilityFund: number
  selectedMonth: string
  selectedYear: number
  essentialsAlloc: number
  growthAlloc: number
  stabilityAlloc: number
  rewardsAlloc: number
  cycleDay: number
  darkMode: boolean | null
  hideSensitive: boolean
  stabilityOverflowRedirect?: string
  currency?: string
  // Current-cycle key ("yyyy-MM") the user last acknowledged an end-of-cycle summary for.
  // Null/undefined means they've never seen one. Drives the once-per-cycle summary trigger.
  lastSummaryCycleSeen?: string | null
  /** The recorded income plans, oldest first; a salary splits by the one in force when posted. */
  planHistory?: IncomePlanRevision[]
}
