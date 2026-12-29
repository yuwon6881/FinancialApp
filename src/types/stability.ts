interface StabilityRecoveryDraw {
  bucket: string
  /** Fraction of a top-up this bucket contributes. The three sum to exactly 1. */
  share: number
}

export type StabilityReloadIntent = 'Unanswered' | 'Required' | 'NotRequired'

/** Whether money taken out of the fund goes back, and over how many cycles, as a payment carries it. */
export interface StabilityReloadAnswer {
  stabilityReloadIntent: Exclude<StabilityReloadIntent, 'Unanswered'>
  stabilityRepaymentCycles?: number
}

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

/** Where the IOU stands this cycle. */
export type StabilityIouStatus = 'clear' | 'deferred' | 'covered' | 'due'

/** One marked withdrawal on the IOU. */
export interface StabilityIouWithdrawal {
  transactionId: string
  /** The withdrawal's own date, as `yyyy-MM-dd`. */
  date: string
  description: string
  originCycleKey: string
  originalAmount: number
  /** What it still owed when the cycle opened; its whole amount when it left during the cycle. */
  remainingAtStart: number
  remainingAmount: number
  repaymentCycles: number
  /** What it adds to each cycle's payment: its amount over its term, rounded up to the cent. */
  share: number
}

/**
 * The emergency-fund IOU: money taken out of Stability and marked to be put back. Every withdrawal
 * adds a share to one fixed payment per cycle from the cycle after it left, and every inflow (the
 * salary share and a balance correction upwards included) puts money back: each withdrawal's share
 * for the cycle first, then the oldest. A missed payment is never carried forward.
 */
export interface StabilityRecovery {
  isActive: boolean
  /**
   * The full original amount of every withdrawal that still owes money. One put back in full leaves
   * this figure entirely, so `markedTotal - repaidTotal` always equals `outstandingShortfall`.
   */
  markedTotal: number
  target: number
  currentBalance: number
  /** Everything still owed. */
  outstandingShortfall: number
  /** Authoritative obligation carried into the selected cycle; used for exact optimistic replay. */
  openingOutstanding?: number
  /** Oldest carried obligation date, when the server has one. */
  openingOldestDate?: string
  /** The carried obligations themselves, so an optimistic replay starts from the server's queue. */
  openingObligations?: StabilityReloadObligation[]
  /** The net balance corrections the cycle opened with, while money was owed. */
  openingCorrections?: number
  /** The `yyyy-MM` cycle these figures describe. */
  cycleKey: string
  /** This cycle's fixed payment: each open withdrawal's share, from the cycle after it left. */
  paymentThisCycle: number
  /** What has gone back this cycle, salary share included. */
  putBackThisCycle: number
  /** What is still due this cycle. */
  dueThisCycle: number
  /** Next cycle's payment if exactly this cycle's is put back. */
  paymentNextCycle: number
  /** Money is owed but every withdrawal left this cycle, so the first payment is next cycle. */
  isDeferred: boolean
  status: StabilityIouStatus
  /** Cycles left if exactly the payment goes back each cycle; zero when nothing is owed. */
  estimatedCyclesLeft: number
  estimatedClearCycleKey?: string
  withdrawals: StabilityIouWithdrawal[]
  /** What has gone back against the withdrawals counted in `markedTotal`. */
  repaidTotal: number
  /** Exact date of the oldest marked withdrawal still owing, as `yyyy-MM-dd`. */
  recoveryFromDate?: string
  /** The Stability targets the server's replay of this cycle used, in the order they applied. */
  planPoints?: { effectiveAt: string; target: number }[]
  /** What the fund reaching its target dropped from the IOU during this cycle. */
  clearedAtTargetThisCycle?: number
  /** Bills this cycle still owes, which the proposed draw must stay above. */
  essentialsCommitted: number
  /** Savings-goal funding this cycle still owes, likewise protected. */
  rewardsCommitted: number
  /** What Growth commitments hold or still need this cycle. */
  growthCommitted?: number
  suggestedDraws: StabilityRecoveryDraw[]
}
