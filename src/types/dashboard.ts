import type { LedgerAccountKind } from './ledger'
import type { SavingsGoalFundingBucket } from './categories'
import type { FinancialSetting } from './settings'
import type { ActiveRecurringPayment } from './recurring'
import type { StabilityRecovery } from './stability'

export interface CategorySummary {
  name: string
  allocation: number
  target: number
  // Income actually credited to this envelope; may differ from the planned target after recovery.
  incomeAllocated: number
  budget: number
  netChange: number
  // Actual outflows assigned to this envelope during the selected cycle. Unlike netChange this
  // excludes allocated income and transfers between envelopes.
  spent?: number
  remaining: number
  accounts?: Array<{
    id: string
    name: string
    kind?: LedgerAccountKind
    remaining: number
    isArchived?: boolean
  }>
}

export interface DashboardStats {
  totalBalance: number
  monthlyIncome: number
  monthlyInflow: number
  monthlyExpenses: number
  activeRecurringTotal: number
  growthPercentAchieved: number
  stabilityPercentReached: number
  stabilityTargetAtCycleClose?: number
  pastThreeMonthsRewardsAverage: number
  hasRewardsHistory: boolean
}



export interface TrendPoint {
  cycleKey: string
  month: string
  /** The Growth balance. */
  balance: number
  /** Every bucket's balance; absent in figures saved before the server sent them. */
  balances?: Record<SavingsGoalFundingBucket, number>
}

export interface PendingNotification {
  id: string // "{rpId}-{y}-{m}"
  recurringPaymentId: string
  name: string
  amount: number
  category: string
  ledgerCategory: string
  /**
   * The account frozen onto this occurrence when it was materialised, so confirming settles it
   * where it was scheduled rather than wherever the bill points now. Absent on occurrences
   * materialised before the account cutover; callers fall back to the parent payment.
   */
  accountId?: string | null
  billingDate: string
  year: number
  month: number
  cycleLabel: string
  /** Occurrence lifecycle status from the server, e.g. 'Pending' or 'PartiallyPaid'. */
  status?: string
  /** Already settled against this occurrence. A partly paid bill cannot be discarded. */
  paidAmount?: number
  /** The occurrence's payment mode. An auto-deduct bill cannot be part paid. */
  paymentMode?: string
}

/** A bill the user skipped, as it was waiting, with the ledger row whose removal undoes the skip. */
export interface SkippedBill extends PendingNotification {
  transactionId: string
}

export interface CategoryBreakdown {
  category: string
  amount: number
}

export interface DashboardData {
  setting: FinancialSetting
  cycleLabel: string
  categories: CategorySummary[]
  stats: DashboardStats
  activeRecurringPayments: ActiveRecurringPayment[]
  trendPoints: TrendPoint[]
  last3TrendPoints: TrendPoint[]
  last6TrendPoints: TrendPoint[]
  /** Growth balance from the first cycle with activity: monthly for two years, then year-ends. */
  allTimeTrendPoints?: TrendPoint[]
  pendingNotifications: PendingNotification[]
  /** Bills skipped in the last 30 days, latest first. Absent from a payload cached before it shipped. */
  skippedBills?: SkippedBill[]
  monthlyCategoryBreakdown: CategoryBreakdown[]
  categoryLimitAverages?: CategoryBreakdown[]
  last3CategoryBreakdown: CategoryBreakdown[]
  last6CategoryBreakdown: CategoryBreakdown[]
  yearlyCategoryBreakdown: CategoryBreakdown[]
  availableYears?: number[]
  cycleSummaryInsights?: CycleSummaryInsights
  todayPlanInsights?: TodayPlanInsights
  categoryLimitProgress?: CategoryLimitProgress[]
  // Optional for the same reason todayPlanInsights is: a cached payload written before this
  // shipped must still parse.
  stabilityRecovery?: StabilityRecovery
  recurringAccountShortfalls?: RecurringAccountShortfall[]
}

export interface RecurringAccountShortfall {
  recurringPaymentId: string
  name: string
  amount: number
  dueDate: string
  dueDay?: number
  offsetDays: number
  accountId: string
  accountName: string
  /** For a credit card this is the credit still available, not money held. */
  accountBalance: number
  shortfall: number
  isCreditCard?: boolean
}



export interface TodayPlanInsights {
  unpaidRecurringCount: number
  unpaidRecurringTotal: number
  unpaidEssentialsTotal: number
  nonRecurringEssentialsSpent: number
  nonRecurringEssentialsDailyAverage: number
  projectedEssentialsEndingBalance: number
}

// Watch: projected to go over. LimitReached: spent exactly the limit, nothing left.
type CategoryLimitStatus = 'OnTrack' | 'Watch' | 'LimitReached' | 'Exceeded'

export interface CategoryLimitProgress {
  category: string
  limit: number
  spent: number
  remaining: number
  pendingCommitted: number
  projectedSpend: number
  percentUsed: number
  status: CategoryLimitStatus
  /** Low while too little of the cycle (or too few purchases) has been seen to trust the pace. */
  confidence?: 'Normal' | 'Low'
}

interface CycleSummaryInsights {
  largestExpenseDescription?: string
  largestExpenseAmount?: number
  biggestDayDate?: string
  biggestDayTotal?: number
  avgDailySpend?: number
  cycleLengthDays: number
  velocityFirstHalf?: number
  velocitySecondHalf?: number
  noSpendDays: number
  transactionCount: number
  committedSpend: number
  discretionarySpend: number
}

// What api.fetchDashboard actually returns before loadAll() merges in DashboardInsights --
// everything DashboardData has except the fields that moved to the insights fetch.
/** What the cycle recap compares a cycle against. A whole dashboard is one too. */
export interface CycleComparison {
  stats: Pick<DashboardStats, 'monthlyIncome' | 'monthlyInflow' | 'monthlyExpenses'>
  categories: Pick<CategorySummary, 'name' | 'netChange'>[]
  monthlyCategoryBreakdown: CategoryBreakdown[]
}

export type DashboardCore = Omit<DashboardData, 'categoryLimitAverages' | 'last3CategoryBreakdown' | 'last6CategoryBreakdown' | 'yearlyCategoryBreakdown' | 'availableYears' | 'stats'> & {
  stats: Omit<DashboardStats, 'pastThreeMonthsRewardsAverage' | 'hasRewardsHistory'>
  cycleSummaryInsights?: CycleSummaryInsights
}

// The expensive historical aggregates, fetched separately via api.fetchDashboardInsights and
// merged into a full DashboardData in App.tsx's loadAll() -- see WireDashboardInsights.
export interface DashboardInsights {
  categoryLimitAverages?: CategoryBreakdown[]
  last3CategoryBreakdown: CategoryBreakdown[]
  last6CategoryBreakdown: CategoryBreakdown[]
  yearlyCategoryBreakdown: CategoryBreakdown[]
  pastThreeMonthsRewardsAverage: number
  hasRewardsHistory: boolean
  availableYears: number[]
}
