import type {
  ActiveRecurringPayment,
  CategoryBreakdown,
  CategorySummary,
  DashboardData,
  DashboardStats,
  FinancialSetting,
  IncomePlanRevision,
  PayEarlyResult,
  PendingNotification,
  RecurringPayment,
  RecurringSettlementResult,
  SkippedBill,
  Transaction,
  TrendPoint,
  TodayPlanInsights,
  CategoryLimitProgress,
  StabilityIouWithdrawal,
  StabilityRecovery,
  StabilityReloadObligation,
  WishlistItem,
  SavingsGoal,
  Loan,
  LoanPaymentSplit,
  LoanScheduleEntry,
  LoanRepaymentPreviewCycle,
  LoanRepaymentPreviewResult,
  LoanRepaymentActionResult,
  LedgerAccount,
} from '../types'

type WireAmount = string | number

// A cycle with no reportable expenses has no largest expense, no busiest day and no daily
// average, and the API sends those fields as explicit nulls rather than omitting them.
interface WireCycleSummaryInsights {
  largestExpenseDescription?: string | null
  largestExpenseAmount?: WireAmount | null
  biggestDayDate?: string | null
  biggestDayTotal?: WireAmount | null
  avgDailySpend?: WireAmount | null
  cycleLengthDays: number
  velocityFirstHalf?: WireAmount | null
  velocitySecondHalf?: WireAmount | null
  noSpendDays: number
  transactionCount: number
  committedSpend: WireAmount
  discretionarySpend: WireAmount
}

export interface LoginCredentials {
  username: string
  password: string
}

export type RegisterCredentials = LoginCredentials

export type WireTransaction = Omit<Transaction, 'amount' | 'stabilityRecoveryTopUpAmount'> & {
  amount: WireAmount
  stabilityRecoveryTopUpAmount?: WireAmount | null
}

export type WireRecurringPayment = Omit<RecurringPayment, 'amount' | 'recentBills' | 'nextScheduledAmount' | 'nextPaidAmount'> & {
  nextScheduledAmount?: WireAmount | null
  nextPaidAmount?: WireAmount | null
  recentBills?: Record<string, string> | null
  amount: WireAmount
}

export type WireWishlistItem = Omit<WishlistItem, 'price'> & {
  price: WireAmount
  undoTransaction?: WireTransaction | null
}

export type WireSavingsGoal = Omit<SavingsGoal, 'targetAmount' | 'earmarkedAmount' | 'cycleFundedAmount' | 'completedAmount'> & {
  targetAmount: WireAmount
  earmarkedAmount: WireAmount
  cycleFundedAmount: WireAmount
  completedAmount?: WireAmount | null
}

export interface WireSavingsGoalFundingResult {
  actionId?: string | null
  goals?: WireSavingsGoal[]
  totalGranted: WireAmount
  freeToSpend: WireAmount
}

export interface WireSavingsGoalFundingUndoResult {
  actionId: string
  goals?: WireSavingsGoal[]
}

export type WireLedgerAccount = Omit<LedgerAccount, 'remaining' | 'creditLimit' | 'chargedSinceStatement'> & {
  remaining: WireAmount
  creditLimit?: WireAmount | null
  chargedSinceStatement?: WireAmount | null
}

export interface WireSavingsGoalCompletionResult {
  goal: WireSavingsGoal
  transaction: WireTransaction
}

type WireDashboardSetting = Omit<FinancialSetting, 'targetStabilityFund' | 'planHistory'> & {
  targetStabilityFund: WireAmount
  planHistory?: Array<Omit<IncomePlanRevision, 'target'> & { target: WireAmount }>
}

export type WireCategorySummary = Omit<CategorySummary, 'target' | 'incomeAllocated' | 'budget' | 'netChange' | 'spent' | 'remaining' | 'accounts'> & {
  target: WireAmount
  incomeAllocated: WireAmount
  budget: WireAmount
  netChange: WireAmount
  spent?: WireAmount
  remaining: WireAmount
  accounts?: Array<Omit<NonNullable<CategorySummary['accounts']>[number], 'remaining'> & { remaining: WireAmount }>
}

// pastThreeMonthsRewardsAverage/hasRewardsHistory are no longer part of the /dashboard response --
// they've moved to WireDashboardInsights below (see fetchDashboardInsights).
type WireDashboardStats = Omit<
  DashboardStats,
  'totalBalance' | 'monthlyIncome' | 'monthlyInflow' | 'monthlyExpenses' | 'activeRecurringTotal' | 'stabilityTargetAtCycleClose' | 'pastThreeMonthsRewardsAverage' | 'hasRewardsHistory'
> & {
  totalBalance: WireAmount
  monthlyIncome: WireAmount
  monthlyInflow: WireAmount
  monthlyExpenses: WireAmount
  activeRecurringTotal: WireAmount
  stabilityTargetAtCycleClose?: WireAmount | null
}

