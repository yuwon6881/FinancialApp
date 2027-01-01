import type { ActiveRecurringPayment, DashboardData, Loan, Transaction, WishlistItem } from '../types'
import type { LoanLoadStatus } from '../app/financialData/useLoanData'
import type { CycleSummary } from './cycleSummary'
import { countsTowardCycle, isPausedUnpaidBill } from './billCycleSummary'
import { bucketAmount } from './bucketAttribution'
import { isCommitmentInterest } from './bucketMoves'
import { calendarBillStatus } from './cycleCalendar'
import { financialDate } from './financialDate'
import { roundMoney } from './money'
import { isBalanceAdjustment, isReportableOutflow } from './transactionReportSemantics'

const EPSILON = 0.005

const sumBy = <T>(items: readonly T[], amount: (item: T) => number) => items.reduce((sum, item) => sum + amount(item), 0)

export function summarizeBills(bills: readonly ActiveRecurringPayment[]) {
  // A skipped bill and a paused one still waiting are not part of what the cycle asked for, the
  // same rule the Bills page and Insights count by.
  const counted = bills.filter(countsTowardCycle)
  const withStatus = (status: ReturnType<typeof calendarBillStatus>) => counted.filter(bill => calendarBillStatus(bill) === status)
  const paidOff = withStatus('SettledByLoanPayoff')
  const partPaid = withStatus('PartiallyPaid')
  const open = [...withStatus('Pending'), ...partPaid]
  const onRecord = withStatus('Paid')
  // A payment is on record, but the bill it settled is not, so nobody can say it was paid in full.
  const unknown = onRecord.filter(bill => bill.reconstructed)
  const paid = onRecord.filter(bill => !bill.reconstructed)
  const knownRemaining = open.flatMap(bill => {
    const remaining = bill.remainingAmount ?? bill.amount
    return remaining == null ? [] : [Math.abs(remaining)]
  })
  return {
    billsCount: counted.length,
    paidBillsCount: paid.length,
    unknownBillsCount: unknown.length,
    partPaidCount: partPaid.length,
    paidOffBillsCount: paidOff.length,
    clearedBillsCount: paid.length + paidOff.length,
    outstandingCount: open.length,
    unknownOutstandingCount: open.length - knownRemaining.length,
    outstandingTotal: knownRemaining.length > 0 ? sumBy(knownRemaining, amount => amount) : null,
    discardedCount: bills.filter(bill => calendarBillStatus(bill) === 'Discarded').length,
    pausedCount: bills.filter(isPausedUnpaidBill).length,
    paidTotal: sumBy(
      [...onRecord, ...partPaid, ...paidOff],
      bill => Math.abs(bill.paidAmount ?? (calendarBillStatus(bill) === 'Paid' ? bill.amount ?? 0 : 0)),
    ),
  }
}

interface LoanActivity {
  id: string
  name: string
  total: number
  paymentCount: number
  paidAheadCount: number
  paidAheadTotal: number
  paidOffThisCycle: boolean
}

export function summarizeLoans(
  loans: readonly Loan[],
  cycleTransactions: readonly Transaction[],
  cycleEndKey: string,
  bills: readonly ActiveRecurringPayment[],
) {
  const byPaymentId = new Map(loans.filter(loan => !loan.isPendingDelete).map(loan => [loan.recurringPaymentId, loan] as const))
  const activity = new Map<string, LoanActivity>()
  for (const transaction of cycleTransactions) {
    if (!transaction.recurringPaymentId || !isReportableOutflow(transaction)) continue
    const loan = byPaymentId.get(transaction.recurringPaymentId)
    if (!loan) continue
    const amount = Math.abs(transaction.amount)
    const replay = loan.snapshot.payments.find(payment => String(payment.transactionId) === String(transaction.id))
    const isSettlement = loan.settlementTransactionId === String(transaction.id) || replay?.isSettlement === true
    const current = activity.get(loan.id) ?? {
      id: loan.id, name: loan.name, total: 0, paymentCount: 0, paidAheadCount: 0, paidAheadTotal: 0, paidOffThisCycle: false,
    }
    current.total += amount
    current.paymentCount += 1
    // Ahead means it paid a later cycle's instalment. Paying this cycle's a few days early is just
    // paying on time, and a payoff closes the loan rather than getting ahead on it.
    if (!isSettlement && (transaction.recurringOccurrenceDate?.slice(0, 10) ?? '') > cycleEndKey) {
      current.paidAheadCount += 1
      current.paidAheadTotal += amount
    }
    current.paidOffThisCycle ||= isSettlement || (replay != null && replay.balanceAfter <= EPSILON)
    activity.set(loan.id, current)
  }
  const loanActivity = [...activity.values()]
    .sort((left, right) => right.total - left.total || left.name.localeCompare(right.name))
  const billIds = new Set(bills.filter(countsTowardCycle).map(bill => bill.recurringPaymentId))
  return {
    loanActivity,
    loanPaymentCount: sumBy(loanActivity, loan => loan.paymentCount),
    loanPaymentTotal: sumBy(loanActivity, loan => loan.total),
    loanPaidAheadCount: sumBy(loanActivity, loan => loan.paidAheadCount),
    loanPaidAheadTotal: sumBy(loanActivity, loan => loan.paidAheadTotal),
    loansPaidOffCount: loanActivity.filter(loan => loan.paidOffThisCycle).length,
    /** A loan's instalment is a bill too, so its payment shows in both lists. */
    loanPaymentsAreAlsoBills: loans.some(loan => activity.has(loan.id) && billIds.has(loan.recurringPaymentId)),
    /** Payments that settled some bill, a loan's included: what the loans would be matched against. */
    billLinkedPaymentCount: cycleTransactions.filter(row => row.recurringPaymentId && isReportableOutflow(row)).length,
  }
}

