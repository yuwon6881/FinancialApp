interface StabilityRecoveryDraw {
  bucket: string
  /** Fraction of a top-up this bucket contributes. The three sum to exactly 1. */
  share: number
}

export type StabilityReloadIntent = 'Unanswered' | 'Required' | 'NotRequired'

export type StabilityReloadStatus = 'Outstanding' | 'PartlyRepaid' | 'Complete' | 'NotRequired'

export type StabilityReloadFilter =
  | 'all'
  | 'put-back'
  | 'needs-put-back'
  | 'outstanding'
  | 'partly-repaid'
  | 'complete'
  | 'not-required'

/** One marked drawdown and how much of it is still owed. */
export interface StabilityReloadObligation {
  transactionId: string
  originalAmount: number
  remainingAmount: number
  /** The drawdown's own date, as `yyyy-MM-dd`. */
  date?: string
  repaymentCycles?: number | null
}

/**
 * A Stability recovery schedule for withdrawals with the same origin cycle and term.
 * Repayment starts after the money left; the spending cycle itself is `isDeferred`.
 */
export interface StabilityRecoveryCohort {
  originCycleKey: string
  repaymentCycles?: number | null
  /** Earliest marked withdrawal in this cohort, as `yyyy-MM-dd`. */
  fromDate: string
  transactionCount: number
  remainingShortfall: number
  cyclesRemaining: number
  /** This cohort's share before the cycle's combined reimbursements are credited. */
  requiredThisCycle: number
  isOverdue: boolean
  /** The spending cycle itself: the plan is known but has not opened, so nothing is due yet. */
  isDeferred?: boolean
}

/**
 * The explicit ledger obligation created by marked emergency-fund drawdowns, and the part that
 * has already been put back. Ordinary salary allocation does not repay a marked drawdown.
 */
export interface StabilityRecovery {
  isActive: boolean
  /**
   * What is still being asked back: the full original amount of every drawdown that still owes
   * money. A drawdown put back in full leaves this figure entirely, so `markedTotal - repaidTotal`
   * always equals `outstandingShortfall`.
   */
  markedTotal: number
  target: number
  currentBalance: number
  outstandingShortfall: number
  /** Authoritative obligation carried into the selected cycle; used for exact optimistic replay. */
  openingOutstanding?: number
  /** Oldest carried obligation date, when the server has one. */
  openingOldestDate?: string
  /**
   * The carried obligations themselves, so an optimistic replay starts from the same queue the
   * server did. Without the identities the client seeds one anonymous entry and cannot tell a
   * partly-repaid carried drawdown from one already put back in full.
   */
  openingObligations?: StabilityReloadObligation[]
  /** Origin-cycle schedules contributing this cycle or still carrying money forward. */
  recoveryCohorts?: StabilityRecoveryCohort[]
  cyclesRemaining: number
  requiredThisCycle: number
  toppedUpThisCycle: number
  outstandingThisCycle: number
  /**
   * The part of `requiredThisCycle` that is earlier installments not yet put back, so the card can
   * say why the ask is more than one installment. Absent on payloads from before it was sent.
   */
  carriedThisCycle?: number
  /** The repayment window has passed and money is still owed. Distinct from the final cycle. */
  isOverdue: boolean
  /**
   * Every plan that still owes money opens in a later cycle, so nothing is due now. Not the same as
   * being ahead of the plan: nothing was funded, nothing was due — which the amounts on their own
   * cannot tell apart.
   */
  isDeferred?: boolean
  lastDrawdownCycleKey?: string
  /** What has gone back against the drawdowns counted in `markedTotal`. */
  repaidTotal: number
  /** Exact date of the oldest marked drawdown that is still outstanding, as `yyyy-MM-dd`. */
  recoveryFromDate?: string
  /**
   * The Stability targets the server's replay of this cycle used, oldest first (the one in force at
   * the cycle's start plus each revision saved during it). Absent from older payloads.
   */
  planPoints?: { effectiveAt: string; target: number }[]
  /**
   * What the fund reaching its target dropped from put-back plans during this cycle. Today uses it
   * to say a plan ended because the fund is full. Absent from older payloads.
   */
  clearedAtTargetThisCycle?: number
  /** Bills this cycle still owes, which the proposed draw must stay above. */
  essentialsCommitted: number
  /** Savings-goal funding this cycle still owes, likewise protected. */
  rewardsCommitted: number
  /** What Growth commitments hold or still need this cycle. Absent from payloads that predate commitments outside Rewards. */
  growthCommitted?: number
  suggestedDraws: StabilityRecoveryDraw[]
}