// Every money field on an occurrence arrives obfuscated, not just `amount`. Typing the
// scheduled/paid/remaining trio as plain numbers let raw wire strings reach arithmetic, which
// surfaced as NaN bill figures downstream -- see deobfuscateActiveRecurringPayment.
export type WireActiveRecurringPayment =
  Omit<ActiveRecurringPayment, 'amount' | 'scheduledAmount' | 'paidAmount' | 'remainingAmount'> & {
    amount: WireAmount | null
    scheduledAmount?: WireAmount | null
    paidAmount?: WireAmount | null
    remainingAmount?: WireAmount | null
  }

export type WireRecurringSettlementResult = Omit<RecurringSettlementResult, 'occurrence' | 'transaction'> & {
  occurrence: WireActiveRecurringPayment
  transaction?: WireTransaction | null
}

export type WireTrendPoint = Omit<TrendPoint, 'balance' | 'balances'> & {
  balance: WireAmount
  balances?: Record<string, WireAmount>
}

export type WirePendingNotification = Omit<PendingNotification, 'amount' | 'paidAmount'> & {
  amount: WireAmount
  paidAmount?: WireAmount
}

export type WireSkippedBill = WirePendingNotification & Pick<SkippedBill, 'transactionId'>

export type WireCategoryBreakdown = Omit<CategoryBreakdown, 'amount'> & {
  amount: WireAmount
}

type WireTodayPlanInsights = Omit<
  TodayPlanInsights,
  | 'unpaidRecurringTotal'
  | 'unpaidEssentialsTotal'
  | 'nonRecurringEssentialsSpent'
  | 'nonRecurringEssentialsDailyAverage'
  | 'projectedEssentialsEndingBalance'
> & {
  unpaidRecurringTotal: WireAmount
  unpaidEssentialsTotal: WireAmount
  nonRecurringEssentialsSpent: WireAmount
  nonRecurringEssentialsDailyAverage: WireAmount
  projectedEssentialsEndingBalance: WireAmount
}

type WireStabilityReloadObligation = Omit<
  StabilityReloadObligation,
  'originalAmount' | 'remainingAmount'
> & {
  originalAmount: WireAmount
  remainingAmount: WireAmount
}

type WireStabilityIouWithdrawal = Omit<
  StabilityIouWithdrawal,
  'originalAmount' | 'remainingAtStart' | 'remainingAmount' | 'share'
> & {
  originalAmount: WireAmount
  remainingAtStart: WireAmount
  remainingAmount: WireAmount
  share: WireAmount
}

type WireStabilityRecovery = Omit<
  StabilityRecovery,
  | 'openingObligations'
  | 'openingCorrections'
  | 'withdrawals'
  | 'planPoints'
  | 'target'
  | 'currentBalance'
  | 'outstandingShortfall'
  | 'openingOutstanding'
  | 'paymentThisCycle'
  | 'putBackThisCycle'
  | 'dueThisCycle'
  | 'paymentNextCycle'
  | 'estimatedClearCycleKey'
  | 'clearedAtTargetThisCycle'
  | 'markedTotal'
  | 'repaidTotal'
  | 'essentialsCommitted'
  | 'rewardsCommitted'
  | 'growthCommitted'
> & {
  target: WireAmount
  currentBalance: WireAmount
  outstandingShortfall: WireAmount
  openingOutstanding?: WireAmount | null
  paymentThisCycle: WireAmount
  putBackThisCycle: WireAmount
  dueThisCycle: WireAmount
  paymentNextCycle: WireAmount
  estimatedClearCycleKey?: string | null
  clearedAtTargetThisCycle?: WireAmount
  markedTotal: WireAmount
  repaidTotal: WireAmount
  essentialsCommitted: WireAmount
  rewardsCommitted: WireAmount
  growthCommitted?: WireAmount
  openingObligations?: WireStabilityReloadObligation[]
  openingCorrections?: WireAmount
  withdrawals?: WireStabilityIouWithdrawal[]
  planPoints?: { effectiveAt: string; target: WireAmount }[]
}

export type WireLoanPaymentSplit = Omit<LoanPaymentSplit, 'payment' | 'interest' | 'principal' | 'balanceBefore' | 'balanceAfter' | 'surplus'> & {
  payment: WireAmount
  interest: WireAmount | null
  principal: WireAmount | null
  balanceBefore: WireAmount
  balanceAfter: WireAmount
  surplus: WireAmount
}

export type WireLoanScheduleEntry = Omit<LoanScheduleEntry, 'payment' | 'interest' | 'principal' | 'balanceAfter'> & {
  payment: WireAmount
  interest: WireAmount
  principal: WireAmount
  balanceAfter: WireAmount
}