export function summarizeRewards(
  wishlist: readonly WishlistItem[],
  transactions: readonly Transaction[] | undefined,
  startKey: string,
  endKey: string,
) {
  const purchasedThisCycle = wishlist.flatMap(item => {
    if (!item.isPurchased) return []
    const linked = transactions?.find(transaction => !transaction.isPendingDelete && (
      transaction.wishlistItemId === item.id ||
      (item.purchaseTransactionId && String(transaction.id) === String(item.purchaseTransactionId))
    ))
    // The ledger entry says which cycle a reward belongs to. When it has one that is not among this
    // cycle's entries, it was moved elsewhere, and the claim date would list the reward twice.
    if (!linked && transactions && item.purchaseTransactionId) return []
    const claimedAt = item.purchasedAt ? new Date(item.purchasedAt) : null
    const day = linked?.date.slice(0, 10) ??
      (item.purchasedAt?.length === 10 ? item.purchasedAt
        : claimedAt && Number.isFinite(claimedAt.getTime()) ? financialDate(claimedAt) : '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day < startKey || day > endKey) return []
    return [{ ...item, price: linked ? Math.abs(linked.amount) : item.price }]
  })
  return { purchasedThisCycle, purchasedTotal: sumBy(purchasedThisCycle, item => item.price) }
}

/** Commitments finished this cycle, and the interest credited to any of them. */
export function summarizeCommitments(cycleTransactions: readonly Transaction[]) {
  const completedCommitments = cycleTransactions
    .filter(row => row.savingsGoalId != null && isReportableOutflow(row))
    .map(row => ({
      id: String(row.id),
      name: row.description.replace(/^Completed commitment:\s*/i, '') || 'Commitment',
      amount: Math.abs(row.amount),
    }))
    .sort((left, right) => right.amount - left.amount || left.name.localeCompare(right.name))
  return {
    completedCommitments,
    completedCommitmentsTotal: sumBy(completedCommitments, commitment => commitment.amount),
    commitmentInterest: roundMoney(sumBy(cycleTransactions.filter(isCommitmentInterest), row => row.amount)),
  }
}

/** What left the Stability fund this cycle, what went back, and what the fund is still owed. */
export function summarizeStability(
  data: Pick<DashboardData, 'categories' | 'stabilityRecovery'>,
  cycleTransactions: readonly Transaction[],
) {
  const fund = data.categories.find(category => category.name === 'Stability')
  const recovery = data.stabilityRecovery
  const movedOut = Math.abs(sumBy(
    cycleTransactions.filter(row => row.ledgerCategory.toLowerCase().startsWith('transfer:') && !isBalanceAdjustment(row)),
    row => Math.min(0, bucketAmount(row, 'Stability')),
  ))
  const spent = fund?.spent ?? 0
  const activity = {
    spent,
    movedOut,
    putBack: recovery?.putBackThisCycle ?? 0,
    owed: recovery?.outstandingShortfall ?? 0,
    nextPayment: recovery?.paymentNextCycle ?? 0,
    /** Everything owed left the fund this very cycle, so putting it back starts with the next one. */
    isDeferred: recovery?.isDeferred ?? false,
    clearedAtTarget: recovery?.clearedAtTargetThisCycle ?? 0,
  }
  return {
    ...activity,
    changed: Math.abs(fund?.netChange ?? 0) > EPSILON,
    hasDetail: [spent, movedOut, activity.putBack, activity.owed, activity.clearedAtTarget].some(amount => amount > EPSILON),
  }
}

/** Whether the recap has anything to say about the Stability fund. */
export const showsStability = (summary: CycleSummary) =>
  summary.stabilityTarget > 0 || summary.stability.changed || summary.stability.hasDetail

export const showsBills = (summary: CycleSummary) => summary.billsCount + summary.discardedCount + summary.pausedCount > 0

/** True when a bill payment could belong to a loan that is not loaded, so its card cannot be drawn. */
export const awaitsLoans = (summary: CycleSummary, status: LoanLoadStatus) =>
  summary.loanActivity.length === 0 && summary.billLinkedPaymentCount > 0 && status !== 'ready' && status !== 'cached'

export const hasCycleActivity = (summary: CycleSummary, loanStatus: LoanLoadStatus) =>
  showsStability(summary) || showsBills(summary) || summary.loanActivity.length > 0 || awaitsLoans(summary, loanStatus) ||
  summary.purchasedThisCycle.length > 0 || summary.completedCommitments.length > 0 || summary.commitmentInterest > 0
