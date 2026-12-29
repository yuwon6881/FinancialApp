import type { Loan } from '../types'
import { replayLoan } from './loanMath'

/**
 * What a loan says about the bill that repays it. The bill's amount stays the instalment the user
 * pays, but only the loan knows when it ends: nothing is owed once it is repaid, extra payments
 * bring the end forward, and the last instalment is usually smaller. Same rule as the server's
 * `Services/Forecast/LoanBillSchedule.cs`, which the Forecast page uses.
 */
export interface LoanBillSchedule {
  repaid: boolean
  /** The last instalment and what it takes; absent when the loan has no payoff ahead (interest-only). */
  last?: { date: string; payment: number }
}

/** Null when the loan's schedule is unknown: the bill's own amount and dates then stand. */
export function loanBillSchedule(loan: Loan): LoanBillSchedule | null {
  if (loan.isPendingDelete || loan.isRecalculating) return null
  const { snapshot } = loan
  if (loan.settlementActionId || (snapshot.outstandingBalance <= 0 && snapshot.payments.length > 0)) return { repaid: true }
  if (loan.scheduleStatus === 'Incomplete' || snapshot.futureSchedule.length === 0) return null
  if (!snapshot.payoffDate || loan.interestMethod === 'InterestOnly') return { repaid: false }

  // The list carries only the next few instalments, so a payoff beyond them comes from the same
  // replay the loan card uses.
  const isPayoff = (entry: { occurrenceDate: string }) => entry.occurrenceDate === snapshot.payoffDate
  const last = snapshot.futureSchedule.find(isPayoff) ?? replayLoan(loan, undefined, snapshot.payments.map(payment => ({
    occurrenceDate: payment.occurrenceDate,
    paidDate: payment.paidDate,
    postedAt: '',
    amount: payment.payment,
    transactionId: payment.transactionId,
  }))).futureSchedule.find(isPayoff)
  return { repaid: false, last: { date: snapshot.payoffDate, payment: last?.payment ?? snapshot.scheduledPayment } }
}