export type WireLoan = Omit<Loan, 'openingPrincipal' | 'annualRatePercent' | 'snapshot'> & {
  openingPrincipal: WireAmount
  annualRatePercent: number | string
  snapshot: Omit<Loan['snapshot'], 'outstandingBalance' | 'scheduledPayment' | 'totalScheduledInterest' | 'totalInterestPaid' | 'nextPayment' | 'payments' | 'futureSchedule'> & {
    outstandingBalance: WireAmount
    scheduledPayment: WireAmount
    totalScheduledInterest: WireAmount
    totalInterestPaid: WireAmount
    nextPayment?: WireLoanScheduleEntry | null
    payments: WireLoanPaymentSplit[]
    futureSchedule: WireLoanScheduleEntry[]
  }
}

type WireCategoryLimitProgress = Omit<
  CategoryLimitProgress,
  'limit' | 'spent' | 'remaining' | 'pendingCommitted' | 'projectedSpend'
> & {
  limit: WireAmount
  spent: WireAmount
  remaining: WireAmount
  pendingCommitted: WireAmount
  projectedSpend: WireAmount
}

export type WireDashboardData = Omit<
  DashboardData,
  | 'setting'
  | 'categories'
  | 'stats'
  | 'activeRecurringPayments'
  | 'trendPoints'
  | 'last3TrendPoints'
  | 'last6TrendPoints'
  | 'allTimeTrendPoints'
  | 'pendingNotifications'
  | 'skippedBills'
  | 'monthlyCategoryBreakdown'
  | 'categoryLimitAverages'
  | 'last3CategoryBreakdown'
  | 'last6CategoryBreakdown'
  | 'yearlyCategoryBreakdown'
  | 'availableYears'
  | 'todayPlanInsights'
  | 'categoryLimitProgress'
  | 'stabilityRecovery'
  | 'recurringAccountShortfalls'
> & {
  setting: WireDashboardSetting
  categories: WireCategorySummary[]
  stats: WireDashboardStats
  activeRecurringPayments: WireActiveRecurringPayment[]
  trendPoints: WireTrendPoint[]
  last3TrendPoints: WireTrendPoint[]
  last6TrendPoints: WireTrendPoint[]
  allTimeTrendPoints?: WireTrendPoint[]
  pendingNotifications: WirePendingNotification[]
  skippedBills?: WireSkippedBill[]
  monthlyCategoryBreakdown: WireCategoryBreakdown[]
  todayPlanInsights?: WireTodayPlanInsights
  categoryLimitProgress?: WireCategoryLimitProgress[]
  cycleSummaryInsights?: WireCycleSummaryInsights
  stabilityRecovery?: WireStabilityRecovery
  recurringAccountShortfalls?: WireRecurringAccountShortfall[]
}

// The expensive historical aggregates split out of /dashboard into /dashboard/insights (see
// FinancialService.GetDashboardInsightsAsync on the backend) -- fetched separately and merged
// back into a full DashboardData client-side in App.tsx's loadAll().
export interface WireDashboardInsights {
  categoryLimitAverages?: WireCategoryBreakdown[]
  last3CategoryBreakdown: WireCategoryBreakdown[]
  last6CategoryBreakdown: WireCategoryBreakdown[]
  yearlyCategoryBreakdown: WireCategoryBreakdown[]
  pastThreeMonthsRewardsAverage: WireAmount
  hasRewardsHistory: boolean
  availableYears: number[]
}

interface WireRecurringAccountShortfall {
  recurringPaymentId: string
  name: string
  amount: WireAmount
  dueDate: string
  dueDay?: number
  offsetDays: number
  accountId: string
  accountName: string
  accountBalance: WireAmount
  shortfall: WireAmount
}

export interface WirePagedTransactionResult {
  items?: WireTransaction[]
  total?: number
  page?: number
  pageSize?: number
}

export interface WireWishlistPurchaseResult {
  item: WireWishlistItem
  transaction: WireTransaction
}

export type WirePayEarlyResult = Omit<PayEarlyResult, 'transaction'> & {
  transaction: WireTransaction
}

type WireLoanRepaymentPreviewCycle = Omit<LoanRepaymentPreviewCycle, 'payment' | 'interest' | 'principal' | 'balanceAfter'> & {
  payment: WireAmount
  interest: WireAmount
  principal: WireAmount
  balanceAfter: WireAmount
}

export type WireLoanRepaymentPreviewResult = Omit<LoanRepaymentPreviewResult, 'totalAmount' | 'occurrences'> & {
  totalAmount: WireAmount
  occurrences: WireLoanRepaymentPreviewCycle[]
}

export type WireLoanRepaymentActionResult = Omit<LoanRepaymentActionResult, 'loan' | 'transactions'> & {
  loan: WireLoan
  transactions: WireTransaction[]
}
